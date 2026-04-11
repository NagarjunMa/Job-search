import * as fs from 'fs';
import * as path from 'path';
import { chromium, Page } from 'playwright';
import type { Job, Config, Region } from './types';
import { detectAts } from './ats-detector';
import { routeResume, detectRegionFromLocation } from './resume-router';
import { isAlreadyApplied } from './tracker';

const JOB_PORTALS_FILE = path.resolve(process.cwd(), 'job-portals.md');
const VERIFIED_PORTALS_FILE = path.resolve(process.cwd(), 'data', 'verified-portals.json');
const JOB_ROLES_FILE = path.resolve(process.cwd(), 'job-roles.md');

// ─── File Readers ──────────────────────────────────────────────────────────────

interface VerifiedPortal {
  company: string;
  ats: 'greenhouse' | 'lever' | 'ashby';
  slug: string;
  region: Region;
  website?: string;
  batch?: string;
}

function loadVerifiedPortals(): VerifiedPortal[] {
  // Priority 1: Load from harvester output (dynamic list)
  if (fs.existsSync(VERIFIED_PORTALS_FILE)) {
    try {
      const data = fs.readFileSync(VERIFIED_PORTALS_FILE, 'utf-8');
      return JSON.parse(data) as VerifiedPortal[];
    } catch (err) {
      console.warn(`[discoverer] Failed to load verified portals: ${err}`);
    }
  }

  // Priority 2: Fall back to manual job-portals.md (backward compatible)
  console.log('[discoverer] Using manual job-portals.md (no verified-portals.json found — run `make harvest` to generate)');
  return [];
}

function getAtsHostname(ats: 'greenhouse' | 'lever' | 'ashby'): string {
  switch (ats) {
    case 'greenhouse': return 'job-boards.greenhouse.io';
    case 'lever': return 'jobs.lever.co';
    case 'ashby': return 'jobs.ashbyhq.com';
  }
}

