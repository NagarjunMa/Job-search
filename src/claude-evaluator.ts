import { spawnSync, spawn } from 'child_process';
import type { Job, ResumeData, ClaudeEvaluation } from './types';

// Fallback returned when Claude is unavailable — keeps the job to avoid silent drops
const FALLBACK: ClaudeEvaluation = {
  keep: true,
  score: 6,
  domain: 'unknown',
  reason: 'Claude unavailable — defaulting to keep',
};

function buildPrompt(job: Job, resume: ResumeData): string {
  // Build a dense but readable resume snapshot Claude can reason against
  const expLines = resume.experience
    .slice(0, 4)
    .map(e => `  • ${e.title} @ ${e.company} (${e.duration}): ${e.bullets.slice(0, 2).join(' | ')}`)
    .join('\n');

  const resumeSnapshot = [
    `Summary: ${resume.summary || 'Software Engineer with cloud and full-stack experience'}`,
    `Skills: ${resume.skills.slice(0, 20).join(', ')}`,
    `Experience:\n${expLines}`,
  ].join('\n');

  const jobDetails = [
    `Title: ${job.title}`,
    `Company: ${job.company}`,
    `Location: ${job.location || 'Not specified'}`,
    `Tech Stack: ${job.techStack.join(', ') || 'Not listed'}`,
    `Description:\n${job.description.slice(0, 1000)}`,
  ].join('\n');

  return `You are a senior technical recruiter screening job listings for a software engineering candidate.

=== CANDIDATE RESUME ===
${resumeSnapshot}

=== JOB POSTING ===
${jobDetails}

=== YOUR TASK ===
Decide whether this is a software engineering job the candidate should apply to. Focus ONLY on domain and seniority fit — not tech stack gaps. A senior engineer can learn new frameworks; domain mismatch is what matters.

Ask yourself:
1. Is this a software engineering domain? (backend, fullstack, AI/ML, devops, solutions, platform — YES. Hardware/embedded/firmware/chip/mechanical/aerospace/manufacturing — NO)
2. Is the seniority appropriate? (~4 years = mid/senior. NOT Director/VP/Principal/Staff/Head of. NOT Intern)
3. Would a hiring manager recognise this candidate as a credible software engineer for this role?

Do NOT reject for tech stack differences. A fullstack engineer CAN apply to jobs using Ruby, Go, or different cloud providers. Missing skills show up in a separate column.

Respond ONLY with valid JSON — no explanation before or after:
{"keep": true, "score": 8, "domain": "fullstack", "reason": "Backend SaaS role, 4yr experience matches mid-senior target"}

score: 1–10 (1=totally wrong domain, 10=perfect domain fit)
keep: true if score >= 6 AND it's a software engineering domain
domain: fullstack | ai | solutions | devops | irrelevant
reason: one sentence referencing THIS job's domain and THIS candidate's fit level

Hard reject rules (keep: false, score ≤ 3):
- Hardware, embedded, firmware, chip design, FPGA, ASIC, mechanical, structural, aerospace, manufacturing, physical security
- 7+ years required OR Principal/Staff/Distinguished/Director/VP/Head of in title
- Pure non-technical sales (SDR, Account Executive, Sales Manager with no engineering component)
- Intern positions`;
}

export function warmUpClaude(claudeBin = 'claude'): boolean {
  const result = spawnSync(
    claudeBin,
    ['-p', 'Say OK', '--dangerously-skip-permissions'],
    { encoding: 'utf-8', timeout: 30_000 }
  );
  return result.status === 0 && !result.error;
}

export function evaluateJobWithClaude(
  job: Job,
  resume: ResumeData,
  claudeBin = 'claude'
): ClaudeEvaluation {
  const prompt = buildPrompt(job, resume);

  const result = spawnSync(
    claudeBin,
    ['-p', prompt, '--dangerously-skip-permissions'],
    { encoding: 'utf-8', timeout: 90_000, maxBuffer: 5 * 1024 * 1024 }
  );

  if (result.status !== 0 || result.error) {
    console.warn(`[evaluator] Claude call failed for "${job.title}": ${result.stderr || result.error}`);
    return FALLBACK;
  }

  const output = (result.stdout || '').trim();

  try {
    // Claude sometimes wraps JSON in markdown code fences — strip them
    const jsonMatch = output.match(/\{[\s\S]*?\}/);
    if (!jsonMatch) throw new Error('No JSON object found in response');

    const parsed = JSON.parse(jsonMatch[0]);
    return {
      keep: Boolean(parsed.keep),
      score: Math.max(1, Math.min(10, Number(parsed.score) || 5)),
      domain: String(parsed.domain || 'unknown'),
      reason: String(parsed.reason || 'No reason provided'),
    };
  } catch (err) {
    console.warn(`[evaluator] Could not parse Claude response for "${job.title}": ${output.slice(0, 100)}`);
    return FALLBACK;
  }
}

/**
 * Async version of Claude evaluation using spawn (non-blocking)
 * Allows for parallel evaluation of multiple jobs
 */
export async function evaluateJobWithClaudeAsync(
  job: Job,
  resume: ResumeData,
  claudeBin = 'claude'
): Promise<ClaudeEvaluation> {
  return new Promise((resolve) => {
    const prompt = buildPrompt(job, resume);

    const proc = spawn(claudeBin, ['-p', prompt, '--dangerously-skip-permissions']);

    let stdout = '';
    let stderr = '';

    // 90-second timeout
    const timer = setTimeout(() => {
      proc.kill();
      console.warn(`[evaluator] Claude timeout (90s) for "${job.title}"`);
      resolve(FALLBACK);
    }, 90_000);

    if (proc.stdout) {
      proc.stdout.on('data', (chunk: any) => {
        stdout += chunk.toString();
      });
    }

    if (proc.stderr) {
      proc.stderr.on('data', (chunk: any) => {
        stderr += chunk.toString();
      });
    }

    proc.on('close', (code: any) => {
      clearTimeout(timer);

      if (code !== 0 || stderr) {
        console.warn(
          `[evaluator] Claude call failed for "${job.title}": ${stderr || `exit code ${code}`}`
        );
        resolve(FALLBACK);
        return;
      }

      const output = stdout.trim();

      try {
        // Claude sometimes wraps JSON in markdown code fences — strip them
        const jsonMatch = output.match(/\{[\s\S]*?\}/);
        if (!jsonMatch) throw new Error('No JSON object found in response');

        const parsed = JSON.parse(jsonMatch[0]);
        resolve({
          keep: Boolean(parsed.keep),
          score: Math.max(1, Math.min(10, Number(parsed.score) || 5)),
          domain: String(parsed.domain || 'unknown'),
          reason: String(parsed.reason || 'No reason provided'),
        });
      } catch (err) {
        console.warn(
          `[evaluator] Could not parse Claude response for "${job.title}": ${output.slice(0, 100)}`
        );
        resolve(FALLBACK);
      }
    });

    proc.on('error', (err: any) => {
      clearTimeout(timer);
      console.warn(`[evaluator] Failed to spawn Claude for "${job.title}": ${err}`);
      resolve(FALLBACK);
    });
  });
}
