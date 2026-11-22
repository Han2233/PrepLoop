import { expect, it } from 'vitest';
import { currentLessonAuditSchema, lessonAuditSchema } from './schema';
import { deliveryReviewSchema, deliveryReviewIssues } from './delivery-review';

const fields = new Map([
  ['step-1.body', '预约邮件、现场登记任有一种即可领证，但两者都要核对姓名。'],
  ['step-1.narration', '先核对姓名，再看凭条。凭条就是登记时交给来访者的纸条。'],
  ['step-2.caption', '缺任意一种都不能领证。'],
  ['step-2.narration', '登记时交给来访者的纸条可以在窗口出示。'],
]);
const condition = {
  basis: { field: 'step-1.body', quote: '预约邮件、现场登记任有一种即可领证' },
  restatement: { field: 'step-2.caption', quote: '缺任意一种都不能领证' },
  case: '姓名已核对，有预约邮件，没有现场登记。',
  action: '发证',
  fromBasis: 'allow',
  fromRestatement: 'hold',
} as const;
const spoken = { term: '凭条', gloss: '登记时交给来访者的纸条' };
const review = { condition, spoken };
const edit = { quote: '缺任意一种都不能领证', instruction: '说明同一项凭据可由两种方式之一提供。' };

it('requires a cited edit when the same case changes outcome across teaching surfaces', () => {
  expect(deliveryReviewIssues(review, fields, new Map(), [])).not.toEqual([]);
  expect(deliveryReviewIssues(review, fields, new Map(), [edit])).toEqual([]);
  expect(
    deliveryReviewIssues(review, fields, new Map(), [{ ...edit, quote: '先核对姓名' }]),
  ).not.toEqual([]);
  expect(
    deliveryReviewIssues(
      { ...review, condition: { ...condition, restatement: condition.basis } },
      fields,
      new Map(),
      [edit],
    ),
  ).not.toEqual([]);
  expect(
    deliveryReviewIssues(
      { ...review, condition: { ...condition, basis: { field: 'exercise', quote: '只需邮件' } } },
      fields,
      new Map([['exercise', '只需邮件']]),
      [edit],
    ),
  ).toEqual([]);
  expect(
    deliveryReviewIssues(
      {
        ...review,
        condition: {
          ...condition,
          restatement: { field: 'step-2.caption', quote: '编出来的原话' },
        },
      },
      fields,
      new Map(),
      [edit],
    ),
  ).not.toEqual([]);
});
it('checks the first spoken use without borrowing a later definition or requiring a jargon example', () => {
  const noCondition = { condition: null, spoken };
  expect(deliveryReviewIssues(noCondition, fields, new Map(), [])).toEqual([]);
  const late = new Map(fields).set(
    'step-1.narration',
    '先看凭条。大厅正在开门。去把灯打开。凭条就是登记时交给来访者的纸条。',
  );
  expect(deliveryReviewIssues(noCondition, late, new Map(), [])).not.toEqual([]);
  expect(
    deliveryReviewIssues(
      { ...noCondition, spoken: { ...spoken, gloss: '可以在窗口出示' } },
      fields,
      new Map(),
      [],
    ),
  ).not.toEqual([]);
  expect(
    deliveryReviewIssues(
      { ...noCondition, spoken: { ...spoken, gloss: null } },
      fields,
      new Map(),
      [edit],
    ),
  ).not.toEqual([]);
  expect(
    deliveryReviewIssues(
      { ...noCondition, spoken: { ...spoken, gloss: null } },
      fields,
      new Map(),
      [{ ...edit, quote: '再看凭条' }],
    ),
  ).toEqual([]);
  expect(deliveryReviewIssues({ condition: null, spoken: null }, fields, new Map(), [])).toEqual(
    [],
  );
  const spanning = { term: '凭条。凭条', gloss: null };
  expect(
    deliveryReviewIssues({ condition: null, spoken: spanning }, fields, new Map(), [
      { ...edit, quote: spanning.term },
    ]),
  ).not.toEqual([]);
  expect(deliveryReviewSchema.safeParse({}).success).toBe(false);
});

it('reads audits saved before delivery reviews while requiring a decision on both checks for newly generated audits', () => {
  const old = { checks: [], edits: [], timeCheck: null };
  expect(lessonAuditSchema.safeParse(old).success).toBe(true);
  expect(currentLessonAuditSchema.safeParse(old).success).toBe(false);
  expect(
    currentLessonAuditSchema.safeParse({
      ...old,
      delivery: { condition: null, spoken: null },
      reading: { opening: [], comparison: null },
    }).success,
  ).toBe(true);
});