function extractUrlsFromMd(filePath: string): Array<{ url: string; region: Region | null }> {
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');
  let currentRegion: Region | null = null;
  const results: Array<{ url: string; region: Region | null }> = [];

  for (const line of lines) {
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

// ─── Helpers ───────────────────────────────────────────────────────────────────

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

function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

// ─── Generic API Fetch (with timeout) ─────────────────────────────────────────

async function apiFetch(url: string, opts?: RequestInit): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(url, { ...opts, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function makeJob(
  title: string,
  company: string,
  boardUrl: string,
  applyUrl: string,
  location: string,
  region: Region,
  atsType: Job['atsType'],
  description = '',
  techStack: string[] = [],
  salary = 'N/A',
): Job {
  const partial = { title, location, country: location, region, description };
  return {
    title,
    company,
    url: boardUrl,
    applyUrl,
    salary,
    location,
    country: location,
    region,
    techStack,
    description,
    keyPoints: [],
    atsType,
    resumeType: routeResume(partial),
  };
}

// ─── Track A: Greenhouse Public API ──────────────────────────────────────────
// https://boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true
// Returns ALL open jobs for a company, with optional description HTML.

async function fetchFromGreenhouseApi(
  slug: string,
  defaultRegion: Region,
  targetRoles: string[],
): Promise<Job[]> {
  try {
    const data = await apiFetch(
      `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`,
    );
    const jobs: Job[] = [];
    for (const item of data.jobs || []) {
      if (!matchesTargetRole(item.title, targetRoles)) continue;

      const rawLocation = item.location?.name || '';
      const detected = detectRegionFromLocation(rawLocation, '');
      const region: Region = detected !== 'north_america' ? detected : defaultRegion;

      const descRaw = item.content ? stripHtml(item.content).slice(0, 600) : '';
      const techStack = extractTechStack(descRaw);

      jobs.push(makeJob(
        item.title,
        slug,
        `https://job-boards.greenhouse.io/${slug}`,
        item.absolute_url,
        rawLocation,
        region,
        'greenhouse',
        descRaw,
        techStack,
      ));
    }
    return jobs;
  } catch (err) {
    console.warn(`[discoverer] Greenhouse API failed for ${slug}: ${err}`);
    return [];
  }
}

// ─── Track B: Lever Public API ────────────────────────────────────────────────
// https://api.lever.co/v0/postings/{slug}?mode=json
// Returns all open postings with category, tags, and description.

async function fetchFromLeverApi(
  slug: string,
  defaultRegion: Region,
  targetRoles: string[],
): Promise<Job[]> {
  try {
    const data: any[] = await apiFetch(
      `https://api.lever.co/v0/postings/${slug}?mode=json`,
    );
    const jobs: Job[] = [];
    for (const item of data || []) {
      if (!matchesTargetRole(item.text, targetRoles)) continue;

      const rawLocation = item.categories?.location || item.tags?.find((t: string) =>
        /remote|usa|canada|uk|india|singapore/i.test(t),
      ) || '';
      const detected = detectRegionFromLocation(rawLocation, '');
      const region: Region = detected !== 'north_america' ? detected : defaultRegion;

      const descRaw = item.descriptionPlain
        ? item.descriptionPlain.slice(0, 600)
        : stripHtml(item.description || '').slice(0, 600);
      const techStack = extractTechStack(descRaw);

      jobs.push(makeJob(
        item.text,
        slug,
        `https://jobs.lever.co/${slug}`,
        item.hostedUrl,
        rawLocation,
        region,
        'lever',
        descRaw,
        techStack,
      ));
    }
    return jobs;
  } catch (err) {
    console.warn(`[discoverer] Lever API failed for ${slug}: ${err}`);
    return [];
  }
}

// ─── Track C: Ashby Public API ────────────────────────────────────────────────
// https://api.ashbyhq.com/posting-public/job-board/{slug}
// Returns all active job postings with title, location, team, and external link.

async function fetchFromAshbyApi(
  slug: string,
  defaultRegion: Region,
  targetRoles: string[],
): Promise<Job[]> {
  try {
    const data = await apiFetch(
      `https://api.ashbyhq.com/posting-public/job-board/${slug}`,
    );
    const jobs: Job[] = [];
    for (const item of data.jobPostings || []) {
      if (!matchesTargetRole(item.title, targetRoles)) continue;

      const rawLocation = item.locationName || (item.isRemote ? 'Remote' : '');
      const detected = detectRegionFromLocation(rawLocation, '');
      const region: Region = detected !== 'north_america' ? detected : defaultRegion;

      const applyUrl = item.externalLink || `https://jobs.ashbyhq.com/${slug}/${item.id}`;

      jobs.push(makeJob(
        item.title,
        slug,
        `https://jobs.ashbyhq.com/${slug}`,
        applyUrl,
        rawLocation,
        region,
        'ashby',
      ));
    }
    return jobs;
  } catch (err) {
    console.warn(`[discoverer] Ashby API failed for ${slug}: ${err}`);
    return [];
  }
}

// ─── Track D: Workable Playwright Scrape ──────────────────────────────────────
// Workable has no public API; scrape the board page HTML.

async function scrapeWorkableBoard(
  page: Page,
  boardUrl: string,
  targetRoles: string[],
  region: Region,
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
        const text = rawText
          .split('•')[0]
          .split(' — ')[0]
          .replace(/\s+(On-site|Remote|Hybrid|Full[- ]?[Tt]ime|Part[- ]?[Tt]ime|Intern)\b.*$/i, '')
          .trim();
        const href = a.getAttribute('href') || '';
        if (!text || !href) continue;
        if (roles.some(role => text.toLowerCase().includes(role))) {
          results.push({ title: text, url: href });
        }
      }
      return results;
    }, targetRoles);

    for (const { title, url } of jobLinks.slice(0, 20)) {
      const absoluteUrl = url.startsWith('http') ? url : new URL(url, boardUrl).href;
      if (isAlreadyApplied(absoluteUrl)) continue;
      jobs.push(makeJob(
        title,
        extractCompanyFromUrl(boardUrl),
        boardUrl,
        absoluteUrl,
        '',
        region,
        'workable',
      ));
    }
  } catch (err) {
    console.warn(`[discoverer] Workable scrape failed for ${boardUrl}: ${err}`);
  }
  return jobs;
}

// ─── Track E: RemoteOK JSON API ───────────────────────────────────────────────
// https://remoteok.io/remote-jobs.json — public, no auth, returns all remote jobs.
// First element is a legal/meta notice; real jobs start from index 1.

