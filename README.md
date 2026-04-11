# Job Application Automation — Complete Setup Guide

Autonomous job discovery system that runs daily at 3 AM EST. Discovers 500+ jobs from 300+ verified YC company ATS portals + WAAS (founder-posted jobs) + RemoteOK + We Work Remotely. Uses Claude to evaluate domain fit (async, 5 parallel, ~13 min), scores matches against your resume, and pushes 35–45 curated jobs to Notion.

**Status:** Phase 9 complete (2026-04-10). YC harvester + WAAS Track G + async parallel Claude evaluation.

## What This Does

```
Weekly (make harvest):
  Probe 3,930 YC companies → verify Greenhouse/Lever/Ashby presence → data/verified-portals.json

Every day at 3 AM EST:

1. Warm-up → Claude CLI session check (aborts if not available)
2. Discover → Query 300+ verified YC portals + WAAS (founder-posted jobs) + RemoteOK + We Work Remotely
3. Evaluate → Claude: "Is this domain + seniority fit?" (async, 5 parallel, ~13 min)
4. Curate → Score (keyword overlap) + push 35–45 jobs to Notion (with Founder name for WAAS jobs)
5. You wake up → Review curated list in Notion, apply manually
```

## Quick Start (10 Minutes)

### 1. Create `.env` with Notion credentials

```bash
cp .env.example .env
# Edit with:
NOTION_TOKEN=ntn_...        # from https://notion.so/my-integrations
NOTION_DATABASE_ID=0af2... # from Job Discovery Hub database URL
```

### 2. Fill `config.json` with personal info

```bash
# Your name, email, phone, LinkedIn, GitHub, location
# (Not secrets — no Notion token here)
```

### 3. Add Your Resumes

```
resume/ai/resume-ai.pdf              ← For AI/ML/Research roles
resume/fullstack/resume-fullstack.pdf ← For Backend/Frontend/Solutions
resume/india/resume-india.pdf        ← For APJ region jobs
```

### 4. Probe YC Companies (First Time + Weekly)

```bash
make harvest       # Probes 3,930 YC companies, builds data/verified-portals.json (~10-15 min)
```

### 5. Install & Test

```bash
make install       # Install dependencies + Playwright browser
make dry-run       # Discover jobs, print them (no Notion)
make discover      # Push curated jobs to Notion
make daemon-start  # Enable daily 3 AM cron
```

### 6. Done

Check Notion each morning. System runs autonomously every day at 3 AM EST. Run `make harvest` weekly to refresh the YC portal list.

---

## Commands

| Command | What It Does |
|---------|-------------|
| `make install` | Install npm deps + Playwright chromium |
| `make harvest` | Probe 3,930 YC companies, rebuild verified ATS portal list (run weekly) |
| `make dry-run` | Discover jobs, print them — NO Notion, NO apply |
| `make discover` | Discover + evaluate + score + push to Notion |
| `make reset-data` | Clear local cache (use before fresh discovery cycles) |
| `make apply` | Auto-apply to jobs (up to max_applications_per_run) |
| `make daemon-start` | Start cron daemon (3 AM EST daily, survives reboots) |
| `make daemon-stop` | Stop the daemon |
| `make daemon-restart` | Restart (after config changes) |
| `make daemon-logs` | Watch live logs |
| `make help` | Show all commands |

See `Makefile` for all targets.

---

## Configuration

### Secrets (in `.env`)

```bash
NOTION_TOKEN=ntn_...        # from https://notion.so/my-integrations
NOTION_DATABASE_ID=0af2...  # from your Job Discovery Hub database
```
**Never commit `.env`** — .gitignore protects it.

### Personal info (in `config.json`)

```json
{
  "personal": {
    "name": "Your Name",
    "email": "your@email.com",
    "phone": "+1-...",
    "linkedin": "https://linkedin.com/in/...",
    "github": "https://github.com/...",
    "location": "City, State"
  },
  "schedule": {
    "cron": "0 8 * * *"    // 8 AM UTC = 3 AM EST
  },
  "playwright": {
    "slow_mo_ms": 150      // Minimum 150 (prevents bot detection)
  }
}
```
**Never commit `config.json`** — has personal info, also .gitignored.

---

## How It Works: Three Phases

### Phase 1: Discover
Query 300+ verified portals from `data/verified-portals.json` (built by `make harvest`) + WAAS (founder-posted jobs) + RemoteOK + We Work Remotely. Extract: job title, company, location, salary, tech stack, description. WAAS jobs include founder/recruiter name for direct outreach.
**Output:** 500+ raw job listings from portals.

