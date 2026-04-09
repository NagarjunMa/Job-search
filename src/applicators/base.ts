import { Browser, BrowserContext, Page, chromium } from 'playwright';
import type { Job, ResumeData, Config, ApplicationResult, TrapResult, PersonalConfig } from '../types';
import { getPersonalForRegion } from '../types';
import { detectHumanTrap } from '../human-trap-detector';
import { answerQuestion, generateCoverLetter, isOpenEndedQuestion } from '../form-answerer';

export abstract class BaseApplicator {
  protected page!: Page;
  protected browser!: Browser;
  protected context!: BrowserContext;
  protected job: Job;
  protected resume: ResumeData;
  protected config: Config;
  protected resumeFilePath: string;
  protected p: PersonalConfig; // correct profile for this job's region

  constructor(job: Job, resume: ResumeData, config: Config, resumeFilePath: string) {
    this.job = job;
    this.resume = resume;
    this.config = config;
    this.resumeFilePath = resumeFilePath;
    // Automatically select personal or personal_india based on region
    this.p = getPersonalForRegion(config, job.region);
  }

  protected async launchBrowser(): Promise<void> {
    this.browser = await chromium.launch({
      headless: this.config.playwright.headless,
      slowMo: this.config.playwright.slow_mo_ms,
      args: [
        '--no-sandbox',
        '--disable-blink-features=AutomationControlled',
        '--disable-dev-shm-usage',
      ],
    });

    this.context = await this.browser.newContext({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      viewport: { width: 1280, height: 800 },
      locale: 'en-US',
    });

    this.page = await this.context.newPage();
    this.page.setDefaultTimeout(this.config.playwright.timeout_ms);
  }

  protected async closeBrowser(): Promise<void> {
    try {
      await this.browser?.close();
    } catch { /* ignore */ }
  }

  protected async fillTextField(selector: string, value: string): Promise<boolean> {
    try {
      const el = this.page.locator(selector).first();
      await el.waitFor({ state: 'visible', timeout: 5000 });
      await el.clear();
      await el.type(value, { delay: 30 });
      return true;
    } catch {
      return false;
    }
  }

  protected async fillByLabel(labelText: string, value: string): Promise<boolean> {
    try {
      // Playwright's getByLabel handles aria-label, for-attr, placeholder, and nested label text
      const input = this.page.getByLabel(labelText, { exact: false }).first();
      const visible = await input.isVisible().catch(() => false);
      if (visible) {
        await input.clear();
        await input.type(value, { delay: 30 });
        return true;
      }

      // Fallback: find label element and resolve its associated input
      const label = this.page.locator(`label:has-text("${labelText}")`).first();
      const forAttr = await label.getAttribute('for').catch(() => null);
      if (forAttr) {
        return this.fillTextField(`#${forAttr}`, value);
      }

      // Fallback: sibling input
      const sibling = label.locator('~ input, ~ textarea').first();
      await sibling.waitFor({ state: 'visible', timeout: 3000 });
      await sibling.clear();
      await sibling.type(value, { delay: 30 });
      return true;
    } catch {
      return false;
    }
  }

  protected async uploadFile(selector: string, filePath: string): Promise<boolean> {
    try {
      const fileInput = this.page.locator(selector).first();
      await fileInput.setInputFiles(filePath);
      return true;
    } catch {
      return false;
    }
  }

  protected async checkHumanTrap(): Promise<TrapResult> {
    return detectHumanTrap(this.page);
  }

  protected async fillStandardFields(): Promise<void> {
    const p = this.p; // region-aware: personal or personal_india
    const fieldMap: Array<[string[], string]> = [
      [['first name', 'first_name', 'firstname'], p.firstName || p.name.split(' ')[0]],
      [['last name', 'last_name', 'lastname'], p.lastName || p.name.split(' ').slice(1).join(' ')],
      [['full name', 'your name', 'name'], p.name],
      [['email', 'e-mail'], p.email],
      [['phone', 'telephone', 'mobile'], p.phone],
      [['linkedin', 'linkedin url', 'linkedin profile'], p.linkedin],
      [['github', 'github url', 'github profile'], p.github],
      [['portfolio', 'website', 'personal site'], p.portfolio],
      [['location', 'city', 'where are you located'], p.location],
    ];

    for (const [labels, value] of fieldMap) {
      if (!value) continue;
      for (const label of labels) {
        const filled = await this.fillByLabel(label, value);
        if (filled) break;
      }
    }
  }

