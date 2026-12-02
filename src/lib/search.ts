const VIETNAMESE_TONE_VARIANTS: Array<[RegExp, string]> = [
  [/oà/g, 'òa'],
  [/oá/g, 'óa'],
  [/oả/g, 'ỏa'],
  [/oã/g, 'õa'],
  [/oạ/g, 'ọa'],
  [/uỳ/g, 'ùy'],
  [/uý/g, 'úy'],
  [/uỷ/g, 'ủy'],
  [/uỹ/g, 'ũy'],
  [/uỵ/g, 'ụy'],
  [/oè/g, 'òe'],
  [/oé/g, 'óe'],
  [/oẻ/g, 'ỏe'],
  [/oẽ/g, 'õe'],
  [/oẹ/g, 'ọe'],
];

/**
 * Normalizes text for case-insensitive, Vietnamese-safe spelling search:
 * - Unicode NFC normalization so NFD copy-pasted text matches NFC keyboard input
 * - Locale-aware Vietnamese lowercase (handles Đ/đ and all accented capitals)
 * - Unifies old and new Vietnamese tone-placement variants (e.g. "hoà" === "hòa")
 * - Collapses repeated whitespace and line breaks into single spaces
 */
export function normalizeSearchText(value: string): string {
  let normalized = value
    .normalize('NFC')
    .toLocaleLowerCase('vi')
    .replace(/\s+/g, ' ')
    .trim();

  for (const [pattern, replacement] of VIETNAMESE_TONE_VARIANTS) {
    normalized = normalized.replace(pattern, replacement);
  }

  return normalized;
}

/**
 * Checks whether a query matches any combination of searchable text fields,
 * ignoring uppercase/lowercase differences while respecting exact spelling.
 */
export function matchesSearchQuery(
  fields: Array<string | number | undefined | null>,
  rawQuery: string
): boolean {
  const query = normalizeSearchText(rawQuery);
  if (!query) return true;

  const haystack = normalizeSearchText(
    fields
      .filter((v) => v !== undefined && v !== null && String(v).trim().length > 0)
      .map(String)
      .join(' ')
  );

  if (!haystack) return false;
  if (haystack.includes(query)) return true;

  const tokens = query.split(' ').filter(Boolean);
  return tokens.length > 1 && tokens.every((token) => haystack.includes(token));
}