### Phase 2: Evaluate (Async Claude Semantic Reasoning)
Claude reads your resume and each job (5 jobs evaluated in parallel, ~13 min total). Evaluates:
1. **Domain fit?** (backend, AI/ML, devops, platform = YES / hardware, manufacturing, management, internship = NO)
2. **Seniority right?** (4 years ≈ mid/senior. NOT Director/VP/Principal+)
3. **Would hiring manager want this candidate?**

**Scores 1–10 domain fit.** Keeps only ≥ 6.

**Hard rejects** (auto-skip, no Claude tokens):
- Hardware/embedded/firmware/chip/mechanical/aerospace/manufacturing
- 7+ years required or Director/VP/Principal/Head of titles
- Pure non-technical sales (SDR, Account Exec with no engineering)
- Internship positions

**Tech stack gaps are OK** — shown in "Missing Skills" Notion column instead of rejection.

**Output:** 35–40 approved jobs (high signal, low noise).

### Phase 3: Curate
ATS score: algorithmic keyword overlap (1–10).
Grades: S=9–10, A=7–8, B=5–6, C/D=1–4.
Push to Notion database + save local cache. WAAS jobs include Founder column for direct outreach.
**Output:** Notion database (ready to apply manually).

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

**Refresh portal list:** Run `make harvest` weekly to re-probe 3,930 YC companies. New YC companies are automatically detected.

**Add non-YC portals:** Edit `job-portals.md`, add URL under region header. No code changes. (Fallback for companies not in YC.)

**Add target roles:** Edit `job-roles.md` under `## Roles`, one per line (exact phrase).

**Tune Claude:** Edit `src/claude-evaluator.ts` buildPrompt() to adjust hard-reject rules.

**APJ jobs missing?** Ensure `job-portals.md` has direct ATS URLs for APAC companies (Razorpay, Meesho, Grab, etc.). Aggregators (Indeed, LinkedIn, Naukri) are filtered — not supported.

---

## Troubleshooting

**Claude CLI not available at 3 AM:**
- Symptom: Cron runs but "Claude CLI is not available" error
- Fix: Run `claude` in terminal to activate session
- Fix: Check `echo $ANTHROPIC_API_KEY` is set
- Fix: Restart daemon: `npm run daemon:restart`

**No jobs discovered:**
- Check `job-portals.md` has URLs under region headers
- Verify URLs are direct ATS boards (Ashby, Greenhouse, Lever, Workable), not aggregators

**Notion push fails:**
- Verify `.env` has valid `NOTION_TOKEN` and `NOTION_DATABASE_ID`
- Check database is shared with Claude Code integration

**Bot detection blocks:**
- Increase `slow_mo_ms` to 200+ in config.json
- Increase `delay_between_applications_ms` to 5000

**Old Notion entries blocking dedup:**
- Run: `make reset-data` to clear local cache
- Manually delete old entries in Notion (select all → delete)
- Next `make discover` will push only new, approved jobs

---

## Architecture

```
Harvest (weekly):
  YC-OSS API (3,930 companies) → HEAD probe (Greenhouse/Lever/Ashby) → verified-portals.json (543 verified)

Warm-up: Claude CLI session check (aborts if unavailable)
  ↓
Phase 1 — Discover:
  300+ verified YC portals + WAAS + RemoteOK + WWR → Query APIs → Enrich (location, tech, salary, founder)
  ↓
Phase 2 — Evaluate (Async, 5 parallel):
  Claude: domain + seniority fit (score 1–10, keep ≥6)
  Tech gaps don't disqualify (shown in Notion instead)
  ~13 minutes total (vs 66 min sequential)
  ↓
Phase 3 — Curate:
  ATS score (keyword overlap) → Grades S/A/B/C/D → Notion + cache
  Founder column for WAAS jobs
  ↓
Result: Notion database (user applies manually)
```

---

## Supported ATS Platforms

| ATS | Support | Auto-form |
|-----|---------|-----------|
| Greenhouse | ✅ Full discovery (312+ YC companies) | Yes |
| Lever | ✅ Full discovery (189+ YC companies) | Yes |
| Ashby | ✅ Discovery probed (42+ YC companies) / ⚠️ Application auth required | Yes |
| Workable | ✅ Full | Yes |
| Workday | ⚠️ Best effort | Partial |
| Generic | ⚠️ Heuristic | No |

---

## Cost

**Daily pipeline:** ~$0.03 (Claude evaluation)
**Monthly:** ~$0.90
**Yearly:** ~$11

---

## For Claude Development

See `CLAUDE.md` for:
- Key files and data flow
- Critical rules (secrets, resume routing, etc.)
- Known issues and Phase 4 fixes
- Quick customization recipes

See `claude-progress.txt` for:
- Complete run history (Phases 1–4)
- All fixes applied and why
- Resolved issues
