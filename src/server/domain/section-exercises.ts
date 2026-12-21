type Exercise = {
  title: string;
  exercise: string;
  criteria: readonly string[];
  duty?: string;
};

function normalize(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{Z}\s]/gu, '');
}

function signature(exercise: Exercise) {
  const criteria = exercise.criteria.map(normalize).sort();
  return {
    question: normalize(exercise.exercise),
    numericVariant: normalize(
      exercise.exercise.normalize('NFKC').replace(/\d+(?:[.,]\d+)*/gu, '◇'),
    ),
    criteria: criteria.join('\n'),
    detailedCriteria: new Set(criteria.filter((line) => line.length >= 8)).size >= 2,
    duty: normalize(exercise.duty ?? ''),
  };
}

/** Preserve published questions and avoid repeating their answerable judgment. */
export function uniqueExercises<T extends Exercise>(
  existing: readonly Exercise[],
  incoming: readonly T[],
): T[] {
  const seen = existing.map(signature);
  return incoming.filter((exercise) => {
    const candidate = signature(exercise);
    const duplicate = seen.some(
      (previous) =>
        candidate.question === previous.question ||
        (candidate.criteria === previous.criteria &&
          (candidate.numericVariant === previous.numericVariant ||
            (candidate.detailedCriteria &&
              candidate.duty !== '' &&
              candidate.duty === previous.duty))),
    );
    if (duplicate) return false;
    seen.push(candidate);
    return true;
  });
}

type Section = {
  status: 'pending' | 'running' | 'ready' | 'failed';
  requested: boolean;
  priority: 'core' | 'extra';
};

export function nextSection(items: readonly Section[], counts: readonly number[]): number {
  const running = items.findIndex(({ status }) => status === 'running');
  if (running !== -1) return running;

  const pending = (predicate: (item: Section, index: number) => boolean) =>
    items.findIndex((item, index) => item.status === 'pending' && predicate(item, index));

  const requested = pending(({ requested }) => requested);
  if (requested !== -1) return requested;
  const emptyCore = pending(({ priority }, index) => priority === 'core' && !counts[index]);
  if (emptyCore !== -1) return emptyCore;
  const core = pending(({ priority }) => priority === 'core');
  return core !== -1 ? core : pending(() => true);
}
