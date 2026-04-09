import * as fs from 'fs';
import * as path from 'path';
import { chromium, Browser, Page } from 'playwright';
import type { Job, Config, Region } from './types';
import { detectAts, isDirectAtsBoard } from './ats-detector';
import { routeResume, detectRegionFromLocation } from './resume-router';
import { isAlreadyApplied } from './tracker';

const JOB_PORTALS_FILE = path.resolve(process.cwd(), 'job-portals.md');
const JOB_ROLES_FILE = path.resolve(process.cwd(), 'job-roles.md');

// Region-specific search keywords appended to role titles when querying job boards
const REGION_LOCATION_KEYWORDS: Record<Region, string[]> = {
  north_america: ['United States', 'Canada', 'US', 'USA', 'Remote US', 'Remote Canada'],
  emea: [
    'United Kingdom', 'Germany', 'Netherlands', 'France', 'Sweden', 'Ireland',
    'Spain', 'Portugal', 'Switzerland', 'Poland', 'Dubai', 'UAE', 'Israel',
    'Remote Europe', 'Remote EU', 'EMEA', 'Europe',
  ],
  apj: [
    'India', 'Singapore', 'Australia', 'Japan', 'Philippines', 'Malaysia',
    'Indonesia', 'Vietnam', 'South Korea', 'Hong Kong', 'New Zealand',
    'Remote India', 'Remote APAC', 'APJ', 'APAC',
  ],
};

function extractUrlsFromMd(filePath: string): Array<{ url: string; region: Region | null }> {
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');
  let currentRegion: Region | null = null;
  const results: Array<{ url: string; region: Region | null }> = [];

  for (const line of lines) {
    // Detect region headers in the markdown
    if (/north america/i.test(line)) currentRegion = 'north_america';
    else if (/emea/i.test(line)) currentRegion = 'emea';
    else if (/apj|asia pacific/i.test(line)) currentRegion = 'apj';

    const urlPattern = /https?:\/\/[^\s\)>|"'\]]+/g;
    const matches = line.match(urlPattern) || [];
    for (const url of matches) {
      if (
        !url.includes('substack.com') &&
        !url.includes('linkedin.com/in/') &&
        !url.includes('linkedin.com/company')
      ) {
        results.push({ url, region: currentRegion });
      }
    }
  }

  return [...new Map(results.map(r => [r.url, r])).values()];
}

function loadTargetRoles(): string[] {
  const content = fs.readFileSync(JOB_ROLES_FILE, 'utf-8');
  const lines = content.split('\n');
  const roles: string[] = [];
  let inList = false;
  for (const line of lines) {
    if (line.trim() === '## Roles') { inList = true; continue; }
    if (inList && line.startsWith('## ')) break;
    if (inList && line.startsWith('- ')) roles.push(line.replace(/^-\s+/, '').trim().toLowerCase());
  }
  return roles;
}

function matchesTargetRole(jobTitle: string, targetRoles: string[]): boolean {
  const lower = jobTitle.toLowerCase();
  return targetRoles.some(role => lower.includes(role));
}

function extractSalary(text: string): string {
  const patterns = [
    /\$[\d,]+(?:k|K)?(?:\s*[-–]\s*\$[\d,]+(?:k|K)?)?(?:\s*(?:per year|\/year|annually))?/,
    /(?:USD|CAD|GBP|EUR|INR|SGD|AUD|JPY)\s*[\d,]+(?:k|K)?(?:\s*[-–]\s*[\d,]+(?:k|K)?)?/,
    /[\d,]+(?:k|K)?\s*[-–]\s*[\d,]+(?:k|K)?\s*(?:USD|CAD|GBP|EUR|INR|SGD|AUD|LPA)/,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) return m[0].trim();
  }
  return 'N/A';
}

function extractTechStack(text: string): string[] {
  const techKeywords = [
    'python', 'typescript', 'javascript', 'go', 'golang', 'rust', 'java', 'kotlin', 'scala',
    'react', 'next.js', 'vue', 'angular', 'node.js', 'express', 'fastapi', 'django', 'flask',
    'postgresql', 'mysql', 'mongodb', 'redis', 'elasticsearch', 'cassandra',
    'aws', 'gcp', 'azure', 'kubernetes', 'docker', 'terraform', 'helm',
    'pytorch', 'tensorflow', 'langchain', 'openai', 'llm', 'rag', 'transformers',
    'graphql', 'rest', 'grpc', 'kafka', 'rabbitmq', 'celery',
    'c++', 'c#', '.net', 'ruby', 'rails', 'php', 'swift', 'dart', 'flutter',
  ];
  const lower = text.toLowerCase();
  return techKeywords.filter(t => lower.includes(t)).slice(0, 8);
}

function extractKeyPoints(description: string): string[] {
  return description
    .split(/[.!?]/)
    .map(s => s.trim())
    .filter(s => s.length > 30 && s.length < 150)
    .slice(0, 3);
}

