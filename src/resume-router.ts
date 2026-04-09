import * as fs from 'fs';
import * as path from 'path';
import type { ResumeType, Region, Job } from './types';

const AI_KEYWORDS = [
  'ai engineer', 'genai', 'gen ai', 'generative ai', 'research engineer',
  'machine learning', 'ml engineer', 'llm', 'artificial intelligence',
  'deep learning', 'computer vision', 'nlp engineer', 'ai researcher',
  'foundation model', 'applied scientist', 'data scientist',
];

// Countries where the India resume (with Indian address) is preferred
const APJ_INDIA_COUNTRIES = [
  'india', 'indian', 'bangalore', 'bengaluru', 'mumbai', 'delhi', 'hyderabad',
  'pune', 'chennai', 'kolkata', 'ahmedabad',
  // Broader APAC where Indian candidates apply with India resume
  'singapore', 'malaysia', 'philippines', 'indonesia', 'thailand',
  'vietnam', 'sri lanka', 'bangladesh', 'nepal', 'pakistan',
  'australia', 'new zealand', 'japan', 'south korea', 'taiwan', 'hong kong',
];

function resumeExists(type: ResumeType): boolean {
  const dir = path.resolve(process.cwd(), 'resume', type);
  if (!fs.existsSync(dir)) return false;
  return fs.readdirSync(dir).some(f => f.toLowerCase().endsWith('.pdf'));
}

function isApjJob(job: Pick<Job, 'location' | 'country' | 'region' | 'description'>): boolean {
  if (job.region === 'apj') return true;
  const searchText = `${job.location} ${job.country} ${job.description}`.toLowerCase();
  return APJ_INDIA_COUNTRIES.some(country => searchText.includes(country));
}

function isAiRole(job: Pick<Job, 'title' | 'description'>): boolean {
  const searchText = `${job.title} ${job.description}`.toLowerCase();
  return AI_KEYWORDS.some(kw => searchText.includes(kw));
}

export function routeResume(job: Pick<Job, 'title' | 'description' | 'location' | 'country' | 'region'>): ResumeType {
  // Priority 1: APJ/APAC region → use India resume if available
  if (isApjJob(job as Job) && resumeExists('india')) return 'india';

  // Priority 2: AI/ML roles → use AI resume
  if (isAiRole(job as Job) && resumeExists('ai')) return 'ai';

  // Default: fullstack resume
  return 'fullstack';
}

export function detectRegionFromLocation(location: string, country: string): Region {
  const text = `${location} ${country}`.toLowerCase();

  // APJ countries
  const apjKeywords = [
    'india', 'singapore', 'australia', 'new zealand', 'japan', 'south korea',
    'korea', 'taiwan', 'hong kong', 'china', 'malaysia', 'philippines',
    'indonesia', 'thailand', 'vietnam', 'bangladesh', 'sri lanka', 'nepal',
    'pakistan', 'apac', 'apj', 'asia pacific', 'oceania',
  ];

  // EMEA countries
  const emeaKeywords = [
    'uk', 'united kingdom', 'england', 'london', 'germany', 'berlin', 'munich',
    'france', 'paris', 'netherlands', 'amsterdam', 'sweden', 'stockholm',
    'denmark', 'copenhagen', 'norway', 'oslo', 'finland', 'helsinki',
    'switzerland', 'zurich', 'austria', 'vienna', 'belgium', 'brussels',
    'ireland', 'dublin', 'spain', 'madrid', 'barcelona', 'italy', 'milan',
    'rome', 'poland', 'warsaw', 'portugal', 'lisbon', 'czech', 'prague',
    'romania', 'bucharest', 'hungary', 'budapest', 'greece', 'athens',
    'luxembourg', 'uae', 'dubai', 'abu dhabi', 'saudi arabia', 'riyadh',
    'israel', 'tel aviv', 'qatar', 'doha', 'bahrain', 'kuwait', 'jordan',
    'egypt', 'cairo', 'south africa', 'johannesburg', 'nigeria', 'lagos',
    'kenya', 'nairobi', 'ghana', 'accra', 'morocco', 'casablanca',
    'emea', 'europe', 'middle east', 'africa',
  ];

  if (apjKeywords.some(kw => text.includes(kw))) return 'apj';
  if (emeaKeywords.some(kw => text.includes(kw))) return 'emea';
  return 'north_america'; // Default
}
