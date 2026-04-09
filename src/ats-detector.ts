import type { AtsType } from './types';

export function detectAts(url: string): AtsType {
  try {
    const { hostname, pathname } = new URL(url);

    if (hostname === 'jobs.ashbyhq.com') return 'ashby';
    if (hostname === 'job-boards.greenhouse.io') return 'greenhouse';
    if (hostname === 'jobs.lever.co') return 'lever';
    if (hostname.endsWith('.myworkdayjobs.com')) return 'workday';
    if (hostname === 'apply.workable.com') return 'workable';

    // Some companies host Greenhouse under their own domain
    if (pathname.includes('/gh/') || pathname.includes('/greenhouse/')) return 'greenhouse';

    // Custom career portals (Greenhouse-backed but custom UI) — too difficult to automate
    // Better to skip and focus on standard ATS boards
    if (hostname === 'careers.airbnb.com' || hostname === 'careers.google.com' || hostname === 'careers.meta.com') {
      return 'generic'; // Will be skipped in applicators
    }

    // Greenhouse tracking params in query string
    const params = new URL(url).searchParams;
    if (params.has('gh_src') || params.has('gh_jid')) return 'greenhouse';

    return 'generic';
  } catch {
    return 'generic';
  }
}

export function isDirectAtsBoard(url: string): boolean {
  try {
    const { hostname, pathname } = new URL(url);
    // These are company-level ATS boards (list all jobs), not individual job pages
    if (hostname === 'jobs.ashbyhq.com' && pathname.split('/').filter(Boolean).length === 1) return true;
    if (hostname === 'job-boards.greenhouse.io' && !pathname.includes('/jobs/')) return true;
    if (hostname === 'jobs.lever.co' && pathname.split('/').filter(Boolean).length === 1) return true;
    if (hostname === 'apply.workable.com' && pathname.split('/').filter(Boolean).length === 1) return true;
    return false;
  } catch {
    return false;
  }
}
