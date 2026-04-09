import type { Page } from 'playwright';
import type { TrapResult } from './types';

const TRAP_PATTERNS = [
  /are\s+you\s+(a\s+)?(human|person|bot|ai|llm|robot|automated?)/i,
  /(generated|written|created|drafted|produced)\s+by\s+(ai|llm|chatgpt|claude|openai|automation|a\s+bot)/i,
  /confirm\s+(that\s+)?you\s+are\s+(human|not\s+a\s+bot|not\s+using\s+ai)/i,
  /did\s+(you|a\s+human)\s+(write|draft|create|generate)\s+this/i,
  /(this\s+)?application\s+(was\s+)?(written|generated|created)\s+by/i,
  /are\s+you\s+using\s+(ai|automation|a\s+bot|chatgpt|llm)/i,
  /is\s+this\s+(response\s+)?(ai|automated?|generated)/i,
  /human\s+verification/i,
  /anti[- ]?bot/i,
  /not\s+an?\s+(ai|robot|bot|llm)/i,
];

async function collectAllTextLabels(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const texts: string[] = [];

    // Form labels
    document.querySelectorAll('label').forEach(el => {
      const t = el.textContent?.trim();
      if (t) texts.push(t);
    });

    // Legend elements (fieldset labels)
    document.querySelectorAll('legend').forEach(el => {
      const t = el.textContent?.trim();
      if (t) texts.push(t);
    });

    // Placeholders
    document.querySelectorAll('input[placeholder], textarea[placeholder]').forEach(el => {
      const ph = (el as HTMLInputElement).placeholder;
      if (ph) texts.push(ph);
    });

    // aria-label attributes
    document.querySelectorAll('[aria-label]').forEach(el => {
      const al = el.getAttribute('aria-label');
      if (al) texts.push(al);
    });

    // Question headings in forms (h1–h4 inside forms)
    document.querySelectorAll('form h1, form h2, form h3, form h4, form p, form span').forEach(el => {
      const t = el.textContent?.trim();
      if (t && t.length < 300) texts.push(t);
    });

    // data-testid or role="heading" in application containers
    document.querySelectorAll('[data-testid], [role="group"] span, [role="heading"]').forEach(el => {
      const t = el.textContent?.trim();
      if (t && t.length < 300) texts.push(t);
    });

    return texts;
  });
}

export async function detectHumanTrap(page: Page): Promise<TrapResult> {
  try {
    const labels = await collectAllTextLabels(page);

    for (const label of labels) {
      for (const pattern of TRAP_PATTERNS) {
        if (pattern.test(label)) {
          console.warn(`[trap-detector] FLAGGED: "${label.slice(0, 100)}"`);
          return { flagged: true, question: label.slice(0, 200) };
        }
      }
    }

    return { flagged: false };
  } catch (err) {
    console.error('[trap-detector] Error scanning page:', err);
    return { flagged: false };
  }
}
