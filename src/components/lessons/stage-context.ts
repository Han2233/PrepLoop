'use client';

import { createContext, useContext } from 'react';

/** Lets the classroom chat pause the narration when the learner asks a question. */
export const StageContext = createContext<{ ask: () => void } | null>(null);

export function useStage() {
  return useContext(StageContext);
}
