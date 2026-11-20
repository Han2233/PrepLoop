import { JSON_SCHEMA, load } from 'js-yaml';
import { z } from 'zod';

const text = z.string().trim().min(1);
export const cardIdSchema = z
  .string()
  .regex(
    /^card\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*\.[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/,
    '卡片 ID 应为 card.<roleId>.<slug>',
  );
const version = z.union([text, z.int().positive().transform(String)]);
export const cardMetadataSchema = z.strictObject({
  id: cardIdSchema,
  version,
  title: text,
  skills: z
    .array(text)
    .min(1)
    .refine((ids) => new Set(ids).size === ids.length, '技能标签重复'),
  sourceUrl: z.url({ protocol: /^https?$/, hostname: z.regexes.domain }),
  sourceTitle: text,
  sourceVersion: version,
  retrievedAt: z.union([z.iso.date(), z.iso.datetime({ offset: true })]),
});

const fenceStart = /^ {0,3}(\x60{3,}|~{3,})/;
const heading = /^ {0,3}#{1,6}(?:[ \t]|$)/;

function splitParagraphs(lines: string[]): string[] {
  const paragraphs: string[] = [];
  let paragraph: string[] = [];
  let fence = '';
  function flush() {
    const body = paragraph.join('\n').trimEnd();
    if (body.trim()) paragraphs.push(body);
    paragraph = [];
  }

  for (const line of lines) {
    if (fence) {
      paragraph.push(line);
      const close = line.trimEnd().replace(/^ {0,3}/, '');
      if (close.length >= fence.length && [...close].every((char) => char === fence[0])) fence = '';
      continue;
    }
    if (!line.trim() || heading.test(line)) {
      flush();
      continue;
    }
    paragraph.push(line);
    fence = fenceStart.exec(line)?.[1] ?? '';
  }
  flush();
  return paragraphs;
}

export function parseKnowledgeCard(markdown: string) {
  const lines = markdown
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const marker = /^---[ \t]*$/;
  const end = lines.findIndex((line, i) => i > 0 && marker.test(line));
  if (!marker.test(lines[0] ?? '') || end < 0) {
    throw new Error('需要用两行 --- 包住开头的 YAML frontmatter');
  }
  const metadata = cardMetadataSchema.parse(
    load(lines.slice(1, end).join('\n'), { schema: JSON_SCHEMA }),
  );
  const paragraphs = splitParagraphs(lines.slice(end + 1));
  if (paragraphs.length === 0) throw new Error('知识卡片至少需要一个正文段落');
  const passages = paragraphs.map((text, i) => ({ passageId: metadata.id + '#p' + (i + 1), text }));
  return { ...metadata, passages };
}

export type KnowledgeCard = ReturnType<typeof parseKnowledgeCard>;