async function fetchFromRemoteOK(targetRoles: string[]): Promise<Job[]> {
  try {
    const data: any[] = await apiFetch('https://remoteok.io/remote-jobs.json', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36' },
    });

    const jobs: Job[] = [];
    for (const item of data.slice(1)) { // skip first meta entry
      if (!item.position || !matchesTargetRole(item.position, targetRoles)) continue;

      const rawLocation = item.location || 'Worldwide';
      const detected = detectRegionFromLocation(rawLocation, '');
      const techStack: string[] = Array.isArray(item.tags) ? item.tags.slice(0, 8) : [];
      const descRaw = stripHtml(item.description || '').slice(0, 600);

      jobs.push(makeJob(
        item.position,
        item.company || 'Unknown',
        'https://remoteok.io/',
        item.url || `https://remoteok.io/l/${item.slug}`,
        rawLocation,
        detected,
        'generic',
        descRaw,
        techStack,
        item.salary || 'N/A',
      ));
    }
    console.log(`[discoverer] RemoteOK: ${jobs.length} matching jobs`);
    return jobs;
  } catch (err) {
    console.warn(`[discoverer] RemoteOK API failed: ${err}`);
    return [];
  }
}

// ─── Track F: We Work Remotely Playwright Scrape ──────────────────────────────
// Static HTML listings — no login, no JS framework. Works reliably with Playwright.

async function scrapeWeWorkRemotely(page: Page, targetRoles: string[]): Promise<Job[]> {
  const jobs: Job[] = [];
  const searchTerms = ['software engineer', 'backend engineer', 'full stack engineer'];

  for (const term of searchTerms) {
    try {
      const url = `https://weworkremotely.com/remote-jobs/search?term=${encodeURIComponent(term)}`;
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForTimeout(1500);

      const listings = await page.evaluate(() => {
        const results: Array<{ title: string; company: string; href: string }> = [];
        document.querySelectorAll('section.jobs li a[href]').forEach(a => {
          const title =
            a.querySelector('.title')?.textContent?.trim() ||
            a.querySelector('span[class*="title"]')?.textContent?.trim() || '';
          const company =
            a.querySelector('.company')?.textContent?.trim() ||
            a.querySelector('span[class*="company"]')?.textContent?.trim() || '';
          const href = a.getAttribute('href') || '';
          if (title && href && !href.includes('weworkremotely.com/companies')) {
            results.push({ title, company, href });
          }
        });
        return results;
      });

      for (const { title, company, href } of listings) {
        if (!matchesTargetRole(title, targetRoles)) continue;
        const applyUrl = href.startsWith('http') ? href : `https://weworkremotely.com${href}`;
        if (isAlreadyApplied(applyUrl)) continue;
        jobs.push(makeJob(
          title,
          company || extractCompanyFromUrl(applyUrl),
          'https://weworkremotely.com/',
          applyUrl,
          'Remote',
          'north_america',
          'generic',
        ));
      }
    } catch (err) {
      console.warn(`[discoverer] WeWorkRemotely failed for "${term}": ${err}`);
    }
  }

  const unique = jobs.filter((j, i, arr) => arr.findIndex(x => x.applyUrl === j.applyUrl) === i);
  console.log(`[discoverer] WeWorkRemotely: ${unique.length} matching jobs`);
  return unique;
}

// ─── Track G: Work at a Startup (WAAS) Playwright Scrape ─────────────────────
// Founder-posted jobs — capture the recruiter/founder name for direct outreach.

