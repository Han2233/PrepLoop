import { describe, expect, it } from 'vitest';
import { criteriaCovered, locateReviewNotes, publishableDraftIndex } from './lesson-review';

const covered = { checks: [{ task: 'step-1' }, { task: 'step-2' }] };
const missing = { checks: [{ task: 'step-1' }, { task: null }] };

describe('publishableDraftIndex', () => {
  it('never publishes an incomplete review or an unresolved prior issue', () => {
    expect(publishableDraftIndex([{ ...covered, moreIssues: true }])).toBe(-1);
    for (const outcome of ['open', 'uncertain']) {
      expect(publishableDraftIndex([{ ...covered, rechecks: [{ outcome }], edits: [] }])).toBe(-1);
    }
  });
  it('requires every criterion to be located', () => {
    expect(criteriaCovered(covered)).toBe(true);
    expect(criteriaCovered(missing)).toBe(false);
  });

  it('prefers the most revised draft whose own audit covers the criteria', () => {
    expect(publishableDraftIndex([covered, covered, missing])).toBe(1);
    expect(publishableDraftIndex([covered, missing, covered])).toBe(2);
    expect(publishableDraftIndex([missing, missing, missing])).toBe(-1);
    expect(publishableDraftIndex([covered, undefined])).toBe(0);
  });
});

describe('locateReviewNotes', () => {
  const draft = {
    title: '缓存删除之后的读请求',
    objectives: ['说清删除缓存后仍可能读到旧值。'],
    steps: [
      {
        title: '写库后删缓存',
        body: '写入数据库成功后删除缓存。',
        narration: '先看订单写入后发生了什么。',
        diagram: {
          kind: 'mermaid' as const,
          code: 'flowchart TD\nA["写库"]\nB["删缓存"]\nA --> B',
          caption: '写库后再删除缓存。',
        },
      },
      {
        title: '旧值回填',
        body: '读请求可能把旧值写回缓存。',
        narration: '这次读取在删除之后回填。',
        check: {
          kind: 'short_answer' as const,
          prompt: '换成先删缓存再写库会怎样？',
          answer: '仍可能回填旧值。',
          explanation: '读请求可能在写库前读到旧值。',
        },
      },
    ],
    practice: [],
  };

  it('anchors notes to the quoted step, keeps lesson-level notes and withholds disputed practice', () => {
    expect(
      locateReviewNotes(draft, [
        { quote: '删缓存"]', instruction: '图中标签与正文一致。' },
        { quote: '把旧值写回缓存', instruction: '补充删除前已读到旧值的读请求。' },
        { quote: '缓存删除之后', instruction: '标题说清对象。' },
      ]),
    ).toEqual({
      practiceDisputed: false,
      notes: [
        { stepId: 'step-1', quote: '删缓存"]', instruction: '图中标签与正文一致。' },
        {
          stepId: 'step-2',
          quote: '把旧值写回缓存',
          instruction: '补充删除前已读到旧值的读请求。',
        },
        { quote: '缓存删除之后', instruction: '标题说清对象。' },
      ],
    });
    expect(
      locateReviewNotes(draft, [{ quote: '仍可能回填旧值', instruction: '参考答案缺少前提。' }]),
    ).toEqual({ practiceDisputed: true, notes: [] });
  });

  it('distinguishes a scoped text edit from a question quoting the same words', () => {
    const edit = {
      quote: '缓存',
      instruction: '措辞简化。',
      field: 'step-1.body',
      severity: 'polish',
    };
    expect(locateReviewNotes(draft, [edit]).practiceDisputed).toBe(false);
    const disputed = { ...edit, field: 'question-1.prompt', severity: 'critical' };
    expect(locateReviewNotes(draft, [disputed])).toEqual({ practiceDisputed: true, notes: [] });
    expect(locateReviewNotes(draft, [{ ...edit, field: undefined }]).practiceDisputed).toBe(true);
  });

  it('caps the number of published notes', () => {
    const edits = Array.from({ length: 10 }, (_, i) => ({
      quote: '删除缓存',
      instruction: '改' + i,
    }));
    expect(locateReviewNotes(draft, edits).notes).toHaveLength(8);
  });
});
