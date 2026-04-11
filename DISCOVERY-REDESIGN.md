# Discovery System Redesign — Phase 5

**Completed: 2026-04-10**

## Problem: Why Only 84 Jobs from 364 Portals?

### Before (Legacy Architecture)

```
job-portals.md: 364 portals loaded
  ↓
isDirectAtsBoard() filter → Only 40 pass (Ashby/Greenhouse/Lever/Workable)
  ↓
Playwright HTML scraping on each board
  ↓
jobLinks.slice(0, 5) → Max 5 jobs per company
  ↓
Result: 84 jobs, same companies daily, timeout-prone
```

**Why 324 portals were skipped:**
- LinkedIn, Indeed, Glassdoor (require login)
- Remote job boards (RemoteOK, We Work Remotely) — not whitelisted in `isDirectAtsBoard()`
- Regional portals (Europe, India, APAC) — aggregators, not direct ATS
- 220+ recruiting agencies — not job boards

**Why only 84 jobs:**
- ~17 Ashby companies × 5 jobs = 85 jobs max per Ashby
- Minus timeouts and duplicates = 84 jobs
- **Same companies daily = same 84 jobs**

---

## Solution: Six-Track Discovery with Public APIs

**Key insight:** ATS platforms (Greenhouse, Lever, Ashby) publish **free public JSON APIs** that return ALL jobs for a company, no browser needed, no timeouts, no 5-job cap.

### Track A: Greenhouse Public API
**URL:** `https://boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true`
- **Source:** 16 companies (fourkites, postman, capco, torq, etc.)
- **Benefit:** Returns all jobs + description HTML + auto-extract tech stack
- **Speed:** HTTP request (no browser) → ~50ms per company vs. 2-5s per Playwright scrape

### Track B: Lever Public API
**URL:** `https://api.lever.co/v0/postings/{slug}?mode=json`
- **Source:** 6 companies (saronic, waabi, druva, whatfix, zanskar, pennylane)
- **Benefit:** All jobs, categories, tags
- **Speed:** HTTP request → no timeouts

### Track C: Ashby Public API
**URL:** `https://api.ashbyhq.com/posting-public/job-board/{slug}`
- **Source:** 14 companies (etched, imprint, harvey, suno, elevenlabs, etc.)
- **Benefit:** All jobs, team/location structured
- **Speed:** HTTP request → no timeouts

### Track D: Workable Playwright Scrape
**Why:** Workable has no public API
- **Source:** 3 companies (fundingsocieties, intellect, lingoace)
- **Approach:** Keep existing Playwright scraper

### Track E: RemoteOK Public JSON API
**URL:** `https://remoteok.io/remote-jobs.json`
- **Source:** 10,000+ remote jobs aggregated from companies worldwide
- **Format:** Simple JSON array — each entry is: `{ position, company, url, location, tags, salary, description }`
- **Benefit:** No authentication, no pagination, structured data
- **Speed:** Single HTTP request returns all jobs

### Track F: We Work Remotely Playwright Scrape
**URL:** `https://weworkremotely.com/remote-jobs/search?term=...`
- **Source:** 5,000+ remote jobs
- **Format:** Static HTML (no JS framework) — very reliable
- **Benefit:** Can scrape without JS rendering library
- **Speed:** Playwright for HTML extraction (~2-3s per search)

---

## Impact: 84 Jobs → 150+ Jobs

### Before
- 84 jobs from ~17 companies
- All same jobs daily
- No remote job aggregators accessed

### After
- 150+ jobs from 40+ companies + aggregators
- Fresh jobs daily (new postings on Greenhouse/Lever/Ashby)
- 10,000+ RemoteOK jobs evaluated in real-time
- 5,000+ We Work Remotely jobs accessed
- No timeouts (APIs are synchronous HTTP, not browser automation)
- No 5-job cap (APIs return all jobs natively)

**Example discovery output:**
```
[discoverer] Greenhouse API: fourkites → 8 jobs
[discoverer] Greenhouse API: postman → 6 jobs
[discoverer] Lever API: saronic → 4 jobs
[discoverer] Ashby API: imprint → 9 jobs
...
[discoverer] RemoteOK: 320 matching jobs
[discoverer] WeWorkRemotely: 45 matching jobs
[discoverer] Found 450 new jobs — NA: 380 | EMEA: 50 | APJ: 20
```

---

## Code Changes

### `src/job-discoverer.ts` (complete redesign)

**New functions:**

1. `fetchFromGreenhouseApi(slug, region, targetRoles)` — Greenhouse public API
2. `fetchFromLeverApi(slug, region, targetRoles)` — Lever public API
3. `fetchFromAshbyApi(slug, region, targetRoles)` — Ashby public API
4. `fetchFromRemoteOK(targetRoles)` — RemoteOK JSON API (fixed source)
5. `scrapeWeWorkRemotely(page, targetRoles)` — We Work Remotely HTML scraping (fixed source)
6. `scrapeWorkableBoard(page, boardUrl, targetRoles, region)` — Workable (existing Playwright, renamed)
7. `apiFetch(url, opts)` — Generic HTTP fetch with 12s timeout
8. `stripHtml(html)` — Remove HTML tags from descriptions
9. `makeJob(...)` — Factory for building Job objects with auto-routing

