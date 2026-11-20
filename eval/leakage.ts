import { isUtf8 } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Dataset } from './dataset';
import { listFiles } from './files';

export const overlapLength = 32;
export interface ProtectedText {
  ref: string;
  text: string;
}
interface Target {
  path: string;
  text: string;
}
interface Match {
  source: string;
  path: string;
  line: number;
}

export function protectedTexts(dataset: Dataset): ProtectedText[] {
  const sources: ProtectedText[] = [];
  for (const { data, split } of dataset.cases.values()) {
    if (split !== 'test') continue;
    sources.push({ ref: data.caseId + '/answer', text: data.input.answer });
    for (const utterance of data.input.context) {
      if (utterance.speakerRole !== 'interviewer')
        sources.push({ ref: data.caseId + '/' + utterance.utteranceId, text: utterance.text });
    }
  }
  for (const { path, data } of dataset.annotations) {
    if (dataset.cases.get(data.caseId)?.split !== 'test') continue;
    for (const point of data.points) {
      const ref = path + '/' + point.pointId;
      sources.push({ ref: ref + '/expectedPoint', text: point.expectedPoint });
      point.evidence.forEach((span, i) =>
        sources.push({ ref: ref + '/evidence/' + i, text: span.quote }),
      );
    }
  }
  for (const sheet of dataset.facts.values()) {
    const ref = 'hidden-facts/' + sheet.scenarioId;
    for (const fact of sheet.facts)
      sources.push({ ref: ref + '/facts/' + fact.factId, text: fact.text });
    sheet.unclearPoints.forEach((text, i) =>
      sources.push({ ref: ref + '/unclearPoints/' + i, text }),
    );
  }
  return sources;
}

const normalize = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

export async function* productTexts(root: string): AsyncGenerator<Target> {
  for (const directory of ['content', 'src', 'scripts', 'drizzle', 'prompts']) {
    for (const file of await listFiles(join(root, directory))) {
      const data = await readFile(join(root, directory, file));
      if (!data.includes(0) && isUtf8(data))
        yield { path: directory + '/' + file, text: data.toString('utf8') };
    }
  }
}

function collectLines(
  physicalLines: string[],
  windows: ReadonlyMap<string, Set<string>>,
  initials: ReadonlySet<string>,
  found: Map<string, number>,
) {
  const chars: string[] = [];
  const numbers: number[] = [];
  for (const [index, line] of physicalLines.entries()) {
    for (const char of normalize(line)) {
      chars.push(char);
      numbers.push(index + 1);
    }
  }
  for (let i = 0; i <= chars.length - overlapLength; i++) {
    if (!initials.has(chars[i]!)) continue;
    const refs = windows.get(chars.slice(i, i + overlapLength).join(''));
    if (!refs) continue;
    for (const ref of refs) found.set(ref, Math.min(found.get(ref) ?? Infinity, numbers[i]!));
  }
}

// Decode standard JSON text escapes without executing prompt source, preserving physical line numbers.
function decodedLine(line: string): string {
  return line.replace(/\\(?:u([a-fA-F0-9]{4})|["\\/bfnrt])/g, (_escape: string, hex?: string) =>
    hex ? String.fromCharCode(Number.parseInt(hex, 16)) : ' ',
  );
}

/** Index the protected corpus only. Report locations without reproducing protected text in CI. */
export async function detectOverlaps(
  sources: ProtectedText[],
  targets: Iterable<Target> | AsyncIterable<Target>,
) {
  const windows = new Map<string, Set<string>>();
  const initials = new Set<string>();
  let comparableFields = 0;
  for (const { ref, text } of sources) {
    const chars = [...normalize(text)];
    if (chars.length < overlapLength) continue;
    comparableFields++;
    for (let i = 0; i <= chars.length - overlapLength; i++) {
      initials.add(chars[i]!);
      const window = chars.slice(i, i + overlapLength).join('');
      const refs = windows.get(window) ?? new Set<string>();
      refs.add(ref);
      windows.set(window, refs);
    }
  }
  let scannedFiles = 0;
  const matches: Match[] = [];
  if (windows.size) {
    for await (const { path, text } of targets) {
      scannedFiles++;
      const lines = text.split(/\r\n|\r|\n/);
      const found = new Map<string, number>();
      collectLines(lines, windows, initials, found);
      if (text.includes('\\')) {
        const decoded = lines.map(decodedLine);
        if (decoded.some((line, i) => line !== lines[i]))
          collectLines(decoded, windows, initials, found);
      }
      for (const [source, line] of found) matches.push({ source, path, line });
    }
  }
  return { comparableFields, scannedFiles, matches };
}
