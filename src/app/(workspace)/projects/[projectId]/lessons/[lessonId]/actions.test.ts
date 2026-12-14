import type * as LessonProgress from '@/server/services/lesson-progress';
import { expect, it, vi } from 'vitest';
import { AppError } from '@/server/errors';
import { requireOwner } from '@/server/next/auth';
import { recordLessonProgress } from '@/server/services/lesson-progress';
import { progressAction } from './actions';

vi.mock('@/server/next/auth', () => ({ requireOwner: vi.fn() }));
vi.mock('@/server/services/lesson-progress', async (original) => ({
  ...(await original<typeof LessonProgress>()),
  recordLessonProgress: vi.fn(),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const target = {
  projectId: '00000000-0000-4000-8000-000000000001',
  lessonId: '00000000-0000-4000-8000-000000000002',
};

it('saves the position for the signed-in owner and never for malformed input', async () => {
  const ctx = { ownerId: 'owner' } as Awaited<ReturnType<typeof requireOwner>>;
  vi.mocked(requireOwner).mockResolvedValue(ctx);
  expect(await progressAction(target, 'step-2')).toEqual({ saved: true });
  expect(recordLessonProgress).toHaveBeenCalledWith(ctx, target, 'step-2');

  vi.mocked(recordLessonProgress).mockClear();
  expect(await progressAction({ ...target, lessonId: 'x' }, 'step-2')).toHaveProperty('error');
  expect(await progressAction(target, '')).toHaveProperty('error');
  expect(recordLessonProgress).not.toHaveBeenCalled();

  // A lesson the learner cannot see reports "not found" without throwing into the classroom.
  vi.mocked(recordLessonProgress).mockRejectedValueOnce(new AppError('not_found'));
  expect(await progressAction(target, 'step-1')).toHaveProperty('error');
});