async function scrapeWorkAtAStartup(page: Page, targetRoles: string[]): Promise<Job[]> {
  const jobs: Job[] = [];

  try {
    const url = 'https://workatastartup.com/jobs';
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(2000);

    // Scroll to load more jobs (WAAS uses infinite scroll)
    await page.evaluate(() => {
      window.scrollBy(0, window.innerHeight * 3);
    });
    await page.waitForTimeout(1500);

    const listings = await page.evaluate(() => {
      const results: Array<{ title: string; company: string; href: string; founder: string }> = [];

      // Target the job listing container — adjust selectors as needed
      document.querySelectorAll('[data-testid="job-card"], .job-card, div[class*="JobCard"]').forEach(card => {
        // Extract title
        const titleEl = card.querySelector('h2, h3, [class*="title"]');
        const title = titleEl?.textContent?.trim() || '';

        // Extract company
        const companyEl = card.querySelector('[class*="company"], [class*="startup"]');
        const company = companyEl?.textContent?.trim() || '';

        // Extract apply URL
        const linkEl = card.querySelector('a[href]');
        const href = linkEl?.getAttribute('href') || '';

        // Extract founder/recruiter name (often near "posted by" or in the card metadata)
        const founderEl = card.querySelector('[class*="founder"], [class*="recruiter"], [class*="postedBy"]');
        const founder = founderEl?.textContent?.trim() || '';

        if (title && href) {
          results.push({ title, company, href, founder });
        }
      });

      return results;
    });

    for (const { title, company, href, founder } of listings) {
      if (!matchesTargetRole(title, targetRoles)) continue;
      const applyUrl = href.startsWith('http') ? href : `https://workatastartup.com${href}`;
      if (isAlreadyApplied(applyUrl)) continue;

      const job = makeJob(
        title,
        company || 'Unknown Startup',
        'https://workatastartup.com/',
        applyUrl,
        'Remote', // WAAS defaults to remote
        'north_america',
        'generic',
      );

      // Capture founder/recruiter name for direct outreach
      if (founder) {
        job.founderName = founder;
      }

      jobs.push(job);
    }

    console.log(`[discoverer] WorkAtAStartup: ${jobs.length} matching jobs`);
  } catch (err) {
    console.warn(`[discoverer] WorkAtAStartup failed: ${err}`);
  }

  return jobs;
}

// ─── Job Enrichment ───────────────────────────────────────────────────────────
// Visit individual job page to extract description, salary, tech stack, location.
// Already called for all jobs — provides the most accurate per-job data.

