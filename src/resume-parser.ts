import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import type { ResumeData, ResumeType } from './types';

// pdf-parse uses a dynamic require internally
// eslint-disable-next-line @typescript-eslint/no-var-requires
const pdfParse = require('pdf-parse');

const RESUME_DIR = path.resolve(process.cwd(), 'resume');
const CACHE_FILE = path.resolve(RESUME_DIR, '.parsed-cache.json');

interface CacheEntry {
  hash: string;
  data: ResumeData;
}

type CacheStore = Record<string, CacheEntry>;

function hashFile(filePath: string): string {
  const content = fs.readFileSync(filePath);
  return crypto.createHash('md5').update(content).digest('hex');
}

function loadCache(): CacheStore {
  if (!fs.existsSync(CACHE_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf-8')) as CacheStore;
  } catch {
    return {};
  }
}

function saveCache(cache: CacheStore): void {
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2));
}

function extractSection(text: string, sectionName: string, nextSections: string[]): string {
  const pattern = new RegExp(`(?:^|\\n)${sectionName}[:\\s]*\\n([\\s\\S]*?)(?=\\n(?:${nextSections.join('|')})[:\\s]*\\n|$)`, 'i');
  const match = text.match(pattern);
  return match ? match[1].trim() : '';
}

function parseSkills(text: string): string[] {
  const skillsSection = extractSection(text, '(?:skills?|technical skills?|technologies)', ['experience', 'work history', 'projects', 'education', 'certifications']);
  if (!skillsSection) return [];

  return skillsSection
    .split(/[,|\n•\-]/)
    .map(s => s.trim())
    .filter(s => s.length > 1 && s.length < 60);
}

function parseExperience(text: string): ResumeData['experience'] {
  const section = extractSection(text, '(?:experience|work history|work experience)', ['projects', 'education', 'skills', 'certifications']);
  if (!section) return [];

  const entries: ResumeData['experience'] = [];
  const blocks = section.split(/\n(?=[A-Z][^\n]{5,}(?:\n|$))/);

  for (const block of blocks) {
    const lines = block.split('\n').filter(l => l.trim());
    if (lines.length < 2) continue;

    const bullets = lines
      .filter(l => /^[\s•\-*]/.test(l))
      .map(l => l.replace(/^[\s•\-*]+/, '').trim())
      .filter(Boolean);

    entries.push({
      title: lines[0]?.trim() || '',
      company: lines[1]?.trim() || '',
      duration: lines[2]?.trim() || '',
      bullets,
    });
  }

  return entries.slice(0, 6);
}

function parseProjects(text: string): ResumeData['projects'] {
  const section = extractSection(text, 'projects?', ['experience', 'education', 'skills', 'certifications', 'awards']);
  if (!section) return [];

  const entries: ResumeData['projects'] = [];
  const blocks = section.split(/\n(?=[A-Z][^\n]{3,}(?:\n|$))/);

  for (const block of blocks) {
    const lines = block.split('\n').filter(l => l.trim());
    if (!lines[0]) continue;

    const desc = lines.slice(1).join(' ').trim();
    const techMatch = desc.match(/(?:tech(?:nologies)?|stack|built with|using)[:\s]+([^\n.]+)/i);
    const techs = techMatch ? techMatch[1].split(/[,|]/).map(t => t.trim()) : [];

    entries.push({
      name: lines[0].trim(),
      description: desc,
      techStack: techs,
    });
  }

  return entries.slice(0, 5);
}

function parseEducation(text: string): ResumeData['education'] {
  const section = extractSection(text, 'education', ['experience', 'projects', 'skills', 'certifications']);
  if (!section) return [];

  const lines = section.split('\n').filter(l => l.trim());
  const entries: ResumeData['education'] = [];

  for (let i = 0; i < lines.length; i += 2) {
    if (lines[i]) {
      entries.push({
        degree: lines[i].trim(),
        institution: lines[i + 1]?.trim() || '',
        year: '',
      });
    }
  }

  return entries.slice(0, 3);
}

async function parseResumeFile(filePath: string): Promise<ResumeData> {
  const pdfBuffer = fs.readFileSync(filePath);
  const parsed = await pdfParse(pdfBuffer);
  const text: string = parsed.text || '';

  // Extract email
  const emailMatch = text.match(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
  const email = emailMatch ? emailMatch[0] : '';

  // Extract phone
  const phoneMatch = text.match(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);
  const phone = phoneMatch ? phoneMatch[0] : '';

  // Extract name (first non-empty line usually)
  const firstLine = text.split('\n').find(l => l.trim().length > 2)?.trim() || '';

  // Extract summary/objective
  const summary = extractSection(text, '(?:summary|objective|profile|about)', ['experience', 'skills', 'education', 'projects']);

  return {
    raw: text,
    name: firstLine,
    email,
    phone,
    summary,
    skills: parseSkills(text),
    experience: parseExperience(text),
    projects: parseProjects(text),
    education: parseEducation(text),
  };
}

export async function getResume(resumeType: ResumeType): Promise<ResumeData> {
  let dir = path.join(RESUME_DIR, resumeType);

  if (!fs.existsSync(dir)) {
    // Graceful fallback for india/ if not yet added
    const fallback: ResumeType = resumeType === 'india' ? 'fullstack' : 'fullstack';
    console.warn(`[resume-parser] resume/${resumeType}/ not found, falling back to ${fallback}/`);
    dir = path.join(RESUME_DIR, fallback);
    if (!fs.existsSync(dir)) {
      throw new Error(`Resume directory not found: ${dir}\nPlease add your resume PDF to resume/${resumeType}/`);
    }
  }

  const pdfs = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.pdf'));
  if (pdfs.length === 0) {
    throw new Error(`No PDF found in resume/${resumeType}/. Please add your resume.`);
  }

  const filePath = path.join(dir, pdfs[0]);
  const hash = hashFile(filePath);
  const cache = loadCache();
  const cacheKey = `${resumeType}:${pdfs[0]}`;

  if (cache[cacheKey]?.hash === hash) {
    console.log(`[resume-parser] Using cached parse for ${resumeType} resume`);
    return cache[cacheKey].data;
  }

  console.log(`[resume-parser] Parsing ${resumeType} resume: ${pdfs[0]}`);
  const data = await parseResumeFile(filePath);

  cache[cacheKey] = { hash, data };
  saveCache(cache);

  return data;
}

export function getResumeFilePath(resumeType: ResumeType): string {
  const dir = path.join(RESUME_DIR, resumeType);
  if (!fs.existsSync(dir)) {
    // Fallback: if india/ doesn't exist yet, use fullstack/
    const fallbackDir = path.join(RESUME_DIR, 'fullstack');
    const fallbackPdfs = fs.readdirSync(fallbackDir).filter(f => f.toLowerCase().endsWith('.pdf'));
    if (fallbackPdfs.length > 0) {
      console.warn(`[resume-parser] resume/${resumeType}/ not found, falling back to fullstack/`);
      return path.join(fallbackDir, fallbackPdfs[0]);
    }
  }
  const pdfs = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.pdf'));
  if (pdfs.length === 0) throw new Error(`No PDF in resume/${resumeType}/`);
  return path.join(dir, pdfs[0]);
}
