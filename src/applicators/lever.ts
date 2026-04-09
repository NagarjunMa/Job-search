import { BaseApplicator } from './base';
import type { ApplicationResult } from '../types';

export class LeverApplicator extends BaseApplicator {
  async apply(): Promise<ApplicationResult> {
    const base: Omit<ApplicationResult, 'status' | 'errorMessage' | 'trapQuestion'> = {
      job: this.job,
      resumeFile: this.resumeFilePath,
      appliedAt: new Date().toISOString(),
    };

    try {
      await this.launchBrowser();
      await this.page.goto(this.job.applyUrl, { waitUntil: 'domcontentloaded' });
      await this.waitForNavigation(2000);

      await this.clickButton(['Apply', 'Apply for this position', 'Apply Now']);
      await this.waitForNavigation(2000);

      const trap = await this.checkHumanTrap();
      if (trap.flagged) {
        await this.closeBrowser();
        return { ...base, status: 'human_review', trapQuestion: trap.question };
      }

      const fieldMappings: Array<[string, string]> = [
        ['input[name="name"]', this.p.name],
        ['input[name="email"]', this.p.email],
        ['input[name="phone"]', this.p.phone],
        ['input[name="urls[LinkedIn]"]', this.p.linkedin],
        ['input[name="urls[GitHub]"]', this.p.github],
        ['input[name="urls[Portfolio]"]', this.p.portfolio],
      ];

      for (const [selector, value] of fieldMappings) {
        if (value) await this.fillTextField(selector, value);
      }

      await this.uploadFile('input[type="file"]', this.resumeFilePath);
      await this.waitForNavigation(1500);

      await this.handleCoverLetter();
      await this.handleOpenEndedQuestions();
      await this.handleLeverCustomQuestions();

      const submitted = await this.clickButton(['Submit Application', 'Submit', 'Apply']);
      if (!submitted) {
        await this.closeBrowser();
        return { ...base, status: 'failed', errorMessage: 'Submit button not found — form may require additional fields or login' };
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

  private async handleLeverCustomQuestions(): Promise<void> {
    const fields = await this.page.locator('.application-question').all();
    for (const field of fields) {
      try {
        const label = await field.locator('label, .application-label').first().textContent().catch(() => '');
        if (!label) continue;
        const textarea = field.locator('textarea').first();
        const isVisible = await textarea.isVisible().catch(() => false);
        if (!isVisible) continue;
        const existing = await textarea.inputValue().catch(() => '');
        if (existing.trim()) continue;
        const { answerQuestion } = await import('../form-answerer');
        const answer = await answerQuestion(label, this.resume, this.config, `${this.job.title} at ${this.job.company}`);
        await textarea.type(answer, { delay: 20 });
      } catch { /* skip */ }
    }
  }
}