  protected async handleOpenEndedQuestions(): Promise<void> {
    // Find all textarea and visible text inputs that look like open-ended questions
    const textareas = await this.page.locator('textarea:visible').all();

    for (const textarea of textareas) {
      try {
        const existingValue = await textarea.inputValue();
        if (existingValue.trim()) continue; // Already filled

        // Find nearest label
        const id = await textarea.getAttribute('id');
        let labelText = '';

        if (id) {
          labelText = await this.page.locator(`label[for="${id}"]`).textContent().catch(() => '') || '';
        }
        if (!labelText) {
          // Look for preceding label or parent label text
          labelText = await textarea.evaluate((el: HTMLElement) => {
            const parent = el.closest('[class*="field"], [class*="question"], [class*="form-group"]');
            if (parent) {
              const label = parent.querySelector('label, legend, p, span');
              return label?.textContent?.trim() || '';
            }
            return '';
          }) as string;
        }

        if (!labelText || !isOpenEndedQuestion(labelText)) continue;

        console.log(`[applicator] Answering question: "${labelText.slice(0, 60)}"`);
        const answer = await answerQuestion(
          labelText,
          this.resume,
          this.config,
          `${this.job.title} at ${this.job.company}`
        );
        await textarea.clear();
        await textarea.type(answer, { delay: 20 });
      } catch (err) {
        console.warn('[applicator] Could not fill textarea:', err);
      }
    }
  }

  protected async handleCoverLetter(): Promise<void> {
    const coverLetterSelectors = [
      'textarea[name*="cover"]',
      'textarea[id*="cover"]',
      'textarea[placeholder*="cover letter"]',
    ];

    for (const sel of coverLetterSelectors) {
      try {
        const el = this.page.locator(sel).first();
        const visible = await el.isVisible().catch(() => false);
        if (!visible) continue;

        const existing = await el.inputValue();
        if (existing.trim()) continue;

        const letter = await generateCoverLetter(
          this.job.title,
          this.job.company,
          this.job.description,
          this.resume,
          this.config
        );
        await el.clear();
        await el.type(letter, { delay: 15 });
        return;
      } catch { /* skip */ }
    }
  }

  protected async clickButton(labels: string[]): Promise<boolean> {
    for (const label of labels) {
      try {
        const btn = this.page.locator(`button:has-text("${label}"), input[type=submit][value*="${label}"]`).first();
        const visible = await btn.isVisible().catch(() => false);
        if (visible) {
          await btn.click();
          return true;
        }
      } catch { /* try next */ }
    }
    return false;
  }

  protected async waitForNavigation(ms = 3000): Promise<void> {
    await this.page.waitForTimeout(ms);
  }

  protected async verifySubmissionSuccess(): Promise<boolean> {
    try {
      // Check 1: URL changed away from the application page
      const currentUrl = this.page.url();
      const originalUrl = this.job.applyUrl;
      if (currentUrl !== originalUrl && !currentUrl.includes('/apply')) {
        return true;
      }

      // Check 2: Confirmation text visible on the page
      const bodyText = await this.page.evaluate(() => document.body.innerText.toLowerCase());
      const successPatterns = [
        'application submitted',
        'thank you for applying',
        'application received',
        "we'll be in touch",
        'successfully submitted',
        'your application has been',
        'application complete',
        'thanks for applying',
        'we have received your application',
        'you have successfully applied',
        'your application is complete',
        'application was submitted',
        'submitted successfully',
      ];
      return successPatterns.some(p => bodyText.includes(p));
    } catch {
      return false;
    }
  }

  abstract apply(): Promise<ApplicationResult>;
}
