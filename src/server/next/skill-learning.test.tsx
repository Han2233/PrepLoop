import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import type * as navigation from 'next/navigation';
import { expect, it, vi } from 'vitest';
import { PrepChecklistPanel } from '@/app/(workspace)/projects/[projectId]/prep-checklist';
import SkillLearningPage from '@/app/(workspace)/projects/[projectId]/skills/[skillId]/page';
import { skillLearningView } from '../services/prep-checklists';

vi.mock('./auth', () => ({ requireOwner: vi.fn() }));
vi.mock('../services/prep-checklists', () => ({ skillLearningView: vi.fn() }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof navigation>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

it('prints the supporting answer on the checklist and connects the learning entry to the same source versions', async () => {
  const projectId = randomUUID(),
    listId = randomUUID(),
    skillId = 'backend.database.transactions';
  const versions = { resumeId: randomUUID(), jdId: randomUUID(), resumeVersion: 2, jdVersion: 1 };
  const quote = '写入失败时回滚。';
  const answer = {
    revisionId: randomUUID(),
    utteranceId: randomUUID(),
    charStart: 0,
    charEnd: quote.length,
    quote,
  };
  const item = {
    skillId,
    skillTitle: '多步写入与回滚',
    priority: 'high' as const,
    reason: '说明两次写入的事务边界。',
    evidence: [
      { source: 'job_description' as const, quote: '事务', charStart: 0, charEnd: 2 },
      { source: 'resume' as const, quote: '预约', charStart: 2, charEnd: 4 },
    ],
    reference: null,
  };
  const progress = { status: 'demonstrated' as const, answer };
  const checklist = {
    id: listId,
    ...versions,
    roleConfigVersion: '1',
    promptVersion: '1',
    provider: 'fake' as const,
    model: 'fake',
    requestedModel: 'fake',
    promptRef: 'planner.prepare@1',
    items: [{ ...item, progress }],
  };
  const list = renderToStaticMarkup(
    <PrepChecklistPanel
      projectId={projectId}
      resumeId={versions.resumeId}
      jdId={versions.jdId}
      roleVersion="1"
      view={{ checklist, isCurrent: true, job: null }}
    />,
  );
  expect(list).toContain('/projects/' + projectId + '/skills/' + skillId + '?checklist=' + listId);
  expect(list).toContain('已展现');
  expect(list).toContain('回答原话');
  expect(list).toContain(quote);
  const panelId = list.match(/aria-expanded="false" aria-controls="([^"]+)"/)?.[1];
  expect(panelId).toBeTruthy();
  expect(list).toContain('id="' + panelId + '"');
  expect(list).toContain('查看 2 条依据');
  expect(list).toContain('aria-label="岗位描述 V1 · 查看原文"');
  expect(list).toContain(
    '/documents/resume?version=' + versions.resumeId + '&amp;start=2&amp;end=4#source-excerpt',
  );
  vi.mocked(skillLearningView).mockResolvedValue({
    projectTitle: '测试项目',
    item,
    versions,
    progress,
    activity: [
      {
        id: randomUUID(),
        date: new Date('2026-11-01'),
        label: '回答证据',
        summary: '回答说明了回滚时机。',
        quote,
      },
    ],
  });
  const page = await SkillLearningPage({
    params: Promise.resolve({ projectId, skillId }),
    searchParams: Promise.resolve({ checklist: listId }),
  });
  const detail = renderToStaticMarkup(page);
  expect(detail).toContain('开始短课');
  expect(detail).toContain(quote);
  expect(detail).toContain('已展现');
  expect(detail).toContain('/documents/job_description?version=' + versions.jdId);
});

it('returns not found for an unowned checklist, a malformed link or a skill outside the list', async () => {
  const projectId = randomUUID(),
    listId = randomUUID();
  const params = Promise.resolve({ projectId, skillId: 'backend.database.isolation' });
  vi.mocked(skillLearningView).mockResolvedValue(null);
  for (const checklist of [listId, 'wrong', [listId, listId], undefined])
    await expect(
      SkillLearningPage({ params, searchParams: Promise.resolve({ checklist }) }),
    ).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
});
