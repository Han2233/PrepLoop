import { renderToStaticMarkup } from 'react-dom/server';
import type * as navigation from 'next/navigation';
import { expect, it, vi } from 'vitest';
import {
  answerDraft,
  AnswerForm,
  EndConfirmation,
  isSubmitShortcut,
  PauseInterview,
} from './answer-form';
import { recordingAtRisk } from './voice-answer';

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof navigation>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

function confirmEnd(
  draft: 'none' | 'ready' | 'voice' | 'other',
  hasAnswers = true,
  assisted = false,
) {
  return renderToStaticMarkup(
    <EndConfirmation
      action={async () => {}}
      hasAnswers={hasAnswers}
      assisted={assisted}
      draft={draft}
      onCancel={() => {}}
    />,
  );
}
it('offers to submit a typed or transcribed draft with the last answer before ending', () => {
  for (const submitted of [true, false]) {
    const html = confirmEnd('ready', submitted);
    expect(html).toContain('这段回答还没提交');
    expect(html).toContain('提交并结束');
    expect(html).toContain('form="current-answer"');
    expect(html).toContain('name="finish"');
    expect(html).not.toContain('放弃这段回答');
  }
});
it('never submits an unfinished recording or a hidden draft from the other input mode', () => {
  expect(confirmEnd('voice')).toContain('录音');
  expect(confirmEnd('other')).toContain('切回');
  expect(confirmEnd('voice')).not.toContain('提交并结束');
  expect(confirmEnd('none', false)).toContain('未作答');
  expect(confirmEnd('none')).toContain('已提交');
});

it('blocks accidental departures while the microphone or unsaved upload is active', () => {
  for (const phase of ['requesting', 'recording', 'uploading'] as const)
    expect(recordingAtRisk(phase, false)).toBe(true);
  expect(recordingAtRisk('error', true)).toBe(true);
  expect(recordingAtRisk('error', false)).toBe(false);
  expect(recordingAtRisk('pending', false)).toBe(false);
  expect(recordingAtRisk('ready', false)).toBe(false);
  const paused = renderToStaticMarkup(<PauseInterview projectId="project" atRisk />);
  expect(paused).toContain('disabled');
  expect(paused).not.toContain('href=');
  expect(paused).toContain('保存录音');
  const resumable = renderToStaticMarkup(<PauseInterview projectId="project" atRisk={false} />);
  expect(resumable).toContain('href="/projects/project"');
});

it('describes the practice record without promising a review after hints', () => {
  expect(confirmEnd('ready', false, true)).toContain('不生成复盘');
  expect(confirmEnd('ready', false, true)).not.toContain('复盘里就能看到');
  expect(confirmEnd('none', true, true)).not.toContain('自动生成复盘');
});

it('gives precedence to a draft in the other input before permitting submission', () => {
  expect(answerDraft(true, true, true, 'ready')).toBe('other');
  expect(answerDraft(false, true, true, 'idle')).toBe('other');
  expect(answerDraft(false, true, false, 'idle')).toBe('ready');
  expect(answerDraft(true, false, true, 'working')).toBe('voice');
  expect(answerDraft(true, false, true, 'ready')).toBe('ready');
  expect(confirmEnd('other')).not.toContain('提交并结束');
  expect(confirmEnd('other')).not.toContain('确认结束');
});

it('offers a 1-click clear-other-draft escape in EndConfirmation and supports Cmd/Ctrl+Enter submission', () => {
  const html = renderToStaticMarkup(
    <EndConfirmation
      action={async () => {}}
      hasAnswers
      draft="other"
      onClearOtherDraft={() => {}}
      onCancel={() => {}}
    />,
  );
  expect(html).toContain('清空另一草稿');

  expect(isSubmitShortcut({ key: 'Enter', metaKey: true, ctrlKey: false })).toBe(true);
  expect(isSubmitShortcut({ key: 'Enter', metaKey: false, ctrlKey: true })).toBe(true);
  expect(isSubmitShortcut({ key: 'Enter', metaKey: false, ctrlKey: false })).toBe(false);
  expect(isSubmitShortcut({ key: 'Enter', metaKey: true, ctrlKey: false, isComposing: true })).toBe(
    false,
  );

  const formHtml = renderToStaticMarkup(
    <AnswerForm
      action={async () => ''}
      draftKey="test-draft"
      target={{ projectId: 'p1', interviewId: 'i1', seq: 1 }}
      onCapture={() => {}}
      onSubmitAnswer={() => {}}
      end={async () => {}}
      hasAnswers={false}
      skip={async () => ''}
    />,
  );
  expect(formHtml).toContain('提交回答');
  expect(formHtml).toContain('⌘/Ctrl + Enter 提交');
  expect(formHtml).toContain('跳过');
});
