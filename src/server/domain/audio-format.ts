const extensions = {
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/flac': 'flac',
} as const;
export type AudioMime = keyof typeof extensions;
const aliases = new Map<string, AudioMime>([
  ['audio/mp3', 'audio/mpeg'],
  ['audio/x-m4a', 'audio/mp4'],
  ['audio/m4a', 'audio/mp4'],
  ['audio/x-wav', 'audio/wav'],
  ['audio/wave', 'audio/wav'],
  ['audio/vnd.wave', 'audio/wav'],
  ['audio/x-flac', 'audio/flac'],
]);

export function audioFormat(contentType: string | null) {
  const type = contentType?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  const mime = Object.hasOwn(extensions, type) ? (type as AudioMime) : aliases.get(type);
  return mime ? { mime, extension: extensions[mime] } : null;
}

/** Recognize the declared audio container from a bounded prefix; decoding belongs to transcription. */
export function matchesAudioHeader(mime: AudioMime, bytes: Buffer): boolean {
  const tag = (offset: number, value: string) =>
    bytes.toString('latin1', offset, offset + value.length) === value;
  switch (mime) {
    case 'audio/wav':
      return (tag(0, 'RIFF') || tag(0, 'RF64')) && tag(8, 'WAVE');
    case 'audio/flac':
      return tag(0, 'fLaC');
    case 'audio/mp4':
      return (
        bytes.length >= 16 &&
        tag(4, 'ftyp') &&
        bytes.readUInt32BE(0) >= 16 &&
        /^(?:M4[AB] |isom|iso[2-9]|mp4[12]|F4A )$/.test(bytes.toString('latin1', 8, 12))
      );
    case 'audio/webm':
      return (
        bytes.length >= 4 &&
        bytes.readUInt32BE(0) === 0x1a45dfa3 &&
        bytes.includes(Buffer.from([0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d]))
      );
    case 'audio/ogg': {
      if (!tag(0, 'OggS') || bytes[4] !== 0 || !bytes[26]) return false;
      const firstPacket = 27 + bytes[26];
      return (
        tag(firstPacket, 'OpusHead') ||
        tag(firstPacket, '\x01vorbis') ||
        tag(firstPacket, 'Speex   ') ||
        tag(firstPacket, '\x7fFLAC')
      );
    }
    case 'audio/mpeg': {
      if (tag(0, 'ID3'))
        return (
          bytes.length >= 10 &&
          bytes[3]! >= 2 &&
          bytes[3]! <= 4 &&
          bytes.subarray(6, 10).every((byte) => byte < 128)
        );
      if (bytes.length < 4) return false;
      const layer = bytes[1]!;
      const bitrate = bytes[2]!;
      return (
        bytes[0] === 0xff &&
        (layer & 0xe0) === 0xe0 &&
        (layer & 0x18) !== 0x08 &&
        (layer & 0x06) !== 0 &&
        (bitrate & 0xf0) !== 0xf0 &&
        (bitrate & 0x0c) !== 0x0c
      );
    }
  }
}
