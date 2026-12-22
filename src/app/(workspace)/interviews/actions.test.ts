import { expect, it, vi } from 'vitest';
import { redirect } from 'next/navigation';
import { AppError } from '@/server/errors';
import { startInterview } from '@/server/services/interviews';
import { begin, beginQuick, beginSession } from './actions';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(url);
  }),
  notFound: vi.fn(),
}));
vi.mock('@/server/next/auth', () => ({ requireOwner: vi.fn() }));
vi.mock('@/server/services/interviews', () => ({ startInterview: vi.fn() }));
vi.mock('@/server/services/reviews', () => ({ retryReview: vi.fn() }));
vi.mock('@/server/services/retakes', () => ({ startRetake: vi.fn() }));

it('shows a useful notice when a legacy role cannot start a new interview', async () => {
  const project = '00000000-0000-4000-8000-000000000001';
  const interview = '00000000-0000-4000-8000-000000000002';
  const href = '/projects/' + project + '/interviews?notice=internet-role';
  vi.mocked(startInterview).mockRejectedValue(new AppError('internet_role_required'));
  const form = new FormData();
  form.set('round', 'combined');

  await expect(begin(project, interview)).rejects.toThrow(href);
  await expect(beginQuick(project, interview)).rejects.toThrow(href);
  await expect(beginSession(project, interview, form)).rejects.toThrow(href);
  expect(redirect).toHaveBeenCalledTimes(3);
});
