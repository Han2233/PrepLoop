import { expect, test } from 'vitest';
import { pcmWav } from './answer-recording';

test('encodes a mono PCM WAV with the correct length and signed sample range', async () => {
  const wav = pcmWav(new Float32Array([-2, 0, 2]), 16000);
  const bytes = Buffer.from(await wav.arrayBuffer());
  expect(wav.type).toBe('audio/wav');
  expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
  expect(bytes.toString('ascii', 8, 12)).toBe('WAVE');
  expect(bytes.readUInt32LE(4)).toBe(bytes.length - 8);
  expect(bytes.readUInt16LE(22)).toBe(1);
  expect(bytes.readUInt32LE(24)).toBe(16000);
  expect(bytes.readUInt32LE(40)).toBe(6);
  expect([44, 46, 48].map((offset) => bytes.readInt16LE(offset))).toEqual([-32768, 0, 32767]);
});
