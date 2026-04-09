import { BaseApplicator } from './base';
import type { ApplicationResult } from '../types';

export class GreenhouseApplicator extends BaseApplicator {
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

      // If this is a job description page without an inline form, click Apply to get to the form
      const hasFormFields = await this.page.locator('input[type="text"]:visible, input[type="email"]:visible').first().isVisible().catch(() => false);
      if (!hasFormFields) {
        const clicked = await this.clickButton(['Apply Now', 'Apply for this job', 'Apply', 'Start Application']);
        if (clicked) await this.waitForNavigation(3000);
      }

      // Check for login/account wall — flag for manual review
      const loginRequired = await this.page.locator('text=/sign in|create account|log in|sign up/i').first().isVisible().catch(() => false);
      if (loginRequired) {
        await this.closeBrowser();
        return { ...base, status: 'human_review', trapQuestion: 'Greenhouse form requires account login — apply manually' };
      }

      const trap = await this.checkHumanTrap();
      if (trap.flagged) {
        await this.closeBrowser();
        return { ...base, status: 'human_review', trapQuestion: trap.question };
      }

      // Try standard Greenhouse selectors first, then fall back to label-based filling
      const filledById = await this.fillTextField('#first_name', this.p.firstName || this.p.name.split(' ')[0]);
      if (!filledById) {
        // Airbnb and other custom Greenhouse hosts use label-based inputs
        await this.fillByLabel('First Name', this.p.firstName || this.p.name.split(' ')[0]);
        await this.fillByLabel('Last Name', this.p.lastName || this.p.name.split(' ').slice(1).join(' '));
        await this.fillByLabel('Email', this.p.email);
        await this.fillByLabel('Phone', this.p.phone);
      } else {
        await this.fillTextField('#last_name', this.p.lastName || this.p.name.split(' ').slice(1).join(' '));
        await this.fillTextField('#email', this.p.email);
        await this.fillTextField('#phone', this.p.phone);
      }

      if (this.p.linkedin) {
        await this.fillTextField('input[id*="linkedin"]', this.p.linkedin);
        await this.fillTextField('input[name*="linkedin"]', this.p.linkedin);
      }

      // Resume upload
      await this.uploadFile('input[type="file"]', this.resumeFilePath);
      await this.waitForNavigation(1500);

      await this.handleCustomQuestions();
      await this.handleOpenEndedQuestions();
      await this.handleCoverLetter();

      const submitted = await this.clickButton(['Submit Application', 'Submit', 'Apply']);
      if (!submitted) {
        await this.closeBrowser();
        return { ...base, status: 'failed', errorMessage: 'Submit button not found — form may require additional fields or login' };
      }

      await this.waitForNavigation(4000);
      const confirmed = await this.verifySubmissionSuccess();
      await this.closeBrowser();

      if (!confirmed) {
        return { ...base, status: 'failed', errorMessage: 'Submit clicked but no confirmation detected — possible validation error or missing required field' };
      }
      return { ...base, status: 'applied' };
    } catch (err) {
      await this.closeBrowser();
      return { ...base, status: 'failed', errorMessage: String(err) };
    }
  }

  private async handleCustomQuestions(): Promise<void> {
    const fields = await this.page.locator('.field').all();
    for (const field of fields) {
      try {
        const label = await field.locator('label').first().textContent().catch(() => '');
        if (!label) continue;
        const input = field.locator('input[type="text"], input[type="url"]').first();
        const isVisible = await input.isVisible().catch(() => false);
        if (!isVisible) continue;
        const existing = await input.inputValue().catch(() => '');
        if (existing) continue;
        const lowerLabel = label.toLowerCase();
        let value = '';
        if (lowerLabel.includes('linkedin')) value = this.p.linkedin;
        else if (lowerLabel.includes('github')) value = this.p.github;
        else if (lowerLabel.includes('website') || lowerLabel.includes('portfolio')) value = this.p.portfolio;
        else if (lowerLabel.includes('location') || lowerLabel.includes('city')) value = this.p.location;
        if (value) await input.type(value, { delay: 30 });
      } catch { /* skip */ }
    }
  }
}
