export interface ByteRange {
  start: number;
  end: number;
}

/** One inclusive byte range. Unsupported units and multipart requests fall back to a full response. */
export function parseByteRange(
  header: string | null,
  size: number,
): ByteRange | 'full' | 'unsatisfiable' {
  if (!header) return 'full';
  const value = header.trim();
  if (!/^bytes=/i.test(value) || value.includes(',')) return 'full';
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value);
  if (!match || (!match[1] && !match[2]) || size === 0) return 'unsatisfiable';
  if (!match[1]) {
    const suffix = Number(match[2]);
    return suffix === 0 ? 'unsatisfiable' : { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start > end ? 'unsatisfiable' : { start, end };
}
