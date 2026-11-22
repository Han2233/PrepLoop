import type { PracticeItem } from '@/lib/lesson';

// Only send a solution across the client boundary after submission or deliberate reveal.
export function presentQuestion(item: PracticeItem, reveal: boolean) {
  const statement =
    item.kind === 'single_choice'
      ? { kind: item.kind, prompt: item.prompt, options: item.options }
      : { kind: item.kind, prompt: item.prompt };
  const solution = reveal ? { answer: item.answer, explanation: item.explanation } : undefined;
  return { ...statement, solution };
}

export type PresentedQuestion = ReturnType<typeof presentQuestion>;
