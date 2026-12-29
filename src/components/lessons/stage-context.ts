'use client';

import { createContext, useContext } from 'react';

/**
 * Lets the classroom chat pause the narration when the learner asks a question, and attach what
 * the step's widget currently shows.
 */
export const StageContext = createContext<{
  ask: () => void;
  widgetSummary: () => string | null;
  reportWidget?: (summary: string | null) => void;
} | null>(null);

export function useStage() {
  return useContext(StageContext);
}
