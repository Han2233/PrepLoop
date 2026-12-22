export type ClosingExchange =
  { kind: 'skipped' } | { kind: 'answered'; question: string; reply: string; jdQuote?: string };
