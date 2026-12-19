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