function extractCompanyFromUrl(url: string): string {
  try {
    const { hostname, pathname } = new URL(url);
    if (hostname === 'jobs.ashbyhq.com') return pathname.split('/')[1] || hostname;
    if (hostname === 'job-boards.greenhouse.io') return pathname.split('/')[1] || hostname;
    if (hostname === 'jobs.lever.co') return pathname.split('/')[1] || hostname;
    return hostname.replace(/^www\./, '').split('.')[0];
  } catch {
    return 'Unknown';
  }
}

async function scrapeJobsFromAtsBoard(
  page: Page,
  boardUrl: string,
  targetRoles: string[],
  region: Region,
  config: Config
): Promise<Job[]> {
  const jobs: Job[] = [];
  try {
    await page.goto(boardUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(2000);

    const jobLinks = await page.evaluate((roles: string[]) => {
      const anchors = Array.from(document.querySelectorAll('a[href]')) as HTMLAnchorElement[];
      const results: Array<{ title: string; url: string }> = [];

      for (const a of anchors) {
        const headingEl = a.querySelector('h1, h2, h3');
        const rawText = headingEl?.textContent?.trim() || a.textContent?.trim() || '';
        // Strip metadata after bullet separator (Ashby/Greenhouse/Lever board pattern)
        const text = rawText.split('•')[0].trim();
        const href = a.getAttribute('href') || '';
        if (!text || !href) continue;

        const isJobLink = roles.some(role =>
          text.toLowerCase().includes(role)
        );

        if (isJobLink && (href.startsWith('http') || href.startsWith('/'))) {
          results.push({ title: text, url: href });
        }
      }
      return results;
    }, targetRoles);

    for (const { title, url } of jobLinks.slice(0, 5)) {
      const absoluteUrl = url.startsWith('http') ? url : new URL(url, boardUrl).href;
      if (isAlreadyApplied(absoluteUrl)) continue;

      const partialJob = {
        title,
        description: '',
        location: REGION_LOCATION_KEYWORDS[region][0],
        country: REGION_LOCATION_KEYWORDS[region][0],
        region,
      };

      jobs.push({
        ...partialJob,
        company: extractCompanyFromUrl(boardUrl),
        url: boardUrl,
        applyUrl: absoluteUrl,
        salary: 'N/A',
        techStack: [],
        keyPoints: [],
        atsType: detectAts(absoluteUrl),
        resumeType: routeResume(partialJob),
      });
    }
  } catch (err) {
    console.warn(`[discoverer] Failed to scrape ${boardUrl}: ${err}`);
  }
  return jobs;
}

async function enrichJobDetails(page: Page, job: Job): Promise<Job> {
  try {
    await page.goto(job.applyUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(1500);

    const text = await page.evaluate(() => document.body.innerText);

    job.salary = extractSalary(text);
    job.techStack = extractTechStack(text);
    job.keyPoints = extractKeyPoints(text);
    job.description = text.slice(0, 600);

    // Extract location from text
    const locationMatch = text.match(/(?:location|based in|office)[:\s]+([A-Z][^.\n]{3,50})/i);
    if (locationMatch) {
      job.location = locationMatch[1].trim();
      job.country = job.location;  // keep country in sync
      job.region = detectRegionFromLocation(job.location, job.country);
      job.resumeType = routeResume(job);
    }
  } catch (err) {
    console.warn(`[discoverer] Could not enrich ${job.applyUrl}: ${err}`);
  }
  return job;
}

export async function discoverJobs(config: Config, dryRun = false): Promise<Job[]> {
  const portalEntries = extractUrlsFromMd(JOB_PORTALS_FILE);
  const targetRoles = loadTargetRoles();

  console.log(`[discoverer] Loaded ${portalEntries.length} portals, ${targetRoles.length} target roles`);
  console.log(`[discoverer] Regions: North America | EMEA | APJ`);

  const browser: Browser = await chromium.launch({
    headless: config.playwright.headless,
    slowMo: 50,
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(config.playwright.timeout_ms);

  const allJobs: Job[] = [];

  for (const { url, region } of portalEntries) {
    if (!isDirectAtsBoard(url)) continue;

    const jobRegion: Region = region || 'north_america';
    const jobs = await scrapeJobsFromAtsBoard(page, url, targetRoles, jobRegion, config);
    allJobs.push(...jobs);
  }

  // Enrich with job details
  if (!dryRun) {
    for (let i = 0; i < allJobs.length; i++) {
      allJobs[i] = await enrichJobDetails(page, allJobs[i]);
      console.log(`[discoverer] [${i + 1}/${allJobs.length}] [${allJobs[i].region}] ${allJobs[i].title} @ ${allJobs[i].company} — Resume: ${allJobs[i].resumeType}`);
    }
  }

  await browser.close();

  const unique = allJobs.filter((j, idx, arr) =>
    arr.findIndex(x => x.applyUrl === j.applyUrl) === idx &&
    !isAlreadyApplied(j.applyUrl)
  );

  // Log summary by region
  const byRegion = unique.reduce((acc, j) => {
    acc[j.region] = (acc[j.region] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);
  console.log(`[discoverer] Found ${unique.length} new jobs — NA: ${byRegion.north_america || 0} | EMEA: ${byRegion.emea || 0} | APJ: ${byRegion.apj || 0}`);

  return unique;
}
