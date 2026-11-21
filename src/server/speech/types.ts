export type AsrUtterance = {
  seq: number;
  speakerLabel: string | null;
  speakerRole: 'unknown';
  text: string;
  timingPrecision: 'segment' | 'chunk' | 'none';
  startMs: number | null;
  endMs: number | null;
};

export type AsrTask =
  | { state: 'pending' }
  | { state: 'failed'; reason: string }
  | { state: 'done'; rawResult: Record<string, unknown>; utterances: AsrUtterance[] };

export type AsrAdapter = {
  submit: (source: Blob, mode?: 'recording' | 'answer') => Promise<string>;
  collect: (providerTaskId: string) => Promise<AsrTask>;
};
