import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { EndConfirmation, PauseInterview } from './answer-form';
import { recordingAtRisk } from './voice-answer';

function confirmEnd(draft: 'none' | 'ready' | 'voice' | 'other', hasAnswers = true) {
  return renderToStaticMarkup(
    <EndConfirmation
      action={async () => {}}
      hasAnswers={hasAnswers}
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
    expect(html).toContain('放弃这段回答');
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
