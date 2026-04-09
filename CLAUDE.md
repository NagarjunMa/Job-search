# Job Application Automation

Discovers software engineering jobs from 357+ ATS boards, evaluates them using Claude semantic reasoning, scores against resumes, and pushes curated list to Notion for manual review and application tracking. See README.md for full setup.

## Key Files

- `config.json` — personal info only: name, email, phone, LinkedIn, GitHub (gitignored)
- `.env` — Notion token + database ID (secrets — never commit)
- `.env.example` — template for .env (safe to commit, has no real values)
- `job-portals.md` — ATS board URLs (add new portals here)
- `job-roles.md` — target role titles (one per line under ## Roles)
- `jobs/discovered.json` — local dedup cache (do not delete)
- `resume/{ai,fullstack,india}/` — Resume PDFs (auto-routed by region/role)
- `src/index.ts` — CLI entry point (dry-run, discover, apply, daemon modes)
- `src/claude-evaluator.ts` — Claude semantic evaluation per job
- `src/job-discoverer.ts` — Job scraper + enrichment
- `src/ats-scorer.ts` — Keyword overlap scoring (not Claude)
- `src/notion-exporter.ts` — Push results to Notion

## Commands

| Command | Purpose |
|---------|---------|
| `make install` | Install deps + Playwright browser |
| `make dry-run` | Discover + print jobs (no Notion/submit) |
| `make discover` | Evaluate + score jobs, push to Notion |
| `make apply` | Auto-apply to jobs (live) |
| `make daemon-start` | Start nightly cron (3 AM EST) |
| `make daemon-logs` | Watch live logs |

See Makefile for all targets.

## Critical Rules

- **Never commit `.env`** — has `NOTION_TOKEN` and `NOTION_DATABASE_ID`
- **Never commit `config.json`** — has personal info (email, phone)
- **Credentials location:** Use `.env` file, NOT `config.json`, for secrets
- **Always `make dry-run` first** before `make discover` or `make apply`
- **`slow_mo_ms` ≥ 150** in config.json (prevents bot detection)
- **Resume routing (auto):** APJ region → india/, AI keywords → ai/, else → fullstack/
- **Target roles:** Must match `job-roles.md` entries (exact phrase, not word-split)
- **Claude evaluation:** Rejects hardware/manufacturing/7+ years automatically
- **Sales Engineer only if:** description has AI/technical/integration keywords
- **Experience target:** 2–6 years software engineering (skips Director/Principal)

## Architecture at a Glance

```
Phase 1: Discover
  Portal URLs → Scrape ATS boards → Extract job title, company, link
  ↓
Phase 2: Evaluate
  Claude: "Is this the right domain for this candidate?"
  → Score 1–10 semantic fit + domain classification
  → Keep only score ≥ 6 (real domain fit)
  ↓
Phase 3: Curate
  ATS score: keyword overlap → grade A-D
  → Push approved jobs to Notion
  ↓
User reviews in Notion, applies manually
```

## Resume Routing

1. **Region-first:** Job in APJ/India → always use `resume/india/`
2. **Role-first:** Job title/description has AI keywords → `resume/ai/`
3. **Default:** All other software roles → `resume/fullstack/`

## Data Flow

| Module | Input | Output |
|--------|-------|--------|
| `job-discoverer.ts` | Portal URLs, target roles | Enriched `Job[]` |
| `claude-evaluator.ts` | Job + Resume | `ClaudeEvaluation` (keep/score/domain) |
| `ats-scorer.ts` | Job + Resume | `JobEvaluation` (grade, matched/missing skills) |
| `notion-exporter.ts` | Evaluations | Notion pages |

## Quick Customization

**Add job portals:** Edit `job-portals.md`, add URL under region header. Discoverer reads file daily — no code changes.

**Add target roles:** Edit `job-roles.md` under `## Roles`, add one role per line.

**Tune Claude evaluation:** Edit `src/claude-evaluator.ts` buildPrompt() to adjust hard-reject rules or scoring criteria.

**APJ jobs missing?** Ensure `job-portals.md` has direct ATS board URLs for APAC companies (Razorpay, Meesho, Grab, etc.). Aggregators like Naukri/JobStreet fail `isDirectAtsBoard()` check.
