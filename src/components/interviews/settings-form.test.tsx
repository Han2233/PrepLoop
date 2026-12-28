import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { InterviewSettingsForm, hasUnsavedInterviewSettings } from './settings-form';

const initial = { mainQuestionCount: 3, maxFollowUps: 2 };

it('renders a single unified form with inline steppers and estimate before starting', () => {
  const html = renderToStaticMarkup(
    <InterviewSettingsForm
      initial={initial}
      action={async () => ({})}
      start={{ label: '开始面试', action: async () => {} }}
    />,
  );
  expect(html).toContain('3 道主问题 · 每题最多追问 2 次 · 约 9–15 分钟');
  expect(html.indexOf('约 9–15 分钟')).toBeLessThan(html.indexOf('开始面试'));
  expect(html.match(/<form /g)).toHaveLength(1);
  expect(html).not.toContain('<select');
});

it('tracks unsaved changes to either question count or follow-up limit', () => {
  expect(hasUnsavedInterviewSettings(initial, initial)).toBe(false);
  expect(hasUnsavedInterviewSettings({ ...initial, mainQuestionCount: 1 }, initial)).toBe(true);
  expect(hasUnsavedInterviewSettings({ ...initial, maxFollowUps: 0 }, initial)).toBe(true);
});

it('shows the available questions for this interview without mutating the saved preference', () => {
  const html = renderToStaticMarkup(
    <InterviewSettingsForm
      initial={{ ...initial, mainQuestionCount: 10 }}
      availableTopics={6}
      action={async () => ({})}
      start={{ label: '开始面试', action: async () => {} }}
    />,
  );
  expect(html).toContain('本场 6 道主问题 · 最多回答 18 次 · 约 18–30 分钟');
  expect(html).toContain('name="mainQuestionCount" value="10"');
});

it('shows account settings steppers without start action when no topics are ready', () => {
  const html = renderToStaticMarkup(
    <InterviewSettingsForm initial={initial} availableTopics={0} action={async () => ({})} />,
  );
  expect(html).not.toContain('0 道主问题');
  expect(html).not.toContain('开始面试');
  expect(html).toContain('保存设置');
});

it('renders modern pill groups for interview mode, duration, and interviewer pressure in one form', () => {
  const html = renderToStaticMarkup(
    <InterviewSettingsForm
      initial={{ ...initial, mainQuestionCount: 10 }}
      availableTopics={6}
      sessionAreas={[{ areaId: 'practice1', title: '判断依据', count: 6 }]}
      action={async () => ({})}
      start={{ label: '开始面试', action: async () => {} }}
    />,
  );
  for (const label of [
    '综合面',
    '简历项目深挖',
    '专业技术面',
    '业务主管面',
    'HR 初面',
    '5 分钟',
    '15 分钟',
    '30 分钟',
    '45 分钟',
    '自定义题量',
    '温和引导',
    '标准大厂',
    '压力深挖',
  ]) {
    expect(html).toContain(label);
  }
  expect(html).toContain('name="round" value="combined"');
  expect(html).toContain('name="minutes" value=""');
  expect(html).toContain('name="durationMinutes" value=""');
  expect(html).toContain('name="pressure" value="standard"');
  expect(html).toContain('本场 6 道主问题 · 最多回答 18 次');
  expect(html).not.toContain('<select');
  expect(html.match(/<form /g)).toHaveLength(1);
});

it('offers intent pills for returning candidates without creating a second form', () => {
  const html = renderToStaticMarkup(
    <InterviewSettingsForm
      initial={initial}
      sessionAreas={[{ areaId: 'studio', title: '场地协调', count: 3 }]}
      returning
      action={async () => ({})}
      start={{ label: '开始面试', action: async () => {} }}
    />,
  );
  expect(html).toContain('name="intent" value="expand"');
  expect(html).toContain('拓展新场景');
  expect(html).toContain('复练薄弱点');
  expect(html.match(/<form /g)).toHaveLength(1);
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

it('pre-selects project_deep_dive when initialRound is passed from the lobby query param', () => {
  const html = renderToStaticMarkup(
    <InterviewSettingsForm
      initial={initial}
      initialRound="project_deep_dive"
      availableTopics={4}
      sessionAreas={[{ areaId: 'projects', title: '项目深挖', count: 4 }]}
      action={async () => ({})}
      start={{ label: '开始面试', action: async () => {} }}
    />,
  );
  expect(html).toContain('name="round" value="project_deep_dive"');
  expect(html).toMatch(/aria-pressed="true"[^>]*>简历项目深挖<\/button>/);
});
