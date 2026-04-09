# Job Application Automation — Complete Setup Guide

Autonomous job discovery and application system that discovers software engineering roles from 357+ ATS boards daily at 3 AM EST, uses Claude semantic reasoning to filter irrelevant domains, scores matches against your resume, and pushes a curated list to Notion for manual review.

## What This Does

```
Every day at 3 AM EST:
1. Discover — Scrape ATS boards for new jobs matching your target roles
2. Evaluate — Claude reasons: "Is this the right domain for this candidate?"
3. Curate — Score approved jobs (keyword overlap) + push to Notion
4. Done — You wake up to 30–40 curated jobs in Notion, ready to review
```

## Quick Start (5 Minutes)

### 1. Fill `config.json`

```bash
cp config.example.json config.json
# Edit with your:
# - name, email, phone, LinkedIn, GitHub
# - Notion token: https://notion.so/my-integrations
# - Notion database ID: from your Job Discovery Hub database
```

### 2. Add Your Resumes

```
resume/ai/resume-ai.pdf              ← For AI/ML/Research roles
resume/fullstack/resume-fullstack.pdf ← For Backend/Frontend/Solutions/Sales
resume/india/resume-india.pdf        ← For APJ region jobs
```

### 3. Install & Test

```bash
make install       # Install dependencies + Playwright browser
make dry-run       # Discover jobs and print them (no submissions)
make discover      # Push approved jobs to Notion
make daemon-start  # Enable daily 3 AM cron
```

### 4. Done

Check Notion each morning for new curated job listings.

---

## Commands

| Command | What It Does |
|---------|-------------|
| `make install` | Install npm deps + Playwright chromium browser |
| `make dry-run` | Discover jobs, print them — NO Notion push, NO applications |
| `make discover` | Discover + evaluate + score + push to Notion |
| `make apply` | Auto-apply to all new jobs (up to max_applications_per_run) |
| `make daemon-start` | Start nightly cron daemon (3 AM EST, survives reboots) |
| `make daemon-stop` | Stop the daemon |
| `make daemon-logs` | Watch live logs |
| `make help` | Show all commands |

See `Makefile` for all targets and options.

---

## Configuration

Fill `config.json` with your personal info and Notion credentials.

**Critical settings:**
- `slow_mo_ms`: Minimum 150 (prevents bot detection). Never set to 0.
- `notion_token`: Get from https://notion.so/my-integrations
- `notion_database_id`: From your Job Discovery Hub database URL
- **Never commit config.json** — it contains secrets

---

## How It Works: Three Phases

### Phase 1: Discover
Scrape 357+ ATS boards daily. Extract job title, company, link, location, salary, tech stack.
Output: 100+ raw job listings.

### Phase 2: Evaluate (Claude Semantic Reasoning)
Claude reads your resume and each job posting. Reasons about domain fit, seniority level, tech stack overlap.
Scores 1–10 semantic fit. Keeps only score ≥ 6 (real domain fit).
Output: 35–40 approved jobs (high signal).

**Hard rejects (Claude auto-skips):**
- Hardware/embedded/firmware/aerospace/manufacturing
- 7+ years required or Director/VP/Principal titles
- Core tech stack entirely foreign to your background
- Pure non-technical sales (no engineering component)

### Phase 3: Curate
ATS score: algorithmic keyword overlap (1–10).
Grade: S=9–10, A=7–8, B=5–6, C/D=1–4.
Push to Notion database + save local cache.
Output: Curated Notion database, ready to apply.

---

## Resume Routing (Automatic)

The system picks the right resume based on region first, then role:

| Priority | Condition | Resume |
|----------|-----------|--------|
| 1st | Job in APJ/India region | `resume/india/` |
| 2nd | Title/desc has AI keywords | `resume/ai/` |
| Default | All other software roles | `resume/fullstack/` |

---

## Customization

**Add job portals:** Edit `job-portals.md`, add URL under region header. No code changes needed.

**Add target roles:** Edit `job-roles.md` under `## Roles`, add one role per line.

**Tune Claude evaluation:** Edit `src/claude-evaluator.ts` buildPrompt() to adjust hard-reject rules or scoring.

**APJ jobs missing?** Ensure `job-portals.md` has direct ATS board URLs for APAC companies (Razorpay, Meesho, Grab, etc.). Aggregators like Naukri/JobStreet fail the `isDirectAtsBoard()` check.

---

## Troubleshooting

**No jobs discovered:** Check `job-portals.md` has URLs under region headers. URLs without a region default to North America.

**Notion push fails:** Verify `config.json` has valid `notion_token` and `notion_database_id`. Check database is shared with bot integration.

**Bot detection blocks:** Increase `slow_mo_ms` to 200+ and `delay_between_applications_ms` to 5000 in config.json.

---

## Architecture

```
Discover: Portal URLs → Scrape ATS boards → Enrich (location, tech, salary)
          ↓
Evaluate: Claude AI → Semantic fit check → Score 1–10, keep ≥ 6
          ↓
Curate:   ATS score → Grade A–D → Push to Notion + local cache
          ↓
Result:   Notion database (ready to apply manually)
```

---

## Supported ATS Platforms

| ATS | Support | Notes |
|-----|---------|-------|
| Ashby | ✅ Full | Auto-form filling |
| Greenhouse | ✅ Full | Auto-form filling |
| Lever | ✅ Full | Auto-form filling |
| Workable | ✅ Full | Auto-form filling |
| Workday | ⚠️ Best effort | Complex forms, may need review |
| Generic | ⚠️ Heuristic | Fallback for unknown ATS |

---

## Cost

**Daily pipeline:** ~$0.03 (Claude evaluation tokens)  
**Monthly:** ~$0.90 (less than coffee ☕)

---

For detailed setup, architecture deep-dive, and troubleshooting, see README.md.
See CLAUDE.md for quick reference on key files and critical rules.