async function enrichJobDetails(page: Page, job: Job): Promise<Job> {
  try {
    await page.goto(job.applyUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(1500);

    const text = await page.evaluate(() => document.body.innerText);

    if (!job.description || job.description.length < 100) {
      job.description = text.slice(0, 600);
    }
    if (job.salary === 'N/A') job.salary = extractSalary(text);
    if (job.techStack.length === 0) job.techStack = extractTechStack(text);
    job.keyPoints = extractKeyPoints(job.description);

    // Update region from labelled location field
    const locationMatch = text.match(/(?:location|based in|office)[:\s]+([A-Z][^.\n]{3,50})/i);
    if (locationMatch) {
      job.location = locationMatch[1].trim();
      job.country = job.location;
      job.region = detectRegionFromLocation(job.location, job.country);
      job.resumeType = routeResume(job);
    } else {
      // Fallback: scan full page text for region keywords
      const detectedRegion = detectRegionFromLocation(text.slice(0, 2000), '');
      if (detectedRegion !== 'north_america') {
        job.region = detectedRegion;
        job.resumeType = routeResume(job);
      }
    }
  } catch (err) {
    console.warn(`[discoverer] Could not enrich ${job.applyUrl}: ${err}`);
  }
  return job;
}

// ─── Main Discovery Orchestrator ──────────────────────────────────────────────

export async function discoverJobs(config: Config, dryRun = false): Promise<Job[]> {
  const targetRoles = loadTargetRoles();
  const verifiedPortals = loadVerifiedPortals();

  // Try verified portals first; fallback to manual job-portals.md
  let portalEntries: Array<{ url: string; region: Region | null }>;
  if (verifiedPortals.length > 0) {
    portalEntries = verifiedPortals.map(p => ({
      url: `https://${getAtsHostname(p.ats)}/${p.slug}`,
      region: p.region,
    }));
    console.log(`[discoverer] Loaded ${portalEntries.length} verified portals from harvester`);
  } else {
    portalEntries = extractUrlsFromMd(JOB_PORTALS_FILE);
    console.log(`[discoverer] Loaded ${portalEntries.length} manual portals from job-portals.md`);
  }

  // Count how many portals are actionable per ATS type
  const stats = { greenhouse: 0, lever: 0, ashby: 0, workable: 0, skipped: 0 };

  const browser = await chromium.launch({ headless: config.playwright.headless, slowMo: 50 });
  const page = await browser.newPage();
  page.setDefaultTimeout(config.playwright.timeout_ms);

  const allJobs: Job[] = [];

  // ── Batch-process ATS APIs in parallel (25 companies per batch) ──
  const BATCH_SIZE = 25;

  // Separate portals by ATS type
  const greenhousePortals = portalEntries.filter(({ url }) => url.includes('job-boards.greenhouse.io'));
  const leverPortals = portalEntries.filter(({ url }) => url.includes('jobs.lever.co'));
  const ashbyPortals = portalEntries.filter(({ url }) => url.includes('jobs.ashbyhq.com'));
  const workablePortals = portalEntries.filter(({ url }) => url.includes('apply.workable.com'));

  // Helper to extract slug from URL
  const extractSlug = (url: string) => new URL(url).pathname.split('/').filter(Boolean)[0];

  // Batch-process Greenhouse
  for (let i = 0; i < greenhousePortals.length; i += BATCH_SIZE) {
    const batch = greenhousePortals.slice(i, i + BATCH_SIZE);
    const batchResults = await Promise.all(
      batch.map(({ region, url }) => {
        const slug = extractSlug(url);
        stats.greenhouse++;
        return fetchFromGreenhouseApi(slug, region || 'north_america', targetRoles);
      }),
    );
    allJobs.push(...batchResults.flat());
    console.log(`[discoverer] Greenhouse API: batch ${Math.ceil((i + BATCH_SIZE) / BATCH_SIZE)} complete`);
  }

  // Batch-process Lever
  for (let i = 0; i < leverPortals.length; i += BATCH_SIZE) {
    const batch = leverPortals.slice(i, i + BATCH_SIZE);
    const batchResults = await Promise.all(
      batch.map(({ region, url }) => {
        const slug = extractSlug(url);
        stats.lever++;
        return fetchFromLeverApi(slug, region || 'north_america', targetRoles);
      }),
    );
    allJobs.push(...batchResults.flat());
    console.log(`[discoverer] Lever API: batch ${Math.ceil((i + BATCH_SIZE) / BATCH_SIZE)} complete`);
  }

  // Batch-process Ashby
  for (let i = 0; i < ashbyPortals.length; i += BATCH_SIZE) {
    const batch = ashbyPortals.slice(i, i + BATCH_SIZE);
    const batchResults = await Promise.all(
      batch.map(({ region, url }) => {
        const slug = extractSlug(url);
        stats.ashby++;
        return fetchFromAshbyApi(slug, region || 'north_america', targetRoles);
      }),
    );
    allJobs.push(...batchResults.flat());
    console.log(`[discoverer] Ashby API: batch ${Math.ceil((i + BATCH_SIZE) / BATCH_SIZE)} complete`);
  }

  // Workable still sequential (small number, Playwright)
  for (const { url, region } of workablePortals) {
    stats.workable++;
    const jobs = await scrapeWorkableBoard(page, url, targetRoles, region || 'north_america');
    allJobs.push(...jobs);
  }

  console.log(
    `[discoverer] Portals: ${stats.greenhouse} Greenhouse API | ${stats.lever} Lever API | ` +
    `${stats.ashby} Ashby API | ${stats.workable} Workable`,
  );

  // ── Remote portal sources ──
  const remoteOkJobs = await fetchFromRemoteOK(targetRoles);
  allJobs.push(...remoteOkJobs);

  const wwrJobs = await scrapeWeWorkRemotely(page, targetRoles);
  allJobs.push(...wwrJobs);

  // ── Track G: Work at a Startup (founder-posted jobs) ──
  const waasJobs = await scrapeWorkAtAStartup(page, targetRoles);
  allJobs.push(...waasJobs);

  // ── Enrich individual job pages ──
  if (!dryRun) {
    for (let i = 0; i < allJobs.length; i++) {
      allJobs[i] = await enrichJobDetails(page, allJobs[i]);
      console.log(
        `[discoverer] [${i + 1}/${allJobs.length}] [${allJobs[i].region}] ${allJobs[i].title} @ ${allJobs[i].company} — Resume: ${allJobs[i].resumeType}`,
      );
    }
  }

  await browser.close();

  const unique = allJobs.filter(
    (j, idx, arr) =>
      arr.findIndex(x => x.applyUrl === j.applyUrl) === idx &&
      !isAlreadyApplied(j.applyUrl),
  );

  const byRegion = unique.reduce(
    (acc, j) => { acc[j.region] = (acc[j.region] || 0) + 1; return acc; },
    {} as Record<string, number>,
  );

  console.log(
    `[discoverer] Found ${unique.length} new jobs — ` +
    `NA: ${byRegion.north_america || 0} | EMEA: ${byRegion.emea || 0} | APJ: ${byRegion.apj || 0}`,
  );

  return unique;
}
