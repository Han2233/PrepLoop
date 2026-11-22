import { expect } from 'vitest';
import { defaultInterviewSettings } from '../../lib/interviews';
import { defaultNarration } from '../../lib/narration';
import { users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import {
  getInterviewSettings,
  getLessonPracticePreference,
  getNarrationSettings,
  saveInterviewSettings,
  saveLessonPracticePreference,
  saveNarrationSettings,
} from './account';

databaseTest(
  'remembers lesson practice per learner and preserves their other settings',
  async ({ db }) => {
    const owners = await db
      .insert(users)
      .values(
        ['reader', 'visitor'].map((name) => ({ email: name + '@example.test', displayName: name })),
      )
      .returning({ ownerId: users.id });
    const reader = { db, ...owners[0]! };
    const visitor = { db, ...owners[1]! };
    expect(await getLessonPracticePreference(reader)).toBe(false);
    await saveInterviewSettings(reader, { mainQuestionCount: 6, maxFollowUps: 1 });
    expect(await getLessonPracticePreference(reader)).toBe(false);
    await saveLessonPracticePreference(reader, true);
    await saveNarrationSettings(reader, { ...defaultNarration, autoRead: true });
    expect(await getLessonPracticePreference(reader)).toBe(true);
    expect(await getLessonPracticePreference(visitor)).toBe(false);
    await saveLessonPracticePreference(reader, false);
    expect(await getLessonPracticePreference(reader)).toBe(false);
    expect(await getInterviewSettings(reader)).toEqual({ mainQuestionCount: 6, maxFollowUps: 1 });
    expect(await getNarrationSettings(reader)).toEqual({ ...defaultNarration, autoRead: true });
    await saveLessonPracticePreference(visitor, true);
    expect(await getInterviewSettings(visitor)).toEqual(defaultInterviewSettings);
    expect(await getLessonPracticePreference(reader)).toBe(false);
  },
);
