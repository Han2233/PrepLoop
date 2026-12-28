export interface ClosingTurn {
  question: string;
  reply: string;
  jdQuote?: string;
  simulated?: boolean;
  coaching?: string;
}

export type ClosingExchange =
  | { kind: 'skipped' }
  | {
      kind: 'answered';
      question: string;
      reply: string;
      jdQuote?: string;
      simulated?: boolean;
      coaching?: string;
      turns?: ClosingTurn[];
    };

export const MAX_CLOSING_QUESTIONS = 2;
