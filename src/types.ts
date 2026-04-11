export type AtsType = 'ashby' | 'greenhouse' | 'lever' | 'workday' | 'workable' | 'generic';

export type ResumeType = 'ai' | 'fullstack' | 'india';

export type Region = 'north_america' | 'emea' | 'apj';

export type ApplicationStatus = 'applied' | 'human_review' | 'failed' | 'skipped';

export interface PersonalConfig {
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  linkedin: string;
  github: string;
  portfolio: string;
  location: string;
}

export interface Config {
  personal: PersonalConfig;
  personal_india: PersonalConfig;
  schedule: { cron: string; timezone: string };
  playwright: { headless: boolean; slow_mo_ms: number; timeout_ms: number };
  claude_bin?: string;
  notion_token?: string;
  notion_database_id?: string;
  max_applications_per_run: number;
  delay_between_applications_ms: number;
  dry_run: boolean;
  skip_applied: boolean;
}

/** Returns the correct personal profile for the given job region */
export function getPersonalForRegion(config: Config, region: Region): PersonalConfig {
  return region === 'apj' ? config.personal_india : config.personal;
}

export interface ResumeData {
  raw: string;
  name: string;
  email: string;
  phone: string;
  summary: string;
  skills: string[];
  experience: ExperienceEntry[];
  projects: ProjectEntry[];
  education: EducationEntry[];
}

export interface ExperienceEntry {
  title: string;
  company: string;
  duration: string;
  bullets: string[];
}

export interface ProjectEntry {
  name: string;
  description: string;
  techStack: string[];
}

export interface EducationEntry {
  degree: string;
  institution: string;
  year: string;
}

export interface Job {
  title: string;
  company: string;
  url: string;
  applyUrl: string;
  salary: string;
  location: string;
  country: string;
  region: Region;
  techStack: string[];
  description: string;
  keyPoints: string[];
  atsType: AtsType;
  resumeType: ResumeType;
  founderName?: string;  // Set for WAAS jobs — the person who posted
}

export interface ClaudeEvaluation {
  keep: boolean;
  score: number;    // 1–10, Claude's semantic fit score
  domain: string;  // 'fullstack' | 'ai' | 'solutions' | 'devops' | 'irrelevant'
  reason: string;  // one-sentence explanation of the decision
}

export type AtsGrade = 'S' | 'A' | 'B' | 'C' | 'D';

export interface JobEvaluation {
  job: Job;
  atsScore: number;           // 1–10
  atsGrade: AtsGrade;        // S=9-10, A=7-8, B=5-6, C=3-4, D=1-2
  matchedKeywords: string[];
  missingKeywords: string[];  // sorted: techStack terms first
  scoredAt: string;           // ISO timestamp
  notionPageId?: string;      // set after push to Notion
}

export interface TrapResult {
  flagged: boolean;
  question?: string;
}

export interface ApplicationResult {
  job: Job;
  status: ApplicationStatus;
  resumeFile: string;
  appliedAt: string;
  errorMessage?: string;
  trapQuestion?: string;
}

export interface FormField {
  label: string;
  type: 'text' | 'email' | 'tel' | 'textarea' | 'file' | 'select' | 'checkbox' | 'unknown';
  selector: string;
  required: boolean;
  value?: string;
}
