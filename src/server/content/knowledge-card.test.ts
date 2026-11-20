import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dump } from 'js-yaml';
import { expect, it } from 'vitest';
import { parseKnowledgeCard } from './knowledge-card';
import { listCardRoleIds, loadKnowledgeCards } from './load-knowledge-cards';
import { loadRoleConfig } from './load-role-config';

const header = {
  id: 'card.backend.read-views',
  version: 1,
  title: '读取视图',
  skills: ['backend.database.isolation'],
  sourceUrl: 'https://www.postgresql.org/docs/17/transaction-iso.html',
  sourceTitle: 'Transaction Isolation',
  sourceVersion: '17',
  retrievedAt: '2026-11-20',
};

function document(fields: Record<string, unknown> = header, body = '第一段。') {
  return ['---', dump(fields).trimEnd(), '---', '', body].join('\n');
}

it('keeps canonical versions, metadata, stable 1-based IDs, and fenced blocks across line endings', () => {
  const body = [
    '# 标题',
    '第一段',
    '续行',
    '  ',
    '## 小节',
    '',
    '~~~sql',
    'select 1;',
    '',
    'select 2;',
    '~~~',
    '',
    '末段',
  ].join('\n');
  const card = parseKnowledgeCard(document(header, body));
  expect(card.version).toBe('1');
  expect(card.passages.map((p) => p.passageId)).toEqual([
    'card.backend.read-views#p1',
    'card.backend.read-views#p2',
    'card.backend.read-views#p3',
  ]);
  expect(card.passages.map((p) => p.text)).toEqual([
    '第一段\n续行',
    '~~~sql\nselect 1;\n\nselect 2;\n~~~',
    '末段',
  ]);
  expect(parseKnowledgeCard('\uFEFF' + document(header, body).replaceAll('\n', '\r\n'))).toEqual(
    card,
  );
  expect(parseKnowledgeCard(document({ ...header, version: '1.1.0' })).version).toBe('1.1.0');
});

it.each(Object.keys(header))('requires the %s frontmatter field', (field) => {
  const fields: Record<string, unknown> = { ...header };
  delete fields[field];
  expect(() => parseKnowledgeCard(document(fields))).toThrow(field);
});

it.each([
  { sourceUrl: '资料稍后补' },
  { sourceUrl: 'file:///tmp/notes' },
  { sourceVersion: ' ' },
  { retrievedAt: '2026-02-30' },
  { skills: [] },
  { skills: ['skill', 'skill'] },
  { version: 0 },
  { id: 'wrong.id' },
  { title: ' ' },
])('rejects invalid metadata %j', (change) => {
  expect(() => parseKnowledgeCard(document({ ...header, ...change }))).toThrow();
});

it('requires delimited YAML, unique keys and substantive body text', () => {
  for (const invalid of [
    'Preamble\n' + document(),
    '---\ntitle: broken',
    document().replace('id: card', 'id: first\nid: card'),
    document(header, '# 标题\n\n   '),
  ]) {
    expect(() => parseKnowledgeCard(invalid)).toThrow();
  }
});

const disk = it.extend('root', async ({ onTestFinished }) => {
  const root = await mkdtemp(join(tmpdir(), 'preploop-cards-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  return root;
});

disk('loads new files and preserves passage IDs when the filename changes', async ({ root }) => {
  const role = await loadRoleConfig('backend');
  expect(await loadKnowledgeCards(role, root)).toEqual([]);
  const dir = join(root, 'backend', 'database');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'first.md'), document());
  const original = await loadKnowledgeCards(role, root);
  await rename(join(dir, 'first.md'), join(dir, 'second.md'));
  expect(await loadKnowledgeCards(role, root)).toEqual(original);
  await writeFile(join(dir, 'second.md'), document({ ...header, version: 2 }, '修改后的正文。'));
  const current = await loadKnowledgeCards(role, root);
  expect(original[0]?.version).toBe('1');
  expect(current[0]).toMatchObject({
    version: '2',
    passages: [{ passageId: 'card.backend.read-views#p1', text: '修改后的正文。' }],
  });
});

disk('names the files and invalid fields and checks IDs across area folders', async ({ root }) => {
  const role = await loadRoleConfig('backend');
  const dir = join(root, 'backend', 'database');
  const second = join(root, 'backend', 'network');
  await Promise.all([mkdir(dir, { recursive: true }), mkdir(second, { recursive: true })]);
  const file = join(dir, 'card.md');
  for (const [fields, message] of [
    [{ ...header, sourceUrl: 'bad' }, /backend\/database\/card.md[\s\S]*sourceUrl/],
    [{ ...header, skills: ['ai_app.rag.chunking'] }, /找不到本岗位的技能/],
    [{ ...header, id: 'card.ai_app.read-views' }, /与岗位不一致/],
  ] as const) {
    await writeFile(file, document(fields));
    await expect(loadKnowledgeCards(role, root)).rejects.toThrow(message);
  }
  await writeFile(file, document());
  await writeFile(join(second, 'copy.md'), document());
  await expect(loadKnowledgeCards(role, root)).rejects.toThrow(
    /network\/copy.md.*database\/card.md/,
  );
});

disk('rejects misplaced files, unknown areas and linked directories', async ({ root }) => {
  await writeFile(join(root, 'loose.md'), document());
  await expect(listCardRoleIds(root)).rejects.toThrow('loose.md');
  await rm(join(root, 'loose.md'));
  const folder = join(root, 'backend', 'typo');
  await mkdir(folder, { recursive: true });
  const role = await loadRoleConfig('backend');
  await expect(loadKnowledgeCards(role, root)).rejects.toThrow('backend/typo');
  await rename(folder, join(root, 'backend', 'database'));
  await symlink(join(root, 'backend', 'database'), join(root, 'backend', 'network'), 'junction');
  await expect(loadKnowledgeCards(role, root)).rejects.toThrow('backend/network');
});
