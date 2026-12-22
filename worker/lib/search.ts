// Turns what the user typed into a safe FTS5 query.

/**
 * - Words are matched as prefixes, so results appear while typing ("pyth" finds "Python").
 * - "Quoted phrases" match those words in order.
 * - A leading minus excludes a word ("python -django").
 * Every term is quoted, so FTS5 operators and punctuation in the input can't cause syntax errors.
 * Returns null if nothing searchable is left.
 */
export function buildFtsQuery(input: string): string | null {
  const include: string[] = [];
  const exclude: string[] = [];
  const re = /(-?)"([^"]*)"?|(\S+)/g;
  for (const m of input.matchAll(re)) {
    const negated = m[1] === "-" || (m[3]?.startsWith("-") ?? false);
    const raw = m[2] ?? m[3]!.replace(/^-/, "");
    const isPhrase = m[2] !== undefined;
    // Letters and digits form words; everything else separates them (as the unicode61 tokenizer does).
    const words = raw.normalize("NFKC").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    if (words.length === 0) continue;
    if (isPhrase) {
      const term = `"${words.join(" ")}"`;
      (negated ? exclude : include).push(term);
    } else {
      for (const w of words) (negated ? exclude : include).push(negated ? `"${w}"` : `"${w}"*`);
    }
  }
  if (include.length === 0) return null; // FTS5 can't search for "only NOT x"
  let q = include.join(" AND ");
  for (const e of exclude) q = `${q} NOT ${e}`;
  return q;
}

/** Escapes a value for a Drive API `q` string literal. */
export function driveQueryLiteral(s: string): string {
  return `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}
