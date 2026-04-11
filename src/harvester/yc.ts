/**
 * YC Portal Harvester
 * Fetches all active YC companies from YC-OSS API, probes their ATS URLs,
 * and generates a verified portal list for dynamic job discovery.
 *
 * Run: npm run harvest
 */

import * as fs from 'fs';
import * as path from 'path';

interface YCCompany {
  name: string;
  slug: string;
  website: string;
  batch: string;
  status: string;
}

interface VerifiedPortal {
  company: string;
  ats: 'greenhouse' | 'lever' | 'ashby';
  slug: string;
  region: 'north_america' | 'emea' | 'apj';
  website?: string;
  batch?: string;
}

const ATS_PROBES = [
  { ats: 'greenhouse' as const, probe: (slug: string) => `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs` },
  { ats: 'lever' as const, probe: (slug: string) => `https://api.lever.co/v0/postings/${slug}` },
  { ats: 'ashby' as const, probe: (slug: string) => `https://api.ashbyhq.com/posting-public/job-board/${slug}` },
];

const PROBE_TIMEOUT = 5_000; // 5 seconds — HEAD request is cheap
const BATCH_SIZE = 50; // Concurrent companies per batch

/**
 * Fetch all YC companies from the official YC-OSS API
 */
async function fetchYCCompanies(): Promise<YCCompany[]> {
  console.log('[harvester] Fetching YC companies from YC-OSS API...');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    const res = await fetch('https://yc-oss.github.io/api/companies/all.json', {
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const allCompanies = await res.json() as YCCompany[];
    clearTimeout(timer);

    const activeCompanies = allCompanies.filter(c => c.status === 'Active');
    console.log(`[harvester] Found ${activeCompanies.length} active YC companies`);
    return activeCompanies;
  } catch (err) {
    clearTimeout(timer);
    console.error('[harvester] Failed to fetch YC companies:', err);
    return [];
  }
}

/**
 * Normalize company slug — prefer API slug, fallback to name normalization
 */
function normalizeSlug(company: YCCompany): string {
  if (company.slug) return company.slug;
  return company.name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Probe a single company for ATS presence
 * Returns array of successful ATS matches
 */
async function probeCompany(company: YCCompany): Promise<VerifiedPortal[]> {
  const slug = normalizeSlug(company);
  const results: VerifiedPortal[] = [];

  // Guess region from batch/website (simple heuristic)
  let region: 'north_america' | 'emea' | 'apj' = 'north_america';
  if (company.website?.includes('.in') || company.name.toLowerCase().includes('india')) {
    region = 'apj';
  } else if (company.website?.match(/\.(de|fr|uk|eu|ch|nl)/)) {
    region = 'emea';
  }

  // Probe all three ATS platforms in parallel
  const probes = ATS_PROBES.map(async ({ ats, probe }) => {
    const url = probe(slug);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT);

    try {
      // Use HEAD request (no body, just status check)
      const res = await fetch(url, {
        method: 'HEAD',
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.status === 200 || res.status === 405) {
        // 405 Method Not Allowed often means the endpoint exists but HEAD is disabled
        // Some APIs only allow GET for HEAD — this is still a success signal
        return { ats, found: true } as const;
      }
      return { ats, found: false } as const;
    } catch {
      clearTimeout(timer);
      return { ats, found: false } as const;
    }
  });

  const probeResults = await Promise.all(probes);

  for (const { ats, found } of probeResults) {
    if (found) {
      results.push({
        company: company.name,
        ats,
        slug,
        region,
        website: company.website,
        batch: company.batch,
      });
    }
  }

  return results;
}

/**
 * Probe companies in batches of BATCH_SIZE
 * Returns all verified portals
 */
async function probeCompaniesBatch(companies: YCCompany[]): Promise<VerifiedPortal[]> {
  const allResults: VerifiedPortal[] = [];
  const totalBatches = Math.ceil(companies.length / BATCH_SIZE);

  for (let batchNum = 0; batchNum < totalBatches; batchNum++) {
    const start = batchNum * BATCH_SIZE;
    const end = Math.min(start + BATCH_SIZE, companies.length);
    const batch = companies.slice(start, end);

    console.log(`[harvester] Probing batch ${batchNum + 1}/${totalBatches} (${batch.length} companies)...`);

    const batchResults = await Promise.all(batch.map(c => probeCompany(c)));
    allResults.push(...batchResults.flat());

    // Log progress
    const stats = {
      greenhouse: batchResults.flat().filter(r => r.ats === 'greenhouse').length,
      lever: batchResults.flat().filter(r => r.ats === 'lever').length,
      ashby: batchResults.flat().filter(r => r.ats === 'ashby').length,
    };
    console.log(`[harvester]   Found: ${stats.greenhouse} Greenhouse | ${stats.lever} Lever | ${stats.ashby} Ashby`);
  }

  return allResults;
}

/**
 * Main harvester job
 */
async function harvest(): Promise<void> {
  console.log('[harvester] Starting YC Portal Harvest...');
  const startTime = Date.now();

  // Step 1: Fetch YC companies
  const companies = await fetchYCCompanies();
  if (companies.length === 0) {
    console.error('[harvester] No companies fetched. Exiting.');
    process.exit(1);
  }

  // Step 2: Probe companies in parallel batches
  const verifiedPortals = await probeCompaniesBatch(companies);

  // Step 3: Write output
  const outputPath = path.resolve(process.cwd(), 'data', 'verified-portals.json');
  const outputDir = path.dirname(outputPath);

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  fs.writeFileSync(outputPath, JSON.stringify(verifiedPortals, null, 2));

  // Step 4: Summary
  const elapsedSeconds = ((Date.now() - startTime) / 1000).toFixed(1);
  const stats = {
    greenhouse: verifiedPortals.filter(p => p.ats === 'greenhouse').length,
    lever: verifiedPortals.filter(p => p.ats === 'lever').length,
    ashby: verifiedPortals.filter(p => p.ats === 'ashby').length,
  };

  console.log('');
  console.log('[harvester] ✓ Harvest complete!');
  console.log(`[harvester] Probed ${companies.length} companies in ${elapsedSeconds}s`);
  console.log(`[harvester] Verified: ${stats.greenhouse} Greenhouse | ${stats.lever} Lever | ${stats.ashby} Ashby`);
  console.log(`[harvester] Total: ${verifiedPortals.length} verified ATS boards`);
  console.log(`[harvester] Output: ${outputPath}`);
}

harvest().catch(err => {
  console.error('[harvester] Fatal error:', err);
  process.exit(1);
});
