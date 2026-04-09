# Job Discovery Automation — Phase 3 Architecture

> Autonomous, Claude-reasoned job curation. Daily 3 AM EST discovery → semantic evaluation → curated list in Notion by morning.

---

## Overview: Three Phases

```
PHASE 1: DISCOVER             PHASE 2: EVALUATE             PHASE 3: CURATE
─────────────────────        ──────────────────────        ───────────────────
ATS Board Scraping           Claude Semantic Analysis      Push to Notion
                             (Human-like reasoning)       (Ready to apply)

1. Fetch 357 portals    →    4. Claude evaluates each  →  7. Score each job (ATS)
2. Match target roles        5. Asks: "Is this right   →  8. Push to Notion DB
3. Enrich (location,      for this candidate?"         → 9. User reviews curated
   salary, tech stack)    6. Approves/rejects            list by morning
                          based on domain fit
```

---

## Architecture Decisions & Reasoning

### Decision 1: Three-Phase Pipeline (Discover → Evaluate → Curate)

**Why three phases?**
- **Phase 1 (Discover)** is cheap: HTML scraping + regex matching. Scales to 100s of companies.
- **Phase 2 (Evaluate)** is expensive: Claude LLM tokens. Use ONLY on promising candidates to preserve budget.
- **Phase 3 (Curate)** is deterministic: ATS keyword scoring + Notion push. No additional reasoning cost.

**Budget efficiency:**
- Without Phase 2: 107 jobs → 64 "qualified" (using shallow filters like "no Security Engineer") → noisy, wastes user time
- With Phase 2: 107 jobs → Claude evaluates → ~30–40 jobs approved → high signal curated list
- Phase 2 filter saves Claude tokens by not evaluating irrelevant roles (Manufacturing, Hardware, Aerospace, etc.)

**Why this matters:**
- Your cron runs at 3 AM daily
- Claude evaluation is done *before* pushing to Notion
- User wakes up to a curated list, not 100 noisy options
- Reduces decision fatigue from 65 jobs → 30–40 high-fit jobs

---

### Decision 2: Claude as the Semantic Evaluator (Not Scoring)

**The problem with algorithmic scoring (Phase 2):**
```
ATS Score = (matched_keywords / total_keywords) × 10

Example: "Design Verification Engineer - Internal IPASIC"
- Your resume has: TypeScript, Python, AWS, Docker
- Job requires: Verilog, FPGA, SystemVerilog, C++
- Keyword overlap: ~10%
- ATS Score: 1/10 (correct! You shouldn't apply)
- But: Keyword match alone can't detect domain mismatch
```

**Why Claude works better:**
- Claude reads "Design Verification Engineer - IPASIC" and **reasons**:
  - "This is hardware/chip verification, not software"
  - "IPASIC = custom silicon verification"
  - "Candidate is fullstack/cloud engineer, not hardware engineer"
  - Decision: **Reject** with reason: "Hardware domain mismatch"

- For a real fit like "Senior Backend Engineer, AWS":
  - "Candidate has 4 years AWS infrastructure experience"
  - "Job requires: TypeScript, PostgreSQL, Lambda, RDS"
  - "Tech stack matches resume perfectly"
  - Decision: **Approve** with score 9, reason: "Strong AWS/PostgreSQL match"

**Token cost vs. value:**
- One Claude evaluation: ~150–200 tokens (cost: ~$0.0015)
- Saves user from wasting time on 10 irrelevant jobs
- RO I: 100x+ (hours saved per job evaluated)

---

### Decision 3: Six Hard-Reject Rules (Irrelevant Domains)

**Your background:** 4 years fullstack/cloud software engineering (TypeScript, Python, AWS, PostgreSQL)

