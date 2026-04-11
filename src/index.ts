import * as cron from 'node-cron';
import { loadConfig } from './config';
import { discoverJobs } from './job-discoverer';
import { getResume, getResumeFilePath } from './resume-parser';
import { trackApplication, isAlreadyApplied } from './tracker';
import { AshbyApplicator } from './applicators/ashby';
import { GreenhouseApplicator } from './applicators/greenhouse';
import { LeverApplicator } from './applicators/lever';
import { WorkdayApplicator } from './applicators/workday';
import { WorkableApplicator } from './applicators/workable';
import { GenericApplicator } from './applicators/generic';
import { scoreJob } from './ats-scorer';
import { loadDiscovered, saveDiscovered } from './job-store';
import { pushToNotion, getExistingApplyUrls } from './notion-exporter';
import { evaluateJobWithClaude, evaluateJobWithClaudeAsync, warmUpClaude } from './claude-evaluator';
import type { Job, Config, ResumeData, ApplicationResult, JobEvaluation, ClaudeEvaluation } from './types';

async function applyToJob(job: Job, config: Config): Promise<ApplicationResult> {
  const resume = await getResume(job.resumeType);
  const resumeFilePath = getResumeFilePath(job.resumeType);

  let applicator;
  switch (job.atsType) {
    case 'ashby':     applicator = new AshbyApplicator(job, resume, config, resumeFilePath); break;
    case 'greenhouse': applicator = new GreenhouseApplicator(job, resume, config, resumeFilePath); break;
    case 'lever':     applicator = new LeverApplicator(job, resume, config, resumeFilePath); break;
    case 'workday':   applicator = new WorkdayApplicator(job, resume, config, resumeFilePath); break;
    case 'workable':  applicator = new WorkableApplicator(job, resume, config, resumeFilePath); break;
    default:          applicator = new GenericApplicator(job, resume, config, resumeFilePath);
  }

  return applicator.apply();
}

async function runApplicationCycle(config: Config, isDryRun: boolean): Promise<void> {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`[main] Starting job application run — ${new Date().toISOString()}`);
  console.log(`[main] Mode: ${isDryRun ? 'DRY RUN (no submissions)' : 'LIVE'}`);
  console.log('='.repeat(60));

  // Discover jobs
  const jobs = await discoverJobs(config, isDryRun);

  if (jobs.length === 0) {
    console.log('[main] No new jobs found this run.');
    return;
  }

  const toApply = jobs.slice(0, config.max_applications_per_run);
  console.log(`[main] Applying to ${toApply.length} jobs (cap: ${config.max_applications_per_run})`);

  if (isDryRun) {
    console.log('\n[DRY RUN] Jobs that would be applied to:');
    toApply.forEach((j, i) => {
      console.log(`  ${i + 1}. [${j.atsType.toUpperCase()}] ${j.title} @ ${j.company} — ${j.applyUrl}`);
    });
    return;
  }

  let applied = 0, humanReview = 0, failed = 0;

  for (let i = 0; i < toApply.length; i++) {
    const job = toApply[i];
    console.log(`\n[main] [${i + 1}/${toApply.length}] Applying: ${job.title} @ ${job.company}`);
    console.log(`[main]   ATS: ${job.atsType} | Resume: ${job.resumeType}`);
    console.log(`[main]   URL: ${job.applyUrl}`);

    if (isAlreadyApplied(job.applyUrl)) {
      console.log(`[main]   Skipping — already applied`);
      continue;
    }

    const result = await applyToJob(job, config);
    trackApplication(result);

    switch (result.status) {
      case 'applied':      applied++; break;
      case 'human_review': humanReview++; break;
      case 'failed':       failed++; console.error(`[main]   Error: ${result.errorMessage}`); break;
    }

    // Delay between applications
    if (i < toApply.length - 1) {
      await sleep(config.delay_between_applications_ms);
    }
  }

  console.log(`\n${'='.repeat(60)}`);
  console.log(`[main] Run complete:`);
  console.log(`  ✅ Applied:      ${applied}`);
  console.log(`  ⚠️  Human Review: ${humanReview}`);
  console.log(`  ❌ Failed:       ${failed}`);
  console.log('='.repeat(60));
}

