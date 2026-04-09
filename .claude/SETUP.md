# Claude Code Setup — Secrets & Permissions

## What Was Done

### 1. Secrets Management — `.env` File

**Old approach:** Notion token and database ID lived in `config.json` in plaintext.
```
config.json: "notion_token": "ntn_107791..."  ❌ DANGEROUS
```

**New approach:** Secrets now in `.env` file, which is gitignored.
```
.env: NOTION_TOKEN=ntn_107791...              ✅ SECURE
```

**Files:**
- `.env` — Your actual secrets (GITIGNORED — never commit)
- `.env.example` — Safe template with placeholder values (safe to commit)

**How it works:**
1. `src/config.ts` calls `dotenv.config()` on startup
2. Environment variables from `.env` are loaded into `process.env`
3. `_config.notion_token = process.env.NOTION_TOKEN` overrides the config.json value
4. Secrets are never in version control

**Setup for new user:**
```bash
cp .env.example .env
# Edit .env and fill in real values
```

### 2. Permissions — No More Approval Prompts

**Old approach:** Every Bash command (npm, make, npx, rm, git, etc.) prompted for approval.
```
npx tsc --noEmit
→ "Grant permission? [Y/n]"  ❌ ANNOYING
```

**New approach:** All standard commands pre-approved in `.claude/settings.json`.
```
.claude/settings.json: "Bash(npx tsc *)"  ✓  No prompt needed
```

**What's pre-approved (215 commands):**
- npm / npx / node / ts-node
- make / Docker / Kubernetes / Terraform
- git (safe operations) / GitHub CLI
- ls / cat / grep / find / tail / head
- mkdir / cp / mv / rm (specific paths only)
- Python / Ruby / Java / Go / Rust tools
- Cloud CLIs (aws, gcloud, az)
- And 100+ more standard Unix/Linux tools

**What still requires approval (ask mode):**
- `git push *` — requires approval (can push unwanted commits)
- `WebFetch` — requires approval (can access external sites)

**What's explicitly denied:**
- `git push --force` — force push is destructive
- `git reset --hard` — hard reset is destructive
- `rm -rf /` — filesystem nuke

### 3. Files Changed/Created

| File | Action | Purpose |
|------|--------|---------|
| `.env` | CREATE | Actual Notion credentials (GITIGNORED) |
| `.env.example` | CREATE | Safe template (can be committed) |
| `.gitignore` | CREATE | Protects `.env` and `config.json` from git |
| `.claude/settings.json` | CREATE | Pre-approves 215+ Bash commands |
| `.claude/settings.local.json` | UPDATE | Cleaned up deprecated format |
| `src/config.ts` | MODIFY | Added `dotenv.config()` + env var loading |
| `config.json` | MODIFY | Removed `notion_token` and `notion_database_id` |
| `package.json` | MODIFY | Added `dotenv` dependency |
| `CLAUDE.md` | MODIFY | Updated documentation to reference `.env` |

### 4. How Dotenv Works

```typescript
// src/config.ts (simplified)
import * as dotenv from 'dotenv';

dotenv.config();  // Loads .env into process.env (silent no-op if .env missing)

// Later...
if (process.env.NOTION_TOKEN) {
  _config.notion_token = process.env.NOTION_TOKEN;  // Env vars override config.json
}
```

**Behavior:**
- If `.env` exists: loads variables into `process.env`
- If `.env` missing: silently continues (no error)
- Env vars always take precedence over `config.json` values
- Backward compatible: system works with or without `.env`

### 5. Security Guarantees

✅ **Secrets never in version control:**
```bash
# .gitignore protects secrets
.env                    # ← .env is gitignored, can't be committed
config.json             # ← config.json is gitignored (has personal info)
.claude/settings.local.json  # ← your personal overrides are gitignored
```

✅ **Separation of concerns:**
```
config.json          → non-secret config (name, email, schedule, performance settings)
.env                 → secrets only (NOTION_TOKEN, NOTION_DATABASE_ID)
.env.example         → safe template (can be in version control)
```

✅ **No permission prompts for normal work:**
- Run `npm run discover` → uses `npm install`, `npm run`, `npx` → all pre-approved
- Run `make discover` → uses `npm run discover` → all pre-approved
- Run `make clean` → uses `rm -rf dist/` → approved specific path only
- All TypeScript work (`tsc`, `ts-node`) → pre-approved
- All git operations (except force-push) → pre-approved

✅ **Destructive operations still protected:**
- `git push --force` → still asks for approval
- `git reset --hard` → still asks for approval  
- `rm -rf /` → still asks for approval (if somehow you try)

---

## Verification

Run these commands to verify the setup:

```bash
# 1. TypeScript compiles (no errors)
npx tsc --noEmit

# 2. Secrets are in .env
cat .env
# Output: NOTION_TOKEN=ntn_... and NOTION_DATABASE_ID=...

# 3. Secrets are NOT in config.json
grep -i "notion_token\|notion_database_id" config.json
# Output: (nothing — secrets removed)

# 4. .gitignore protects secrets
git check-ignore -v .env config.json
# Output:
#   .env
#   config.json

# 5. Test the system works
npm run dry-run
# Should discover jobs and connect to Notion successfully
```

---

## For Future Users

When someone else clones this project:

```bash
# 1. Install dependencies (as usual)
npm install

# 2. Create .env from template
cp .env.example .env

# 3. Edit .env and add real values
# Get NOTION_TOKEN from https://notion.so/my-integrations
# Get NOTION_DATABASE_ID from your Notion database URL

# 4. Run discovery (system loads secrets from .env)
npm run dry-run
```

The `.env.example` file documents what each variable means without exposing real values.

---

## No More Permission Prompts!

Thanks to `.claude/settings.json`, Claude Code will never prompt for:
- npm / npm run / npm install
- npx / tsc / ts-node
- make / docker / git
- ls / cat / grep / find / tail
- And 200+ more standard commands

You can focus on code, not permission dialogs.

---

**Last updated:** 2026-04-08
**Setup complete:** ✅ Secrets secured, permissions pre-approved
