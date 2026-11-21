import {
  questionName,
  type ReportQuestion,
  type ReportSpeech,
  type SpeechRange,
} from './review-detail';
import { timeLabel } from './transcript-correction';

export type { SpeechRange } from './review-detail';

export function speechRange(
  precision: string,
  startMs: number | null,
  endMs: number | null,
): SpeechRange | null {
  if (
    (precision !== 'segment' && precision !== 'chunk') ||
    startMs === null ||
    endMs === null ||
    !Number.isSafeInteger(startMs) ||
    !Number.isSafeInteger(endMs) ||
    startMs < 0 ||
    endMs <= startMs
  )
    return null;
  return { startMs, endMs, precision };
}
export function rangeLabel(range: SpeechRange) {
  function stamp(ms: number) {
    const fraction = String(ms % 1000)
      .padStart(3, '0')
      .replace(/0+$/, '');
    return timeLabel(ms) + (fraction ? '.' + fraction : '');
  }
  return (
    stamp(range.startMs) +
    '–' +
    stamp(range.endMs) +
    (range.precision === 'chunk' ? ' · 分块范围' : '')
  );
}

export function evidenceAudioLabel(speech: ReportSpeech | undefined, hasRecording: boolean) {
  if (speech?.range) return rangeLabel(speech.range);
  if (speech?.audioId) return '整段回答';
  return hasRecording ? '仅文字定位' : undefined;
}

export function speechAt(speech: ReportSpeech[], ms: number | null) {
  if (ms === null) return [];
  return speech.filter((u) => u.range && u.range.startMs <= ms && ms < u.range.endMs);
}
export function questionRange(question: ReportQuestion, byId: Map<string, ReportSpeech>) {
  for (const id of [...question.questionIds, ...question.answerIds]) {
    const range = byId.get(id)?.range;
    if (range) return range;
  }
}
export type AudioMark = { fragment: string; label: string; title: string; range: SpeechRange };
export function audioMarks(questions: ReportQuestion[], byId: Map<string, ReportSpeech>) {
  const topics: AudioMark[] = [],
    feedback: AudioMark[] = [];
  for (const q of questions) {
    const range = questionRange(q, byId);
    if (range)
      topics.push({
        fragment: 'q-' + q.id,
        label: q.followUp ? q.main + '.' + q.followUp : 'Q' + q.main,
        title: questionName(q),
        range,
      });
    for (const f of q.findings) {
      if (f.verdict !== 'keep' && f.verdict !== 'revise') continue;
      f.evidence.forEach((span, i) => {
        const range = byId.get(span.utteranceId)?.range;
        if (range)
          feedback.push({
            fragment: 'f-' + f.id + (i ? '/' + i : ''),
            label: '',
            title: questionName(q) + ' · ' + f.claim + ' · ' + span.quote,
            range,
          });
      });
    }
  }
  return { topics, feedback };
}

/** Separate nearby targets vertically while keeping their range on the same time scale. */
export function placeMarks(marks: AudioMark[], duration: number, width: number, target: number) {
  const ends: number[] = [];
  return marks
    .filter((m) => m.range.startMs < duration)
    .sort((a, b) => a.range.startMs - b.range.startMs)
    .map((mark) => {
      const left = Math.max(0, Math.min(width - target, (width * mark.range.startMs) / duration));
      const end = Math.min(
        width,
        Math.max(left + target, (width * Math.min(duration, mark.range.endMs)) / duration),
      );
      let lane = ends.findIndex((e) => e + 3 <= left);
      if (lane === -1) lane = ends.length;
      ends[lane] = end;
      return { mark, lane, left };
    });
}