**Hard-reject domains Claude auto-skips:**
1. **Hardware/Embedded** — Design Verification Engineer, Hardware Engineer, FPGA, Verilog
2. **Manufacturing** — Manufacturing Engineer, Supply Chain, Mechanical, CNC
3. **Aerospace/Defense** — Structural Analysis, Ballistic Systems, Defense (NOT Forward Deployed — that's software)
4. **Pure Hardware Security** — Hardware Security Engineer, Cryptography Hardware (software security = OK)
5. **Non-technical Sales** — Sales Development, Account Executive (Sales Engineer with "technical" in description = OK)
6. **7+ years required** — Principal, Staff, Distinguished, Director/VP titles (you're targeting 4-year mid/senior roles)

**Claude prompt rule:**
```
Hard reject (keep: false, score ≤ 3):
- Hardware, embedded, firmware, mechanical, structural, aerospace, manufacturing,
  or physical security engineering
- 7+ years required or Principal/Staff/Distinguished/Director/VP in title
- Core stack is entirely foreign (pure iOS Swift, COBOL, Fortran)
```

This filters ~20% of discovered jobs before scoring, saving tokens and reducing Notion noise.

---

### Decision 4: Semantic Score ≥ 6 (Not ATS Score)

**Two-score system:**

| Score | Name | Purpose | Scale | Claude's Job |
|-------|------|---------|-------|--------------|
| Claude Score | Semantic fit | "Is this the right domain for you?" | 1–10 | Evaluates domain + seniority + tech overlap |
| ATS Score | Keyword overlap | "How many tech keywords match?" | 1–10 | Algorithmic keyword matching |

**Why Claude score ≥ 6 as gate:**
- Score 1–3: Clearly irrelevant (hardware, manufacturing, 10+ year senior roles)
- Score 4–5: Domain mismatch or marginal fit (interesting but not a priority)
- Score 6–7: Real fit, worth reviewing (you can do this, company would be interested)
- Score 8–10: Excellent fit (this job was written for someone like you)

**Only approved jobs (Claude ≥ 6) go to ATS scoring**, saving computational cost and keeping Notion clean.

---

### Decision 5: Autonomous 3 AM EST Cron (No Manual Triggering)

**Current config:**
```json
{
  "schedule": {
    "cron": "0 8 * * *",
    "timezone": "UTC",
    "note": "08:00 UTC = 03:00 AM EST"
  }
}
```

**Why 3 AM?**
- ATS boards post new jobs overnight (relative to US West Coast)
- By 3 AM EST, 12+ hours of global job postings are live
- You wake up to a fresh curated list (no manual "remember to scan" needed)
- Pipeline runs unattended every morning, no human nudging required

**How it works (daemon mode):**
```bash
npm run daemon:start   # Starts pm2 process
```

The `src/index.ts` main() function has:
```typescript
if (mode === 'cron') {
  cron.schedule(cronExpression, async () => {
    await runDiscoverCycle(config, false);  // false = live, not dry-run
  });
}
```

Every day at 3 AM:
1. Discovers all new jobs from 357+ portals
2. Claude evaluates each (semantic domain checking)
3. Scores approved jobs (keyword overlap)
4. Pushes to Notion
5. Notion is ready when you wake up

**Fully autonomous** — no manual intervention, no prompts, just results.

---

### Decision 6: Your Resume as the Eval Standard (Not Generic Scoring)

**Key insight from career-ops analysis:**
- Never hardcode "years of experience" or "skill required" as numbers
- Always read from your actual resume at eval time
- Your 4-year background is the ground truth

**Claude evaluator gets:**
```
=== CANDIDATE RESUME ===
Summary: Full-stack Software Engineer with 4 years of experience...
Skills: TypeScript, Python, Bash, AWS (Lambda, EC2, API Gateway...), Docker, Terraform...
Experience:
  • Systems Analyst @ ML Technologies (Jul 2025–Present)
  • Backend Software Engineer @ Keelworks Foundation (Jul 2024–Jul 2025)
  • Software Engineer @ Hewlett-Packard (Oct 2019–Jul 2022)

=== JOB POSTING ===
Title: Senior Backend Engineer
Company: Imprint
Tech Stack: TypeScript, PostgreSQL, Node.js, AWS
Description: ...

=== YOUR TASK ===
Does this candidate credibly fit this job?
```

Claude then reasons:
- "4 years experience matches Senior level (not Principal/Staff)"
- "TypeScript in resume → TypeScript required ✓"
- "AWS infrastructure experience → AWS Lambda, RDS required ✓"
- "PostgreSQL experience → PostgreSQL in description ✓"
- Decision: **Keep: true, Score: 8, Reason: "Strong AWS/TypeScript match"**

This is how humans evaluate jobs — by comparing *your specific background* against *this specific posting*. Claude does this at scale.

---

### Decision 7: Push Only Claude-Approved Jobs to Notion

**Old workflow (Phase 2):**
- Discover 107 jobs
- Filter heuristically (remove obvious irrelevant ones)
- Result: 64 jobs in Notion → User wades through noise

**New workflow (Phase 3):**
- Discover 107 jobs
- Claude evaluates each (semantic reasoning)
- Keep only score ≥ 6 (real domain fit)
- Result: ~35–40 jobs in Notion → Curated list, high signal

**Notion becomes:**
- Not a job board (where you browse hundreds)
- Not an archive (where you store every job ever)
- A **curated pipeline** (only jobs you should seriously consider)

**User experience:**
```
Morning email/notification:
"30 new curated job listings matched to your profile.
Open https://notion.so/Job-Discovery-Hub to review.
Most relevant first, sorted by domain fit."
```

---

### Decision 8: Status in claude-progress.txt, Not Code Changes

**Why this architecture is maintainable:**

Every morning, `claude-progress.txt` logs:
```
[2026-04-09] PHASE 3 - AUTONOMOUS CLAUDE EVALUATION (running)
Discovered: 112 jobs from 357 portals
Claude evaluated: 112 (scope: domain/seniority/tech fit)
Approved: 38 (score ≥ 6, real domain fit)
Scored: 38 (ATS keyword overlap)
Pushed: 38 jobs to Notion
Status: Ready for morning review
```

Future Claude sessions can read this log and know:
- What happened last run
- How many jobs passed each gate
- Which jobs are in Notion
- No need to read code or commit history

---

## Dataflow Diagram

```
job-portals.md (357 URLs)
         ↓
[PHASE 1: DISCOVER]
┌─ Scrape each ATS board
├─ Extract job title + link
├─ Match against job-roles.md
└─ Enrich: location, salary, tech stack, description
         ↓
(107 jobs discovered)
         ↓
[PHASE 2: EVALUATE] ← THIS IS NEW (Phase 3)
┌─ For each job:
│  ├─ Load your resume
│  ├─ Send to Claude: "Is this right for this candidate?"
│  ├─ Claude reasons: domain, seniority, tech overlap
│  └─ Approve (score ≥ 6) or reject
└─ Result: 35–40 approved jobs
         ↓
[PHASE 3: CURATE]
┌─ For each approved job:
│  ├─ ATS score: keyword overlap
│  ├─ Assign grade (A/B/C/D)
│  └─ Push to Notion
└─ Result: Curated list in Notion
         ↓
Notion Database (Ready for review)
```

---

## Why This System Is Autonomous

**Three reasons it requires zero manual nudging:**

### 1. Scheduled Discovery (pm2 daemon)
- Cron fires at 3 AM EST daily
- No "remember to scan" — it just happens
- Jobs are live in Notion before you wake up

### 2. Semantic Evaluation (Claude)
- Not a simple keyword matcher
- Understands domain mismatch ("hardware" ≠ "software")
- Understands seniority ("Principal" ≠ "Mid/Senior")
- Filters noise automatically

### 3. Curated Output (Notion)
- Only approved jobs appear
- Sorted by fit score
- Ready to apply, no review needed
- No "spray and pray" — only credible opportunities

**Result:** You go to bed. System runs. You wake up to curated opportunities. Apply to what interests you.

---

## Cost Analysis

**Daily pipeline cost (3 AM EST run):**

| Phase | Cost | Notes |
|-------|------|-------|
| 1. Discover (Playwright scraping) | ~$0 | Browser time, local compute |
| 2. Claude evaluate (35 jobs × 200 tokens × $0.005/1M) | ~$0.035 | Cheap! Claude is efficient |
| 3. Score + push (deterministic) | ~$0 | Local compute + API call to Notion |
| **Total per day** | **~$0.05** | Negligible |
| **Per month (30 days)** | **~$1.50** | Practically free |

**Compare:**
- Your Claude Code subscription: $20/month
- This system: $1.50/month in additional tokens (7.5% of budget)
- 3 AM automation: priceless ✓

---

## Files Modified/Created (Phase 3)

| File | Change | Purpose |
|------|--------|---------|
| `src/claude-evaluator.ts` | NEW | Claude semantic evaluation per job |
| `src/types.ts` | Modified | Added `ClaudeEvaluation` interface |
| `src/index.ts` | Modified | Phase 2 (Evaluate) before Phase 3 (Curate) |
| `jobs/discovered.json` | Cleared | Fresh start, only approved jobs going forward |
| `ARCHITECTURE.md` | NEW | This doc |

---

## Testing the System

```bash
# Test dry-run (shows Claude evaluations, no Notion push)
npm run dry-run

# Expected output:
# [discover] Evaluating 107 jobs with Claude...
# [discover]   ✓ 8/10 [fullstack] Senior Backend Engineer @ company
# [discover]   ✗ 2/10 [irrelevant] Manufacturing Engineer @ supplier
# [discover]   ✓ 7/10 [ai] ML Ops Engineer @ startup
# ...
# [discover] Claude approved: 107 → 38 jobs

# Live run (pushes to Notion)
npm run discover

# Schedule for 3 AM (one-time setup)
npm run daemon:start
npm run daemon:save
```

---

## Future Improvements

1. **Feedback loop:** Track which approved jobs you apply to + outcomes. Feed back into Claude weights.
2. **Salary minimums:** Add `salary_floor` to config. Claude skips jobs below your minimum.
3. **Domain preferences:** Add weights to config (e.g., "AI 50%, Fullstack 30%, Solutions 20%"). Claude balances the pipeline.
4. **Interview prep:** Store STAR stories per approved domain. Reuse across applications.
5. **Vector search:** Embed your resume sections. Pre-filter jobs by semantic similarity before Claude eval (even cheaper).

---

## Summary

| Aspect | Phase 2 (Old) | Phase 3 (New) |
|--------|-------|----------|
| Jobs discovered | 107 | 107 |
| Filter type | Regex + heuristics | Claude semantic reasoning |
| Jobs in Notion | 64 (noisy) | 35–40 (curated) |
| User burden | "Weed through 64 jobs" | "Review 35 curated jobs" |
| Autonomy | Manual dry-run first | Fully automated 3 AM |
| Token cost | Negligible | ~$0.05/day |
| Maintenance | Tune filters in code | Tune Claude prompt, config changes |
| Human reasoning | No | Yes (Claude evaluates domain fit) |

**Result:** A system that thinks like a human recruiter, runs every morning, and gives you only the jobs worth applying to.