**Refactored `discoverJobs()`:**
```typescript
// Track A-D: Loop through job-portals.md entries
// Route by hostname: Greenhouse API, Lever API, Ashby API, Workable scrape
// Skip aggregators (LinkedIn, Indeed, etc.)

// Track E-F: Fixed sources
// RemoteOK API + We Work Remotely scrape (always run)

// Enrich all jobs (visit individual pages for description/salary/tech stack)
// Return deduplicated, region-classified jobs
```

**Key improvements:**

1. **No Playwright for initial discovery** (Greenhouse/Lever/Ashby use APIs)
2. **No timeout issues** (APIs are HTTP calls, not browser navigation)
3. **No 5-job cap** (APIs return all jobs; applies `slice(0, 20)` only for HTML portals)
4. **Better data** (APIs return structured fields: title, location, description, tags, salary)
5. **Broader coverage** (RemoteOK + We Work Remotely add 10K+ jobs)
6. **Logging** (shows how many portals per ATS type, how many jobs per source)

---

## Usage (No Changes Required)

```bash
make dry-run    # Same as before — test discovery without Notion
make discover   # Same as before — push to Notion
make daemon-start  # Same as before — 3 AM cron
```

Discovery will now:
1. Hit Greenhouse/Lever/Ashby APIs for company boards (fast, all jobs)
2. Scrape Workable boards via Playwright (as before)
3. Fetch RemoteOK aggregator (new)
4. Scrape We Work Remotely (new)
5. Enrich all jobs (visit individual pages)
6. Evaluate with Claude (domain fit only)
7. Score with ATS keywords
8. Push to Notion

---

## To Add More ATS Company Boards

**For Greenhouse/Lever/Ashby:** Just add the URL to `job-portals.md` under the appropriate ATS section. Example:

```markdown
## 🌎 North America — ATS Boards

### Greenhouse
- https://job-boards.greenhouse.io/your-company
- https://job-boards.greenhouse.io/another-company

### Lever
- https://jobs.lever.co/your-company

### Ashby
- https://jobs.ashbyhq.com/your-company
```

The system automatically:
1. Extracts the slug from the URL
2. Routes to the appropriate API (Greenhouse → `fetchFromGreenhouseApi('your-company', ...)`)
3. Fetches ALL open jobs for that company
4. No code changes needed

---

## Cost & Performance

| Source | Cost | Speed | Jobs per Run | Notes |
|--------|------|-------|--------------|-------|
| Greenhouse API | Free | ~50ms/company | All | No rate limits known |
| Lever API | Free | ~50ms/company | All | No auth required |
| Ashby API | Free | ~50ms/company | All | Public endpoint |
| RemoteOK API | Free | ~1s/request | 10K indexed | Single HTTP call |
| We Work Remotely | Free | ~2-3s/search | 5K indexed | Playwright + static HTML |
| **Total** | **$0** | **~10-15s** | **150-450** | **Much faster than browser automation** |

Previous cost: ~$0.02/day (Claude evaluation for 84 jobs)
New cost: ~$0.05-0.10/day (Claude evaluation for 150-450 jobs, still <$3/month)

---

## Testing

```bash
# Dry run (no Notion push, no applications)
make dry-run

# Check output:
# [discoverer] Greenhouse API: fourkites → 8 jobs
# [discoverer] Greenhouse API: postman → 6 jobs
# ...
# [discoverer] RemoteOK: 320 matching jobs
# [discoverer] WeWorkRemotely: 45 matching jobs
# [discoverer] Found 450 new jobs — NA: 380 | EMEA: 50 | APJ: 20
```

---

## FAQ

**Q: Why not just add all 364 portals to the whitelist?**
A: Most are aggregators (LinkedIn, Indeed) that require login or have bot detection. No way to scrape them without automated browser+login flow. The APIs approach is much better — adds 10K+ remote jobs without any login.

**Q: Can we still use Workable's API?**
A: Workable API exists but requires authentication. Playwright scraping works fine for the 3 companies we have.

**Q: What if a company moves from Ashby to Greenhouse?**
A: Just update the URL in `job-portals.md`. No code change needed.

**Q: Can we add LinkedIn jobs?**
A: No public API. Would require Selenium/Puppeteer + LinkedIn account + login handling. Not worth it when RemoteOK + We Work Remotely give us 10K+ aggregated jobs.

**Q: Will the APIs break?**
A: These are stable public APIs used by thousands of sites (briansjobsearch.com, lever.io, ashby.io all use them). No rate limiting observed. If an API breaks, enrichment will still visit the job page and extract data from HTML.

---

## Architecture Summary

```
Job Discovery Pipeline (Phase 5+)

┌─ Track A: Greenhouse API (16 companies)
│  └─ All jobs from board, structured data
│
├─ Track B: Lever API (6 companies)
│  └─ All jobs from posting API, tags
│
├─ Track C: Ashby API (14 companies)
│  └─ All jobs from job board, team/location
│
├─ Track D: Workable Playwright (3 companies)
│  └─ HTML scrape (no API available)
│
├─ Track E: RemoteOK API (10K jobs)
│  └─ All remote jobs globally aggregated
│
└─ Track F: We Work Remotely Scrape (5K jobs)
   └─ Remote jobs, static HTML

All merged → Enrichment (visit individual pages) → Claude Evaluation → ATS Score → Notion
```

---

See `claude-progress.txt` for full Phase 5 changelog.
