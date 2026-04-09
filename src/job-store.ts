import * as fs from 'fs';
import * as path from 'path';
import type { JobEvaluation } from './types';

const JOBS_DIR = path.resolve(process.cwd(), 'jobs');
const DISCOVERED_JSON = path.join(JOBS_DIR, 'discovered.json');

function ensureJobsDir(): void {
  if (!fs.existsSync(JOBS_DIR)) fs.mkdirSync(JOBS_DIR, { recursive: true });
  if (!fs.existsSync(DISCOVERED_JSON)) fs.writeFileSync(DISCOVERED_JSON, '[]');
}

export function loadDiscovered(): JobEvaluation[] {
  ensureJobsDir();
  try {
    return JSON.parse(fs.readFileSync(DISCOVERED_JSON, 'utf-8'));
  } catch {
    return [];
  }
}

export function saveDiscovered(evals: JobEvaluation[]): void {
  ensureJobsDir();
  fs.writeFileSync(DISCOVERED_JSON, JSON.stringify(evals, null, 2));
}
