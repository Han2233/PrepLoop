import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { InterviewSettingsForm, hasUnsavedInterviewSettings } from './settings-form';

const initial = { mainQuestionCount: 3, maxFollowUps: 2 };

it('keeps the start action separate from saving and shows the estimate first', () => {
  const html = renderToStaticMarkup(
    <InterviewSettingsForm
      initial={initial}
      action={async () => ({})}
      start={{ label: '开始面试', action: async () => {} }}
    />,
  );
  expect(html).toContain('3 道主问题 · 每题最多追问 2 次 · 约 9–15 分钟');
  expect(html.indexOf('约 9–15 分钟')).toBeLessThan(html.indexOf('开始面试'));
  expect(html.match(/<form /g)).toHaveLength(2);
});

it('requires saving a change to either setting before starting', () => {
  expect(hasUnsavedInterviewSettings(initial, initial)).toBe(false);
  expect(hasUnsavedInterviewSettings({ ...initial, mainQuestionCount: 1 }, initial)).toBe(true);
  expect(hasUnsavedInterviewSettings({ ...initial, maxFollowUps: 0 }, initial)).toBe(true);
});

it('shows the available questions for this interview without changing the saved preference', () => {
  const html = renderToStaticMarkup(
    <InterviewSettingsForm
      initial={{ ...initial, mainQuestionCount: 10 }}
      availableTopics={6}
      action={async () => ({})}
      start={{ label: '开始面试', action: async () => {} }}
    />,
  );
  expect(html).toContain('本场 6 道主问题 · 最多回答 18 次 · 约 18–30 分钟');
  expect(html).toContain('<option value="10" selected="">10 道</option>');
});

it('shows the settings but withholds the start action when no topics are ready', () => {
  const html = renderToStaticMarkup(
    <InterviewSettingsForm initial={initial} availableTopics={0} action={async () => ({})} />,
  );
  expect(html).not.toContain('0 道主问题');
  expect(html).not.toContain('开始面试');
});

it('offers an optional session setup with role and time while keeping saved question preferences', () => {
  const html = renderToStaticMarkup(
    <InterviewSettingsForm
      initial={{ ...initial, mainQuestionCount: 10 }}
      availableTopics={6}
      sessionAreas={[{ areaId: 'practice1', title: '判断依据', count: 6 }]}
      action={async () => ({})}
      start={{ label: '开始面试', action: async () => {} }}
    />,
  );
  expect(html).toContain('HR 初面');
  expect(html).toContain('业务主管面');
  expect(html).toContain('按保存题量');
  expect(html).toContain('30 分钟');
  expect(html).toContain('本场 6 道主问题 · 最多回答 18 次');
  expect(html).toContain('<option value="10" selected="">10 道</option>');
  expect(html.indexOf('预计用时')).toBe(-1);
  expect(html.match(/<form /g)).toHaveLength(2);
});

it('offers an intent for a returning candidate without a second start form', () => {
  const html = renderToStaticMarkup(
    <InterviewSettingsForm
      initial={initial}
      sessionAreas={[{ areaId: 'studio', title: '场地协调', count: 3 }]}
      returning
      action={async () => ({})}
      start={{ label: '开始面试', action: async () => {} }}
    />,
  );
  expect(html).toContain('name="intent"');
  expect(html).toContain('拓展新场景');
  expect(html).toContain('复练薄弱点');
  expect(html.match(/<form /g)).toHaveLength(2);
});

it('only offers paid advance checks as an unchecked per-session choice', () => {
  const setup = (allowAdvanceReview?: boolean) =>
    renderToStaticMarkup(
      <InterviewSettingsForm
        initial={initial}
        action={async () => ({})}
        start={{ label: '开始面试', action: async () => {} }}
        sessionAreas={[{ areaId: 'practice1', title: '判断依据', count: 3 }]}
        allowAdvanceReview={allowAdvanceReview}
      />,
    );
  expect(setup()).not.toContain('name="advanceReview"');
  const offered = setup(true);
  expect(offered).toContain('name="advanceReview"');
  expect(offered).not.toMatch(/<input[^>]*checked/);
  expect(offered).toContain('中途退出也可能计费');
});
