import { BaseApplicator } from './base';
import type { ApplicationResult } from '../types';

export class WorkdayApplicator extends BaseApplicator {
  async apply(): Promise<ApplicationResult> {
    const base: Omit<ApplicationResult, 'status' | 'errorMessage' | 'trapQuestion'> = {
      job: this.job,
      resumeFile: this.resumeFilePath,
      appliedAt: new Date().toISOString(),
    };

    try {
      await this.launchBrowser();
      await this.page.goto(this.job.applyUrl, { waitUntil: 'domcontentloaded' });
      await this.waitForNavigation(3000);

      // Workday almost always requires account creation — flag for human review
      const loginRequired = await this.page.locator('text=/sign in|create account|log in/i').first().isVisible().catch(() => false);
      if (loginRequired) {
        await this.closeBrowser();
        return { ...base, status: 'human_review', trapQuestion: 'Workday requires account login/creation — apply manually' };
      }

      const trap = await this.checkHumanTrap();
      if (trap.flagged) {
        await this.closeBrowser();
        return { ...base, status: 'human_review', trapQuestion: trap.question };
      }

      const fieldMap: Array<[string, string]> = [
        ['[data-automation-id="legalNameSection_firstName"]', this.p.firstName || this.p.name.split(' ')[0]],
        ['[data-automation-id="legalNameSection_lastName"]', this.p.lastName || this.p.name.split(' ').slice(1).join(' ')],
        ['[data-automation-id="email"]', this.p.email],
        ['[data-automation-id="phone-number"]', this.p.phone],
      ];

      for (const [selector, value] of fieldMap) {
        if (value) await this.fillTextField(selector, value);
      }

      const uploadInput = this.page.locator('input[type="file"]').first();
      if (await uploadInput.isVisible().catch(() => false)) {
        await uploadInput.setInputFiles(this.resumeFilePath);
        await this.waitForNavigation(2000);
      }

      let step = 0;
      while (step < 6) {
        const trap2 = await this.checkHumanTrap();
        if (trap2.flagged) {
          await this.closeBrowser();
          return { ...base, status: 'human_review', trapQuestion: trap2.question };
        }

        await this.handleOpenEndedQuestions();

        const submitted = await this.clickButton(['Submit', 'Submit Application']);
        if (submitted) {
          await this.waitForNavigation(4000);
          const confirmed = await this.verifySubmissionSuccess();
          await this.closeBrowser();
          if (!confirmed) {
            return { ...base, status: 'failed', errorMessage: 'Submit clicked but no confirmation detected' };
          }
          return { ...base, status: 'applied' };
        }

        const next = await this.clickButton(['Next', 'Save and Continue', 'Continue']);
        if (!next) {
          await this.closeBrowser();
          return { ...base, status: 'failed', errorMessage: 'Submit button not found after all steps' };
        }
        await this.waitForNavigation(2000);
        step++;
      }

      await this.closeBrowser();
      return { ...base, status: 'failed', errorMessage: 'Reached max Workday steps without Submit' };
    } catch (err) {
      await this.closeBrowser();
      return { ...base, status: 'failed', errorMessage: String(err) };
    }
  }
}
