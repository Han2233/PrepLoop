import { expect, it } from 'vitest';
import { needsStatistics, auditReading, effectiveSeverity } from './audit-scope';

it('keeps possible metrics while excluding unambiguous names for entities', () => {
  for (const s of [
    '给支付流水P1办理退款。',
    '工单 P2 还有一条补充。',
    '样本编号 P11 和编号 P12。',
    '用户ID P20',
    '方案 P5 先上线。',
  ])
    expect(needsStatistics([s]), s).toBe(false);
  for (const s of [
    'P99 延迟',
    'P1',
    '平均转化率',
    'P1 和 P90',
    '工单 P2 的平均处理时长',
    '流程 P1 分位数',
    'SLA 99%',
    '订单 P2 的延迟为 P95',
    'p0.5 时延',
  ])
    expect(needsStatistics([s]), s).toBe(true);
});
it('keeps stable sentence references without duplicating the prose', () => {
  const source = '看看这句。再看第二句！';
  const read = auditReading(
    new Map([
      ['step-2.body', source],
      ['step-2.caption', '图中为假设值。'],
    ]),
  );
  expect(read['step-2.body/2']).toBe('再看第二句！');
  expect(read['step-2.caption/1']).toBe('图中为假设值。');
});
it('never treats a change to an action or a hard check as optional polish', () => {
  expect(
    effectiveSeverity(
      { quote: '原文', instruction: '缺少核验权限的条件', severity: 'polish' },
      false,
    ),
  ).toBe('critical');
  expect(
    effectiveSeverity({ quote: '原文', instruction: '用更自然的语气', severity: 'polish' }, true),
  ).toBe('critical');
  expect(
    effectiveSeverity({ quote: '原文', instruction: '用更自然的语气', severity: 'polish' }, false),
  ).toBe('polish');
  expect(effectiveSeverity({ quote: '原文', instruction: '无法确认' }, false)).toBe('critical');
});

it('recognizes references to a declared identifier in prose and visual labels across the lesson', () => {
  for (const id of ['P7', 'P63', 'P99']) {
    const fields = [
      '请先打开编号“' + id + '”。',
      '分布式编辑使用' + id + '加版本名定位文档。',
      '将' + id + '移入新分组。' + id + '的作者会收到通知。',
      JSON.stringify({ label: '再次选择' + id, description: id + ':草稿' }),
    ];
    expect(needsStatistics(fields)).toBe(false);
    expect(needsStatistics(fields.toReversed())).toBe(false);
    expect(needsStatistics(fields.slice(1))).toBe(true);
  }
  expect(needsStatistics(['流水号 P8', '记录 P8 已归档。'])).toBe(false);
});

it('does not extend an identifier exemption to uncertain values, distributions or metrics', () => {
  const fields = ['批次 P12 已关闭。', 'P12 的说明保留。'];
  expect(needsStatistics(fields)).toBe(false);
  for (const line of [
    'P12',
    'P10 的说明保留。',
    'P12 为 8',
    'P12=42',
    'P12 的值',
    '监控 P12',
    '查看 P12 延迟',
    '响应时长 P12',
    '响应延迟为 10 ms',
    '操作耗时 12 毫秒',
    'P12: 9ms',
    'P12 分位数',
    '订阅比例',
    '评分分布',
    '平均阅读时间',
  ])
    expect(needsStatistics([...fields, line]), line).toBe(true);
});

it('keeps a style-only suggestion stable when it restates what must stay unchanged', () => {
  for (const instruction of ['精简措辞，所有条件不变。', '精简措辞，意思不变。']) {
    expect(effectiveSeverity({ quote: '原文', instruction, severity: 'polish' }, false)).toBe(
      'polish',
    );
  }
  expect(
    effectiveSeverity(
      { quote: '原文', instruction: '精简措辞，所有条件不变，但缺少依据。', severity: 'polish' },
      false,
    ),
  ).toBe('critical');
});

it('rejects hidden changes to quantities and obligations even with a stylistic label', () => {
  for (const instruction of [
    '润色一下，把可以改为必须。',
    '调整措辞，让人数变成120人。',
    '精简措辞，删除审批要求。',
  ]) {
    expect(
      effectiveSeverity({ severity: 'polish', impact: 'style', quote: '例句', instruction }, false),
    ).not.toBe('polish');
  }
});
