import { BaseApplicator } from './base';
import type { ApplicationResult } from '../types';

export class AshbyApplicator extends BaseApplicator {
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

      // Click "Apply" if on a job detail page (not the form yet)
      await this.clickButton(['Apply', 'Apply Now', 'Apply for this job', 'Apply for this position']);
      await this.waitForNavigation(2000);

      // Human trap check before touching the form
      const trap = await this.checkHumanTrap();
      if (trap.flagged) {
        await this.closeBrowser();
        return { ...base, status: 'human_review', trapQuestion: trap.question };
      }

      // Ashby multi-step wizard — loop through steps
      const maxSteps = 8;
      for (let step = 0; step < maxSteps; step++) {
        await this.fillStandardFields();
        await this.uploadResumeIfPresent();
        await this.handleOpenEndedQuestions();
        await this.handleCoverLetter();

        // Check trap on each step (some appear mid-form)
        const stepTrap = await this.checkHumanTrap();
        if (stepTrap.flagged) {
          await this.closeBrowser();
          return { ...base, status: 'human_review', trapQuestion: stepTrap.question };
        }

        // Try Submit first (final step)
        const submitted = await this.clickButton(['Submit Application', 'Submit', 'Send Application', 'Complete Application']);
        if (submitted) {
          await this.waitForNavigation(4000);
          const confirmed = await this.verifySubmissionSuccess();
          await this.closeBrowser();
          if (!confirmed) {
            return {
              ...base,
              status: 'failed',
              errorMessage: 'Submit clicked but no confirmation page detected — possible form validation error or missing required field',
            };
          }
          return { ...base, status: 'applied' };
        }

        // Try advancing to next step
        const advanced = await this.clickButton(['Next', 'Continue', 'Next Step', 'Proceed', 'Save and Continue']);
        if (!advanced) {
          // Neither Submit nor Next found — stuck
          await this.closeBrowser();
          return {
            ...base,
            status: 'failed',
            errorMessage: 'Submit button not found — form may require login, CAPTCHA, or manual completion',
          };
        }

        await this.waitForNavigation(2000);
      }

      // Hit maxSteps without finding Submit
      await this.closeBrowser();
      return {
        ...base,
        status: 'failed',
        errorMessage: 'Reached max form steps without finding Submit — add this job to Human Review',
      };
    } catch (err) {
      await this.closeBrowser();
      return { ...base, status: 'failed', errorMessage: String(err) };
    }
  }

  private async uploadResumeIfPresent(): Promise<void> {
    const selectors = [
      'input[type="file"][accept*="pdf"]',
      'input[type="file"][accept*=".pdf"]',
      'input[type="file"]',
    ];
    for (const sel of selectors) {
      const success = await this.uploadFile(sel, this.resumeFilePath);
      if (success) return;
    }
  }
}
