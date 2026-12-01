const LATIN_TERM = /^[\p{Script=Latin}\p{N}_-]+$/u;

/**
 * Builds an FTS5 MATCH expression: quoted terms joined with OR (BM25 ranks
 * documents matching more/rarer terms higher). The last latin term becomes a
 * prefix query so instant search works while typing.
 */
export function buildFtsQuery(terms: string[], opts: { prefixLast?: boolean } = {}): string | null {
  const cleaned = terms.map((t) => t.trim()).filter(Boolean);
  if (!cleaned.length) return null;
  return cleaned
    .map((term, i) => {
      const quoted = `"${term.replace(/"/g, '""')}"`;
      const isLast = i === cleaned.length - 1;
      return opts.prefixLast && isLast && term.length >= 2 && LATIN_TERM.test(term) ? `${quoted}*` : quoted;
    })
    .join(' OR ');
}
