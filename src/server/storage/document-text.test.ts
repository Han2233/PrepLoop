import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { documentInputSchema, maxDocumentBytes } from '../../lib/project-documents';
import { extractDocument } from './document-text';

async function sample(name: string) {
  return new File(
    [Uint8Array.from(await readFile(new URL('./fixtures/' + name, import.meta.url)))],
    name,
  );
}

it('reads both pages of a Chinese PDF using local character maps', async () => {
  expect(await extractDocument(await sample('text-sample.pdf'))).toMatchObject({
    extension: 'pdf',
    mime: 'application/pdf',
    text: '项目资料提取样例\n\n第二页记录版本更新',
  });
});

it('joins Word runs, decodes entities and preserves paragraph breaks', async () => {
  expect(await extractDocument(await sample('text-sample.docx'))).toMatchObject({
    extension: 'docx',
    text: '岗位材料提取样例\n处理 A & B 的记录。',
  });
});

it('explains an image-only PDF, an invalid upload and a damaged document', async () => {
  await expect(extractDocument(await sample('image-only.pdf'))).rejects.toMatchObject({
    code: 'document_no_text',
  });
  await expect(extractDocument(new File(['plain text'], 'test.pdf'))).rejects.toMatchObject({
    code: 'document_format',
  });
  await expect(
    extractDocument(new File([Buffer.from([0x50, 0x4b, 3, 4])], 'broken.docx')),
  ).rejects.toMatchObject({ code: 'document_unreadable' });
});

it('enforces input limits and keeps meaningful internal whitespace', () => {
  expect(documentInputSchema.safeParse({ mode: 'text', text: '  \n ' }).success).toBe(false);
  expect(documentInputSchema.safeParse({ mode: 'text', text: 'a\0b' }).success).toBe(false);
  expect(documentInputSchema.parse({ mode: 'text', text: ' 首行\n  次行 ' })).toEqual({
    mode: 'text',
    text: '首行\n  次行',
  });
  expect(
    documentInputSchema.safeParse({
      mode: 'file',
      file: new File([new Uint8Array(maxDocumentBytes + 1)], 'large.pdf'),
    }).success,
  ).toBe(false);
});
