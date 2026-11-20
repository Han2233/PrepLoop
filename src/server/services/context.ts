import type { AppDatabase } from '../db/client';

export interface ServiceContext {
  ownerId: string;
  db: AppDatabase;
}