async function applyToSingleUrl(url: string, config: Config): Promise<void> {
  const { detectAts } = await import('./ats-detector');
  const { routeResume } = await import('./resume-router');

  const atsType = detectAts(url);
  const job: Job = {
    title: 'Direct URL Application',
    company: new URL(url).hostname,
    url,
    applyUrl: url,
    salary: 'N/A',
    location: 'N/A',
    country: 'N/A',
    region: 'north_america',
    techStack: [],
    description: '',
    keyPoints: [],
    atsType,
    resumeType: 'fullstack',
  };
  job.resumeType = routeResume(job);

  const result = await applyToJob(job, config);
  trackApplication(result);
  console.log(`[main] Result: ${result.status}`);
  if (result.errorMessage) console.error(`[main] Error: ${result.errorMessage}`);
}

async function runDiscoverCycle(config: Config): Promise<void> {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`[discover] Starting discovery run — ${new Date().toISOString()}`);
  console.log('='.repeat(60));

  // Warm up Claude CLI before processing jobs (ensures session is active)
  console.log('[discover] Warming up Claude CLI...');
  const claudeReady = warmUpClaude(config.claude_bin);
  if (!claudeReady) {
    console.error('[discover] ❌ Claude CLI is not available. Possible fixes:');
    console.error('   1. Run "claude" in terminal to activate session');
    console.error('   2. Check ANTHROPIC_API_KEY is set: env | grep ANTHROPIC');
    console.error('   3. Restart pm2 daemon: npm run daemon:restart');
    return;
  }
  console.log('[discover] ✓ Claude CLI ready');

  const jobs = await discoverJobs(config, false); // enrich=true for description+techStack
  console.log(`[discover] ${jobs.length} jobs discovered from portals`);

  // Dedup: check Notion first (live), fall back to local cache
  let existingUrls = new Set<string>();
  if (config.notion_token && config.notion_database_id) {
    console.log('[discover] Checking existing Notion entries...');
    existingUrls = await getExistingApplyUrls(config.notion_token, config.notion_database_id);
    console.log(`[discover] ${existingUrls.size} jobs already in Notion`);
  } else {
    const cached = loadDiscovered();
    existingUrls = new Set(cached.map(e => e.job.applyUrl));
    console.log(`[discover] ${existingUrls.size} jobs in local cache (no Notion config)`);
  }

  const newJobs = jobs.filter(j => !existingUrls.has(j.applyUrl));
  console.log(`[discover] ${newJobs.length} new jobs to score and push`);

  if (newJobs.length === 0) {
    console.log('[discover] Nothing new. Done.');
    return;
  }

  // PHASE 3: Claude semantic evaluation — parallel batch processing
  console.log(`[discover] Evaluating ${newJobs.length} jobs with Claude (5 at a time)...`);

  const EVAL_CONCURRENCY = 5;
  const claudeEvaluations: Array<{job: Job, evaluation: ClaudeEvaluation}> = [];

  for (let i = 0; i < newJobs.length; i += EVAL_CONCURRENCY) {
    const batch = newJobs.slice(i, i + EVAL_CONCURRENCY);
    console.log(`[discover] Evaluating batch ${Math.ceil((i + 1) / EVAL_CONCURRENCY)}/${Math.ceil(newJobs.length / EVAL_CONCURRENCY)}`);

    // Get resumes for batch once
    const batchResumes = await Promise.all(
      batch.map(job => getResume(job.resumeType)),
    );

    // Evaluate in parallel
    const batchEvaluations = await Promise.all(
      batch.map((job, idx) =>
        evaluateJobWithClaudeAsync(job, batchResumes[idx], config.claude_bin),
      ),
    );

    // Log results
    batchEvaluations.forEach((evaluation, idx) => {
      const job = batch[idx];
      const icon = evaluation.keep ? '✓' : '✗';
      console.log(`[discover]   ${icon} ${evaluation.score}/10 [${evaluation.domain}] ${job.title} — ${evaluation.reason}`);
      claudeEvaluations.push({ job, evaluation });
    });
  }

  // Keep only jobs Claude approved
  const approvedJobs = claudeEvaluations
    .filter(({ evaluation }) => evaluation.keep && evaluation.score >= 6)
    .map(({ job }) => job);

  console.log(`[discover] Claude approved: ${newJobs.length} → ${approvedJobs.length} jobs`);

  // Score the approved jobs
  const newEvals: JobEvaluation[] = [];
  for (const job of approvedJobs) {
    const resume = await getResume(job.resumeType);
    const ev = scoreJob(job, resume);
    newEvals.push(ev);
    console.log(`[discover]   ATS ${ev.atsGrade} (${ev.atsScore}/10) — ${job.title} @ ${job.company}`);
  }

  const filtered = newEvals;  // All approved jobs are now considered "filtered"
  console.log(`[discover] Final curated list: ${filtered.length} jobs ready to review`);

  // Push to Notion
  if (config.notion_token && config.notion_database_id) {
    console.log(`[discover] Pushing ${filtered.length} jobs to Notion...`);
    await pushToNotion(filtered, config.notion_token, config.notion_database_id);
  }

  // Save local cache
  const allCached = [...loadDiscovered(), ...filtered];
  saveDiscovered(allCached);

  // Summary
  const counts = { S: 0, A: 0, B: 0, CD: 0 };
  filtered.forEach(e => {
    if (e.atsGrade === 'S') counts.S++;
    else if (e.atsGrade === 'A') counts.A++;
    else if (e.atsGrade === 'B') counts.B++;
    else counts.CD++;
  });
  console.log(`\n[discover] Done — S:${counts.S} A:${counts.A} B:${counts.B} C/D:${counts.CD}`);
  console.log('[discover] Open Notion → Job Discovery Hub to review and mark Applied');
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const mode = args.find(a => a.startsWith('--mode='))?.split('=')[1] || 'apply';
  const urlArg = args.find(a => a.startsWith('--url='))?.split('=')[1];

  const config = loadConfig();

  if (mode === 'dry-run') {
    await runApplicationCycle(config, true);
    return;
  }

  if (mode === 'apply' && urlArg) {
    await applyToSingleUrl(urlArg, config);
    return;
  }

  if (mode === 'apply') {
    await runApplicationCycle(config, false);
    return;
  }

  if (mode === 'discover') {
    await runDiscoverCycle(config);
    return;
  }

  if (mode === 'cron') {
    // 8AM UTC = 3AM EST
    const cronExpression = config.schedule?.cron || '0 8 * * *';
    console.log(`[main] Starting cron daemon — schedule: "${cronExpression}" (UTC)`);
    console.log('[main] 08:00 UTC = 03:00 AM EST');

    cron.schedule(cronExpression, async () => {
      try {
        await runDiscoverCycle(config);
      } catch (err) {
        console.error('[cron] Run failed:', err);
      }
    }, { timezone: 'UTC' });

    console.log('[main] Cron daemon running. Press Ctrl+C to stop.');
    // Keep the process alive without holding stdin open (stdin.resume() blocks unattended runs)
    const keepAlive = setInterval(() => {}, 60_000);
    process.on('SIGINT', () => { clearInterval(keepAlive); process.exit(0); });
    process.on('SIGTERM', () => { clearInterval(keepAlive); process.exit(0); });
    return;
  }

  console.error(`Unknown mode: ${mode}. Use --mode=apply, --mode=dry-run, --mode=discover, or --mode=cron`);
  process.exit(1);
}

main().catch(err => {
  console.error('[main] Fatal error:', err);
  process.exit(1);
});
