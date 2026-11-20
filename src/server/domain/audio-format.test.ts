import { expect, it } from 'vitest';
import { audioFormat, matchesAudioHeader, type AudioMime } from './audio-format';

const ogg = Buffer.alloc(36);
ogg.write('OggS');
ogg[26] = 1;
ogg[27] = 8;
ogg.write('OpusHead', 28);
const signatures: [string, AudioMime, Buffer][] = [
  ['audio/x-wav', 'audio/wav', Buffer.from('RIFF0000WAVE')],
  ['audio/mpeg', 'audio/mpeg', Buffer.from([0xff, 0xfb, 0x90, 0x64])],
  ['audio/mp3', 'audio/mpeg', Buffer.from([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0, 0, 0])],
  ['audio/x-m4a', 'audio/mp4', Buffer.from('00000014667479704d344120000000004d344120', 'hex')],
  ['audio/ogg; codecs=opus', 'audio/ogg', ogg],
  ['audio/webm;codecs=opus', 'audio/webm', Buffer.from('1a45dfa3894282847765626d', 'hex')],
  ['audio/flac', 'audio/flac', Buffer.from('fLaC')],
];
it.each(signatures)('normalizes %s and checks its container prefix', (declared, mime, bytes) => {
  expect(audioFormat(declared)?.mime).toBe(mime);
  expect(matchesAudioHeader(mime, bytes)).toBe(true);
  expect(matchesAudioHeader(mime, Buffer.from('plain text'))).toBe(false);
});
it('rejects missing types, non-audio types and a mismatched audio declaration', () => {
  expect(audioFormat(null)).toBeNull();
  expect(audioFormat('video/mp4')).toBeNull();
  expect(audioFormat('text/html')).toBeNull();
  expect(matchesAudioHeader('audio/wav', ogg)).toBe(false);
  expect(matchesAudioHeader('audio/webm', Buffer.from('1a45dfa300', 'hex'))).toBe(false);
});
