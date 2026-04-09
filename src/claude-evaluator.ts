import { spawnSync } from 'child_process';
import type { Job, ResumeData, ClaudeEvaluation } from './types';

// Fallback returned when Claude is unavailable — keeps the job to avoid silent drops
const FALLBACK: ClaudeEvaluation = {
  keep: true,
  score: 5,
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

  return `You are a senior technical recruiter evaluating a job listing for a software engineering candidate.

=== CANDIDATE RESUME ===
${resumeSnapshot}

=== JOB POSTING ===
${jobDetails}

=== YOUR TASK ===
Decide whether this candidate should apply to this job. Think like a human recruiter who cares about genuine fit — not spray-and-pray.

Ask yourself:
1. Is this a software engineering role the candidate can credibly do? (backend, fullstack, AI, solutions, devops — NOT hardware/embedded/manufacturing/security-ops/aerospace)
2. Does their tech stack intersect meaningfully with what the job requires?
3. Is the seniority right? (~4 years experience = mid/senior, NOT Director/VP/Principal/Staff+)
4. Would a hiring manager be excited to see this candidate's resume for this role?

Respond ONLY with valid JSON — no explanation before or after:
{"keep": true, "score": 8, "domain": "fullstack", "reason": "Strong AWS/TypeScript match, 3-4yr experience expected"}

score: 1–10 (1 = no fit, 10 = perfect match)
keep: true only if score >= 6 AND the candidate has a genuine shot
domain: fullstack | ai | solutions | devops | irrelevant
reason: one specific sentence referencing THIS job and THIS candidate

Hard reject rules (keep: false, score ≤ 3):
- Hardware, embedded, firmware, mechanical, structural, aerospace, manufacturing, or physical security engineering
- 7+ years required or Principal/Staff/Distinguished/Director/VP in title
- Core stack is entirely foreign to candidate (e.g., pure iOS Swift, .NET/C# only, COBOL)
- Pure non-technical sales management with no engineering component`;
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
