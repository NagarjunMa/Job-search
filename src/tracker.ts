import * as fs from 'fs';
import * as path from 'path';
import type { ApplicationResult } from './types';

const APPLICATIONS_MD = path.resolve(process.cwd(), 'applications.md');
const LOG_FILE = path.resolve(process.cwd(), 'applications', 'log.json');

function ensureLogDir(): void {
  const dir = path.dirname(LOG_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(LOG_FILE)) fs.writeFileSync(LOG_FILE, '[]');
}

function loadLog(): ApplicationResult[] {
  ensureLogDir();
  try {
    return JSON.parse(fs.readFileSync(LOG_FILE, 'utf-8')) as ApplicationResult[];
  } catch {
    return [];
  }
}

export function isAlreadyApplied(url: string): boolean {
  const log = loadLog();
  return log.some(entry => entry.job.url === url || entry.job.applyUrl === url);
}

function statusIcon(status: ApplicationResult['status']): string {
  switch (status) {
    case 'applied': return '✅ Applied';
    case 'human_review': return '⚠️ Human Review';
    case 'failed': return '❌ Failed';
    case 'skipped': return '⏭️ Skipped';
  }
}

function updateSummaryLine(content: string): string {
  const log = loadLog();
  const total = log.length;
  const applied = log.filter(e => e.status === 'applied').length;
  const humanReview = log.filter(e => e.status === 'human_review').length;
  const failed = log.filter(e => e.status === 'failed').length;
  const date = new Date().toISOString().split('T')[0];

  const newSummary = `Last updated: ${date} | Total: ${total} | ✅ Applied: ${applied} | ⚠️ Human Review: ${humanReview} | ❌ Failed: ${failed}`;
  return content.replace(
    /Last updated:.*$/m,
    newSummary
  );
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

export function trackApplication(result: ApplicationResult): void {
  // 1. Append to log.json
  ensureLogDir();
  const log = loadLog();
  log.push(result);
  fs.writeFileSync(LOG_FILE, JSON.stringify(log, null, 2));

  // 2. Update applications.md
  let content = fs.existsSync(APPLICATIONS_MD)
    ? fs.readFileSync(APPLICATIONS_MD, 'utf-8')
    : buildEmptyMd();

  const { job, status, resumeFile, appliedAt, trapQuestion } = result;

  const resumeLabel = resumeFile.includes('/ai/') ? 'AI' : resumeFile.includes('/india/') ? 'India' : 'Fullstack';
  const regionLabel = job.region === 'north_america' ? '🌎 NA' : job.region === 'emea' ? '🌍 EMEA' : '🌏 APJ';
  const salary = job.salary || 'N/A';
  const location = job.location || 'N/A';
  const keyPoints = truncate(job.keyPoints.slice(0, 3).join(', ') || job.description.slice(0, 80), 100);
  const techStack = truncate(job.techStack.join(', ') || 'N/A', 60);
  const dateStr = appliedAt.split('T')[0];

  const row = `| ${statusIcon(status)} | ${job.title} | ${job.company} | ${regionLabel} | ${salary} | ${location} | ${keyPoints} | ${techStack} | ${resumeLabel} | ${dateStr} | [Link](${job.applyUrl}) |`;

  // Insert row into Applied Jobs table (before the last empty row or at end of table)
  const tableEnd = content.indexOf('\n---\n\n## ⚠️');
  if (tableEnd !== -1) {
    content = content.slice(0, tableEnd) + '\n' + row + content.slice(tableEnd);
  } else {
    content += '\n' + row;
  }

  // If human review, also add to the human review section
  if (status === 'human_review' && trapQuestion) {
    const humanRow = `| ${job.title} | ${job.company} | ${truncate(trapQuestion, 100)} | [Link](${job.applyUrl}) |`;
    content = content.trimEnd() + '\n' + humanRow + '\n';
  }

  // Update summary line
  content = updateSummaryLine(content);

  fs.writeFileSync(APPLICATIONS_MD, content);

  console.log(`[tracker] ${statusIcon(status)}: ${job.title} @ ${job.company}`);
}

function buildEmptyMd(): string {
  return `# Job Applications Tracker

Last updated: — | Total: 0 | ✅ Applied: 0 | ⚠️ Human Review: 0 | ❌ Failed: 0

---

## Applied Jobs

| Status | Job Title | Company | Region | Salary | Location | Key Points | Tech Stack | Resume | Applied Date | Link |
|--------|-----------|---------|--------|--------|----------|------------|------------|--------|--------------|------|

---

## ⚠️ Jobs Requiring Human Review

These jobs were skipped because the application form contained questions that may detect automated/AI applicants.
**Apply to these manually.**

| Job Title | Company | Trap Question Detected | Link |
|-----------|---------|----------------------|------|
`;
}
