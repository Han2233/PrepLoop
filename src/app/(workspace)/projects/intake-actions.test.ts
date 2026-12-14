import { beforeEach, expect, it, vi } from 'vitest';
import { AppError } from '@/server/errors';
import { requireOwner } from '@/server/next/auth';
import { savePersonalDeepSeekKey } from '@/server/services/deepseek-keys';
import { beginIntake } from '@/server/services/project-intake';
import { launchPreparation, setPreparationKey } from './intake-actions';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/next/auth', () => ({ requireOwner: vi.fn() }));
vi.mock('@/server/services/deepseek-keys', () => ({ savePersonalDeepSeekKey: vi.fn() }));
vi.mock('@/server/services/project-intake', () => ({
  beginIntake: vi.fn(),
  retryIntake: vi.fn(),
}));

const id = '00000000-0000-4000-8000-000000000001';
const ctx = { ownerId: 'alice' } as Awaited<ReturnType<typeof requireOwner>>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireOwner).mockResolvedValue(ctx);
});

it('preserves the original submission while the user saves their own key', async () => {
  const launch = new FormData();
  const resume = new File(['sample document'], 'example.pdf');
  launch.set('goal', '练习后端与 AI 应用');
  launch.set('resume', resume);
  vi.mocked(beginIntake).mockRejectedValueOnce(new AppError('deepseek_key_required'));
  expect(await launchPreparation('alice', id, launch)).toMatchObject({ requiresKey: true });

  const credentials = new FormData();
  credentials.set('intent', 'save');
  credentials.set('apiKey', 'sample-value-for-test');
  expect(await setPreparationKey('alice', {}, credentials)).toHaveProperty('message');
  expect(savePersonalDeepSeekKey).toHaveBeenCalledWith(ctx, 'sample-value-for-test');

  expect(await launchPreparation('alice', id, launch)).toEqual({ projectId: id });
  expect(beginIntake).toHaveBeenLastCalledWith(ctx, id, {
    goal: '练习后端与 AI 应用',
    resume,
    jd: undefined,
  });
});

it('rejects a stale form after a tab switches to a different account', async () => {
  const form = new FormData();
  form.set('goal', '练习后端');
  form.set('intent', 'save');
  form.set('apiKey', 'sample-value-for-test');
  expect(await launchPreparation('bob', id, form)).toHaveProperty('error');
  expect(await setPreparationKey('bob', {}, form)).toHaveProperty('error');
  expect(beginIntake).not.toHaveBeenCalled();
  expect(savePersonalDeepSeekKey).not.toHaveBeenCalled();
});

it('honors the same request ID after a reload and checks its format', async () => {
  const retryId = '00000000-0000-4000-8000-000000000002';
  const form = new FormData();
  form.set('goal', '练习数据库');
  form.set('requestId', retryId);
  expect(await launchPreparation('alice', id, form)).toEqual({ projectId: retryId });
  expect(beginIntake).toHaveBeenCalledWith(
    ctx,
    retryId,
    expect.objectContaining({
      goal: '练习数据库',
    }),
  );
  vi.mocked(beginIntake).mockClear();
  form.set('requestId', '/another-project');
  expect(await launchPreparation('alice', id, form)).toHaveProperty('error');
  expect(beginIntake).not.toHaveBeenCalled();
});
