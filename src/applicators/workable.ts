import { BaseApplicator } from './base';
import type { ApplicationResult } from '../types';

export class WorkableApplicator extends BaseApplicator {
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

      await this.clickButton(['Apply', 'Apply Now', 'Apply for this position']);
      await this.waitForNavigation(2000);

      const trap = await this.checkHumanTrap();
      if (trap.flagged) {
        await this.closeBrowser();
        return { ...base, status: 'human_review', trapQuestion: trap.question };
      }

      await this.fillByLabel('First name', this.p.firstName || this.p.name.split(' ')[0]);
      await this.fillByLabel('Last name', this.p.lastName || this.p.name.split(' ').slice(1).join(' '));
      await this.fillByLabel('Email', this.p.email);
      await this.fillByLabel('Phone', this.p.phone);
      await this.fillByLabel('LinkedIn', this.p.linkedin);

      await this.uploadFile('input[type="file"][accept*="pdf"], input[type="file"]', this.resumeFilePath);
      await this.waitForNavigation(1500);

      await this.handleOpenEndedQuestions();
      await this.handleCoverLetter();

      const submitted = await this.clickButton(['Submit Application', 'Submit', 'Apply Now']);
      if (!submitted) {
        await this.closeBrowser();
        return { ...base, status: 'failed', errorMessage: 'Submit button not found' };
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
}
