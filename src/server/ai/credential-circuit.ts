import { createHmac, randomBytes } from 'node:crypto';
import { isCredentialFailure, ModelCallError } from './types';

// A transport is re-created before each call. Remember only an opaque, process-local
// credential identity and HTTP status across transports, never keys, messages or stacks.
const salt = randomBytes(32);
const rejected = new Map<string, { status: number; until: number }>();

export function credentialCircuit(baseURL: string, apiKey: string) {
  const id = createHmac('sha256', salt)
    .update(JSON.stringify([baseURL.replace(/\/+$/u, ''), apiKey]))
    .digest('hex');
  return {
    failure() {
      const entry = rejected.get(id);
      if (!entry) return;
      if (entry.until > Date.now()) return new ModelCallError('provider_error', entry.status);
      rejected.delete(id);
    },
    reject(error: unknown) {
      if (!isCredentialFailure(error)) return;
      const now = Date.now();
      rejected.delete(id);
      for (const [key, entry] of rejected) {
        if (entry.until > now && rejected.size < 4096) break;
        rejected.delete(key);
      }
      rejected.set(id, { status: error.httpStatus, until: now + 60_000 });
    },
    // Only an explicit, successful verification may end the cooldown early.
    // An older response cannot clear an intervening rejection.
    startVerification() {
      const prior = rejected.get(id);
      return () => {
        if (prior && rejected.get(id) === prior) rejected.delete(id);
      };
    },
  };
}
