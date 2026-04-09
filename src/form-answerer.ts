import { spawnSync } from 'child_process';
import type { ResumeData, Config } from './types';

// Uses the `claude` CLI (Claude Code session) — no ANTHROPIC_API_KEY needed.
// Tokens come from your Claude Code subscription.
let CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';

function runClaude(prompt: string): string {
  try {
    // spawnSync with args array: prompt is passed directly as an argument — zero shell escaping needed.
    // -p = non-interactive print mode, outputs response then exits.
    // --dangerously-skip-permissions = suppresses all permission prompts for unattended runs at 3AM.
    const result = spawnSync(
      CLAUDE_BIN,
      ['-p', prompt, '--dangerously-skip-permissions'],
      {
        encoding: 'utf-8',
        timeout: 90_000,
        maxBuffer: 10 * 1024 * 1024,
      }
    );

    if (result.status !== 0 || result.error) {
      console.error('[form-answerer] claude CLI error:', result.stderr || result.error);
      return '';
    }
    return (result.stdout || '').trim();
  } catch (err) {
    console.error('[form-answerer] claude CLI failed:', err);
    return '';
  }
}

function buildSystemContext(resume: ResumeData, config: Config): string {
  const expSummary = resume.experience
    .slice(0, 3)
    .map(e => `- ${e.title} at ${e.company}: ${e.bullets.slice(0, 2).join('. ')}`)
    .join('\n');

  const projectSummary = resume.projects
    .slice(0, 3)
    .map(p => `- ${p.name}: ${p.description.slice(0, 120)}`)
    .join('\n');

  return [
    `You are ${config.personal.name}, a software engineer filling out a job application.`,
    `Answer in first person. Be direct and concise. Sound like an engineer talking to another engineer — no buzzwords, no marketing language.`,
    `Stick strictly to facts from your resume. Never exaggerate. 2-4 sentences max unless more is clearly needed.`,
    ``,
    `Your summary: ${resume.summary || 'Experienced software engineer focused on building reliable, scalable systems.'}`,
    `Skills: ${resume.skills.slice(0, 15).join(', ')}`,
    `Recent experience:\n${expSummary}`,
    `Projects:\n${projectSummary}`,
    `Location: ${config.personal.location}`,
  ].join('\n');
}

export async function answerQuestion(
  question: string,
  resume: ResumeData,
  config: Config,
  jobContext?: string
): Promise<string> {
  if (config.claude_bin) CLAUDE_BIN = config.claude_bin;

  const context = buildSystemContext(resume, config);
  const jobLine = jobContext ? `\nJob context: ${jobContext}` : '';

  const prompt = [
    context,
    jobLine,
    ``,
    `Application question: ${question}`,
    ``,
    `Answer the question directly in first person. Do not add a greeting or sign-off.`,
  ].join('\n');

  return runClaude(prompt);
}

export async function generateCoverLetter(
  jobTitle: string,
  company: string,
  jobDescription: string,
  resume: ResumeData,
  config: Config
): Promise<string> {
  if (config.claude_bin) CLAUDE_BIN = config.claude_bin;

  const context = buildSystemContext(resume, config);

  const prompt = [
    context,
    ``,
    `Write a short cover letter (3 paragraphs, no heading, no "Dear Hiring Manager") for the ${jobTitle} role at ${company}.`,
    `Key job requirements: ${jobDescription.slice(0, 400)}`,
    ``,
    `Guidelines:`,
    `- First paragraph: why this specific role and company interests me (based on the job description)`,
    `- Second paragraph: 2 most relevant experiences from my resume that match this role directly`,
    `- Third paragraph: one sentence closing — confident and direct, no generic phrases`,
    `- Tone: engineer talking to another engineer, not formal corporate`,
    `- Total: 150-200 words. No fluff.`,
  ].join('\n');

  return runClaude(prompt);
}

export function isOpenEndedQuestion(label: string): boolean {
  const patterns = [
    /why\s+(do\s+you|are\s+you|this)/i,
    /tell\s+us\s+about/i,
    /describe\s+(a|your|how)/i,
    /what\s+(makes|do\s+you|motivated|excites|drew)/i,
    /how\s+(did\s+you|would\s+you|have\s+you)/i,
    /cover\s+letter/i,
    /additional\s+(info|information|comments)/i,
    /anything\s+else/i,
    /share\s+(anything|more|your)/i,
    /what\s+experience/i,
    /background/i,
    /motivation/i,
    /interest/i,
  ];
  return patterns.some(p => p.test(label));
}
