import { z } from 'zod';
import { preparationHandoffSchema } from '@/lib/auth-form';

const guestGoalKey = 'preploop:guest-goal';
const guestDraftKey = 'preploop:guest-intake';
const guestDraft = z.object({ handoff: preparationHandoffSchema, goal: z.string().max(100000) });

function draftKey(ownerId: string) {
  return 'preploop:intake:' + ownerId;
}

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type IntakeLaunchResult = { projectId: string } | { error: string; requiresKey?: boolean };

export function readGuestGoal(storage: DraftStorage) {
  return storage.getItem(guestGoalKey) ?? '';
}

export function saveGuestGoal(storage: DraftStorage, goal: string) {
  if (goal) storage.setItem(guestGoalKey, goal);
  else storage.removeItem(guestGoalKey);
}

export function saveGuestIntake(storage: DraftStorage, handoff: string, goal: string) {
  storage.setItem(guestDraftKey, JSON.stringify({ handoff, goal }));
}

/** Consume only the guest draft linked to this login or registration flow. */
export function recoverIntakeDraft(
  storage: DraftStorage,
  ownerId: string,
  handoff: string | null = null,
) {
  const key = draftKey(ownerId);
  if (handoff) {
    try {
      const guest = guestDraft.safeParse(JSON.parse(storage.getItem(guestDraftKey) ?? 'null'));
      if (guest.success && guest.data.handoff === handoff) {
        saveIntakeDraft(storage, ownerId, guest.data.goal);
        storage.removeItem(guestDraftKey);
        if (readGuestGoal(storage) === guest.data.goal) saveGuestGoal(storage, '');
        return { goal: guest.data.goal, requestId: null, handedOff: true };
      }
    } catch {
      // The account can still recover its own draft if a legacy guest value is malformed.
    }
  }
  return {
    goal: storage.getItem(key) ?? '',
    requestId: storage.getItem(key + ':request'),
    handedOff: false,
  };
}

/** The account draft stays in this tab until preparation is accepted or the user clears it. */
export function saveIntakeDraft(
  storage: DraftStorage,
  ownerId: string,
  goal: string,
  requestId?: string,
) {
  const key = draftKey(ownerId);
  if (goal) storage.setItem(key, goal);
  else storage.removeItem(key);
  if (goal && requestId) storage.setItem(key + ':request', requestId);
  else storage.removeItem(key + ':request');
}
