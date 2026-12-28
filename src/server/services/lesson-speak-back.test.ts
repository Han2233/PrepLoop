import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import { users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { createV2LessonHandler } from './lesson-job';
import { gradeLessonSpeakBack } from './lesson-speak-back';
import { lessonJobType, requestLesson } from './lessons';
import { createProject } from './projects';

databaseTest(
  'grades owner speak-back against v2 keySignals and enforces strict cross-user 404 isolation',
  async ({ db }) => {
    const [owner, other] = await db
      .insert(users)
      .values(
        ['sb-owner', 'sb-outsider'].map((name) => ({
          email: name + '@example.test',
          displayName: name,
        })),
      )
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! };
    const outsider = { db, ...other! };

    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '后端实战',
      roleId: 'backend',
    });
    const source = { kind: 'skill', skillId: 'backend.cache.invalidation' } as const;
    const lessonId = await requestLesson(ctx, projectId, source);
    const adapter = createModelAdapter(new FakeLLM(), 'fake');

    await runNextJob(
      db,
      'sb-worker',
      registerJobHandlers([
        [
          lessonJobType,
          createV2LessonHandler(adapter.generateStructured, { format: 'interactive' }),
        ],
      ]),
    );

    const grade = await gradeLessonSpeakBack(
      ctx,
      lessonId,
      '先给结论并说明高并发与 QPS 峰值下的瓶颈定位、限流与降级策略，以及边界条件和回滚方案。',
      adapter.generateStructured,
    );
    expect(grade.hitSignals.length).toBeGreaterThanOrEqual(1);
    expect(grade.polishTip.length).toBeGreaterThan(0);

    // Strict cross-user isolation: another user must get not_found (404), never 403 or data leak.
    await expect(
      gradeLessonSpeakBack(
        outsider,
        lessonId,
        '这是一段尝试访问他人课程的口述回答。',
        adapter.generateStructured,
      ),
    ).rejects.toMatchObject({ code: 'not_found' });

    // Validation & malformed id checks.
    await expect(
      gradeLessonSpeakBack(ctx, 'not-a-uuid', '足够长的口述回答内容。', adapter.generateStructured),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      gradeLessonSpeakBack(ctx, lessonId, '太短', adapter.generateStructured),
    ).rejects.toMatchObject({ code: 'validation' });
  },
);
