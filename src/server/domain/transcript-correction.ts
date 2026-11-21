import type { EditRow } from '../../lib/transcript-correction';

type Source = {
  speakerLabel: string | null;
  timingPrecision: string;
  startMs: number | null;
  endMs: number | null;
};
type Group = { parent: number | null; followUpIndex: number; question: number[]; answer: number[] };

export class CorrectionError extends Error {}

/** Row references are ordinal positions in the immutable base version. */
export function compileCorrection(base: Source[], rows: EditRow[]) {
  const groups: Group[] = [];
  let main: number | null = null;
  let followUpIndex = 0;
  const speech = rows.map((row, i) => {
    const previous = rows[i - 1],
      next = rows[i + 1];
    const invalid = (message: string): never => {
      throw new CorrectionError('第 ' + (i + 1) + ' 段：' + message);
    };
    if (
      row.from > row.to ||
      row.to > base.length ||
      (previous
        ? row.from < previous.from || row.to < previous.to || row.from > previous.to + 1
        : row.from !== 1) ||
      (!next && row.to !== base.length)
    )
      invalid('发言顺序或来源有变化，请重新打开校对页。');

    if (row.part !== 'outside') {
      const answering = row.part === 'answer';
      if (row.role !== (answering ? 'candidate' : 'interviewer'))
        invalid(answering ? '请将回答者设为候选人。' : '请将提问者设为面试官。');
      if (row.part === 'main' || row.part === 'follow_up') {
        if (row.part === 'main') {
          main = groups.length;
          followUpIndex = 0;
        } else if (main === null) invalid('追问前需要有一道主问题。');
        else followUpIndex++;
        groups.push({
          parent: row.part === 'main' ? null : main,
          followUpIndex,
          question: [i],
          answer: [],
        });
      } else {
        const group = groups.at(-1);
        if (!group) throw new CorrectionError('第 ' + (i + 1) + ' 段之前需要先标出一道主问题。');
        if (!answering && group.answer.length) invalid('这道题已有回答，请选择新主问题或新追问。');
        (answering ? group.answer : group.question).push(i);
      }
    }

    const sources = base.slice(row.from - 1, row.to);
    const first = sources[0]!;
    const timed = sources.every(
      (u) =>
        u.timingPrecision !== 'none' &&
        u.startMs !== null &&
        u.endMs !== null &&
        u.endMs > u.startMs,
    );
    const shared = (previous && previous.to >= row.from) || (next && next.from <= row.to);
    return {
      seq: i + 1,
      speakerRole: row.role,
      text: row.text,
      speakerLabel: sources.every((u) => u.speakerLabel === first.speakerLabel)
        ? first.speakerLabel
        : null,
      timingPrecision: !timed
        ? 'none'
        : sources.length > 1 || shared
          ? 'chunk'
          : first.timingPrecision,
      startMs: timed ? sources.reduce((v, u) => Math.min(v, u.startMs!), Infinity) : null,
      endMs: timed ? sources.reduce((v, u) => Math.max(v, u.endMs!), 0) : null,
    };
  });
  if (!groups.some((g) => g.answer.length))
    throw new CorrectionError('请至少标出一道主问题和候选人对它或其追问的回答。');
  return { speech, groups };
}
