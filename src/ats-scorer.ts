import type { Job, ResumeData, JobEvaluation, AtsGrade } from './types';

// Exact keyword list from job-discoverer.ts extractTechStack() — keep in sync
const TECH_KEYWORDS = [
  'python', 'typescript', 'javascript', 'go', 'golang', 'rust', 'java', 'kotlin', 'scala',
  'react', 'next.js', 'vue', 'angular', 'node.js', 'express', 'fastapi', 'django', 'flask',
  'postgresql', 'mysql', 'mongodb', 'redis', 'elasticsearch', 'cassandra',
  'aws', 'gcp', 'azure', 'kubernetes', 'docker', 'terraform', 'helm',
  'pytorch', 'tensorflow', 'langchain', 'openai', 'llm', 'rag', 'transformers',
  'graphql', 'rest', 'grpc', 'kafka', 'rabbitmq', 'celery',
  'c++', 'c#', '.net', 'ruby', 'rails', 'php', 'swift', 'dart', 'flutter',
];

function extractJobKeywords(job: Job): string[] {
  const desc = job.description.toLowerCase();
  const descKeywords = TECH_KEYWORDS.filter(kw => desc.includes(kw));
  const titleWords = job.title.toLowerCase().split(/\W+/).filter(w => w.length > 3);
  return [...new Set([...job.techStack, ...descKeywords, ...titleWords])];
}

function gradeFromScore(score: number): AtsGrade {
  if (score >= 9) return 'S';
  if (score >= 7) return 'A';
  if (score >= 5) return 'B';
  if (score >= 3) return 'C';
  return 'D';
}

export function scoreJob(job: Job, resume: ResumeData): JobEvaluation {
  const resumeText = (resume.raw + ' ' + resume.skills.join(' ')).toLowerCase();
  const keywords = extractJobKeywords(job);

  // Edge case: no keywords extractable → neutral score
  if (keywords.length === 0) {
    return {
      job,
      atsScore: 5,
      atsGrade: 'B',
      matchedKeywords: [],
      missingKeywords: [],
      scoredAt: new Date().toISOString(),
    };
  }

  const matchedKeywords = keywords.filter(kw => resumeText.includes(kw));
  const missingKeywords = keywords
    .filter(kw => !resumeText.includes(kw))
    .sort((a, b) => (job.techStack.includes(a) ? -1 : 1) - (job.techStack.includes(b) ? -1 : 1)); // techStack first

  const atsScore = Math.max(1, Math.min(10, Math.round((matchedKeywords.length / keywords.length) * 10)));
  const atsGrade = gradeFromScore(atsScore);

  return { job, atsScore, atsGrade, matchedKeywords, missingKeywords, scoredAt: new Date().toISOString() };
}
