import { BaseApplicator } from './base';
import type { ApplicationResult } from '../types';
import { answerQuestion, isOpenEndedQuestion } from '../form-answerer';

export class GenericApplicator extends BaseApplicator {
  async apply(): Promise<ApplicationResult> {
    const base: Omit<ApplicationResult, 'status' | 'errorMessage' | 'trapQuestion'> = {
      job: this.job,
      resumeFile: this.resumeFilePath,
      appliedAt: new Date().toISOString(),
    };

    // Skip custom career portals (Airbnb, Google, Meta, etc.) — too complex to automate reliably
    const customPortals = ['careers.airbnb.com', 'careers.google.com', 'careers.meta.com', 'jobs.apple.com', 'careers.microsoft.com'];
    try {
      const { hostname } = new URL(this.job.applyUrl);
      if (customPortals.includes(hostname)) {
        return { ...base, status: 'human_review', trapQuestion: 'Custom career portal — requires manual application' };
      }

      await this.launchBrowser();
      await this.page.goto(this.job.applyUrl, { waitUntil: 'domcontentloaded' });
      await this.waitForNavigation(2000);

      await this.clickButton(['Apply', 'Apply Now', 'Apply for this position', 'Apply for this job']);
      await this.waitForNavigation(2000);

      const trap = await this.checkHumanTrap();
      if (trap.flagged) {
        await this.closeBrowser();
        return { ...base, status: 'human_review', trapQuestion: trap.question };
      }

      await this.fillAllInputsByHeuristic();
      await this.handleOpenEndedQuestions();
      await this.handleCoverLetter();

      await this.uploadFile('input[type="file"]', this.resumeFilePath);
      await this.waitForNavigation(1500);

      const submitted = await this.clickButton(['Submit', 'Submit Application', 'Apply', 'Send Application', 'Apply Now']);
      if (!submitted) {
        await this.closeBrowser();
        return { ...base, status: 'failed', errorMessage: 'Submit button not found on generic form' };
      }

      await this.waitForNavigation(4000);
      const confirmed = await this.verifySubmissionSuccess();
      await this.closeBrowser();

      if (!confirmed) {
        return { ...base, status: 'failed', errorMessage: 'Submit clicked but no confirmation detected — possible validation error' };
      }
      return { ...base, status: 'applied' };
    } catch (err) {
      await this.closeBrowser();
      return { ...base, status: 'failed', errorMessage: String(err) };
    }
  }

  private async fillAllInputsByHeuristic(): Promise<void> {
    const knownFields: Array<[RegExp, string]> = [
      [/first\s*name/i, this.p.firstName || this.p.name.split(' ')[0]],
      [/last\s*name/i, this.p.lastName || this.p.name.split(' ').slice(1).join(' ')],
      [/full\s*name|your\s*name|^name$/i, this.p.name],
      [/email/i, this.p.email],
      [/phone|mobile|tel/i, this.p.phone],
      [/linkedin/i, this.p.linkedin],
      [/github/i, this.p.github],
      [/website|portfolio/i, this.p.portfolio],
      [/location|city|where/i, this.p.location],
    ];

    const inputs = await this.page.locator('input[type="text"]:visible, input[type="email"]:visible, input[type="tel"]:visible, input[type="url"]:visible').all();

    for (const input of inputs) {
      try {
        const existing = await input.inputValue();
        if (existing.trim()) continue;

        const id = await input.getAttribute('id');
        const name = await input.getAttribute('name') || '';
        const placeholder = await input.getAttribute('placeholder') || '';

        let labelText = placeholder;
        if (id) {
          const lbl = await this.page.locator(`label[for="${id}"]`).textContent().catch(() => '');
          if (lbl) labelText = lbl;
        }

        const searchText = `${labelText} ${name} ${placeholder}`.toLowerCase();

        for (const [pattern, value] of knownFields) {
          if (value && pattern.test(searchText)) {
            await input.type(value, { delay: 30 });
            break;
          }
        }
      } catch { /* skip */ }
    }

    await this.handleUnknownInputsWithClaude();
  }

  private async handleUnknownInputsWithClaude(): Promise<void> {
    const inputs = await this.page.locator('input[type="text"]:visible').all();
    for (const input of inputs) {
      try {
        const existing = await input.inputValue();
        if (existing.trim()) continue;

        const id = await input.getAttribute('id');
        let labelText = '';
        if (id) {
          labelText = await this.page.locator(`label[for="${id}"]`).textContent().catch(() => '') || '';
        }

        if (!labelText || !isOpenEndedQuestion(labelText)) continue;

        const answer = await answerQuestion(labelText, this.resume, this.config, `${this.job.title} at ${this.job.company}`);
        const shortAnswer = answer.split('.')[0] + '.';
        await input.type(shortAnswer, { delay: 30 });
      } catch { /* skip */ }
    }
  }
}
