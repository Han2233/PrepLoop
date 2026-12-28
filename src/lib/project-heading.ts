const MAX_HEADING_CHARS = 18;
const CLAUSE_BREAK = /[\n。！？；，,：:]/u;
const SECONDARY_BREAK = /[\s、/｜|·—–()（）【】「」『』《》]/u;
const DANGLING_SUFFIX = /[的与和及或在把对跟、·\-—–/（(\[「『《【\s]+$/u;
const ASCII_WORD_CHAR = /[A-Za-z0-9_+.#-]/;
const CLAUSE_STARTERS = ['想练', '重点', '主要', '负责', '以及', '还有', '并且', '包括'] as const;

export function projectCaption(title: string) {
  const clean = title.replace(/\s+/g, ' ').trim();
  return clean && clean.length <= MAX_HEADING_CHARS && !CLAUSE_BREAK.test(clean)
    ? clean
    : undefined;
}

/**
 * Trims a raw goal or generated title on clause, punctuation, or word boundaries so a display
 * title never chops mid-word (e.g. `MySQL 事面试准备`). Always returns at most `maxChars`.
 */
export function trimProjectTitle(
  raw: string,
  maxChars = MAX_HEADING_CHARS,
  options?: { ellipsis?: boolean },
) {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean || maxChars <= 0) return '';
  if (clean.length <= maxChars && !CLAUSE_BREAK.test(clean)) return clean;

  const firstClause =
    clean
      .split(CLAUSE_BREAK)
      .map((part) => part.trim())
      .find((part) => part.length > 0) ?? clean;

  if (firstClause.length <= maxChars) {
    const cleaned = firstClause.replace(DANGLING_SUFFIX, '').trim();
    if (cleaned.length >= 2) return cleaned;
  }

  const useEllipsis = options?.ellipsis ?? true;
  const limit = useEllipsis ? Math.max(1, maxChars - 1) : maxChars;

  // Prefer breaking before a natural Chinese clause starter if it produces a concise title.
  for (const marker of CLAUSE_STARTERS) {
    const index = firstClause.indexOf(marker);
    if (index >= 4 && index <= maxChars) {
      const before = firstClause.slice(0, index).replace(DANGLING_SUFFIX, '').trim();
      if (before.length >= 4 && before.length <= maxChars) return before;
    }
  }

  let cut = Math.min(limit, firstClause.length);
  // Never slice inside an ASCII word or number token (e.g. MySQL, Redis, 2026).
  if (
    cut < firstClause.length &&
    ASCII_WORD_CHAR.test(firstClause[cut - 1]!) &&
    ASCII_WORD_CHAR.test(firstClause[cut]!)
  ) {
    let backed = cut;
    while (backed > 0 && ASCII_WORD_CHAR.test(firstClause[backed - 1]!)) backed--;
    if (backed >= 2) cut = backed;
  }

  // Prefer cutting at a space or secondary delimiter in the right half to avoid dangling CJK prefixes.
  const minBoundary = Math.max(2, Math.floor(limit * 0.45));
  for (let i = cut; i >= minBoundary; i--) {
    const ch = firstClause[i - 1]!;
    if (SECONDARY_BREAK.test(ch)) {
      cut = i - 1;
      break;
    }
  }

  const prefix = firstClause.slice(0, cut).replace(DANGLING_SUFFIX, '').trim();
  const base = prefix || firstClause.slice(0, limit).trim();
  if (!useEllipsis || base.length >= firstClause.length) return base.slice(0, maxChars);
  return base.slice(0, Math.max(1, maxChars - 1)) + '…';
}

function formatRoleHeading(role: string) {
  if (role.endsWith('面试准备')) return role;
  const withSuffix = role.endsWith('面试') ? role + '准备' : role + '面试准备';
  return withSuffix.length <= MAX_HEADING_CHARS ? withSuffix : role;
}

// Canonical display title shared across /projects list, PracticePath header, and /skills.
// Keeps concise custom titles, resolves known roles, and trims long goals cleanly without mid-word chops.
export function projectHeading(title: string, role: string | null, roles: readonly string[]) {
  const caption = projectCaption(title);
  if (caption) return caption;
  const roleCaption = role ? projectCaption(role) : undefined;
  if (roleCaption) return formatRoleHeading(roleCaption);
  const matches = roles.filter((name) => (role || title).includes(name));
  if (matches.length === 1) return formatRoleHeading(matches[0]!);
  if (matches.length > 1) return '面试准备';
  const source = title.replace(/\s+/g, ' ').trim();
  const stripped =
    source.length > MAX_HEADING_CHARS && source.endsWith('面试准备')
      ? source.slice(0, -'面试准备'.length).trim()
      : source;
  return trimProjectTitle(stripped || role || '', MAX_HEADING_CHARS) || '面试准备';
}
