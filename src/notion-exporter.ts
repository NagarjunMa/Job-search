import { Client } from '@notionhq/client';
import type { JobEvaluation } from './types';

const GRADE_COLORS: Record<string, string> = {
  S: 'yellow',
  A: 'green',
  B: 'blue',
  C: 'orange',
  D: 'red',
};

const REGION_LABELS: Record<string, string> = {
  north_america: '🌎 NA',
  emea: '🌍 EMEA',
  apj: '🌏 APJ',
};

export async function pushToNotion(
  evaluations: JobEvaluation[],
  token: string,
  databaseId: string
): Promise<string[]> {
  const notion = new Client({ auth: token });
  const pageIds: string[] = [];

  for (const ev of evaluations) {
    try {
      const resumeTypeCapitalized = ev.job.resumeType.charAt(0).toUpperCase() + ev.job.resumeType.slice(1);

      const pageProperties: Record<string, any> = {
        Name: { title: [{ text: { content: ev.job.title } }] },
        Company: { rich_text: [{ text: { content: ev.job.company } }] },
        Score: { number: ev.atsScore },
        Grade: { select: { name: ev.atsGrade } } as any, // color is optional in API
        Region: { select: { name: REGION_LABELS[ev.job.region] || ev.job.region } },
        Location: { rich_text: [{ text: { content: ev.job.location || 'N/A' } }] },
        Salary: { rich_text: [{ text: { content: ev.job.salary || 'N/A' } }] },
        Resume: { select: { name: resumeTypeCapitalized } },
        'Tech Stack': { multi_select: ev.job.techStack.slice(0, 5).map(t => ({ name: t })) },
        'Missing Skills': { multi_select: ev.missingKeywords.slice(0, 4).map(m => ({ name: m })) },
        'Apply Link': { url: ev.job.applyUrl },
        Applied: { checkbox: false },
        'Discovered At': { date: { start: ev.scoredAt.split('T')[0] } },
      };

      // Add Founder field if present (WAAS jobs only)
      if (ev.job.founderName) {
        pageProperties['Founder'] = {
          rich_text: [{ text: { content: ev.job.founderName } }],
        };
      }

      const page = await notion.pages.create({
        parent: { database_id: databaseId },
        properties: pageProperties,
      });
      pageIds.push(page.id);
      console.log(`[notion] ✓ Added: ${ev.job.title} @ ${ev.job.company} (${ev.atsGrade} ${ev.atsScore}/10)`);
    } catch (err) {
      console.error(`[notion] ✗ Failed to add ${ev.job.title}:`, err);
    }
  }
  return pageIds;
}

export async function getExistingApplyUrls(token: string, databaseId: string): Promise<Set<string>> {
  const notion = new Client({ auth: token });
  const urls = new Set<string>();
  let cursor: string | undefined = undefined;

  do {
    const response = await notion.databases.query({
      database_id: databaseId,
      start_cursor: cursor || undefined,
      page_size: 100,
    } as any);
    for (const page of response.results) {
      if ('properties' in page) {
        const linkProp = page.properties['Apply Link'];
        if (linkProp && 'url' in linkProp && typeof linkProp.url === 'string') {
          urls.add(linkProp.url);
        }
      }
    }
    // next_cursor can be string, object, or undefined; only treat as string if it is one
    if (response.has_more && typeof response.next_cursor === 'string') {
      cursor = response.next_cursor as string;
    } else {
      cursor = undefined;
    }
  } while (cursor);

  return urls;
}
