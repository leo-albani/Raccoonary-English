/**
 * Text helpers shared by the review engine: normalisation, alternatives, edit distance.
 * Pure functions, no browser APIs, so they can be unit-tested with node.
 */

const IT_ARTICLES = ['il', 'lo', 'la', 'i', 'gli', 'le', 'un', 'uno', 'una'];
const EN_ARTICLES = ['the', 'a', 'an'];

/** Lowercase, strip accents and punctuation, collapse spaces. */
export function normalize(input: string): string {
  return (input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’`´]/g, "'")
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9' -]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalise and also drop a leading "to " / article, so "to rely on" == "rely on" and "la casa" == "casa". */
export function normalizeLoose(input: string): string {
  let s = normalize(input);
  s = s.replace(/^to\s+/, '');
  s = s.replace(/^l'\s*/, '');
  const first = s.split(' ')[0];
  if (s.includes(' ') && (IT_ARTICLES.includes(first) || EN_ARTICLES.includes(first))) {
    s = s.slice(first.length + 1);
  }
  return s;
}

/**
 * Split a stored translation such as "accurato, scrupoloso" or "programma / orario"
 * into its single acceptable answers (parentheticals removed).
 */
export function splitAlternatives(input: string): string[] {
  if (!input) return [];
  const withoutParens = input.replace(/\([^)]*\)/g, ' ');
  const parts = withoutParens
    .split(/[,;/]|\s+o\s+|\s+or\s+/i)
    .map((p) => p.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const key = normalizeLoose(p);
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(p);
    }
  }
  return out;
}

/** The short gloss shown on an answer button: first alternative only, so every option has the same shape. */
export function primaryGloss(input: string): string {
  const alts = splitAlternatives(input);
  return alts[0] || (input || '').trim();
}

/** Damerau-Levenshtein distance (adjacent transpositions count as one edit). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const al = a.length;
  const bl = b.length;
  if (!al) return bl;
  if (!bl) return al;
  let prevPrev: number[] = [];
  let prev: number[] = Array.from({ length: bl + 1 }, (_, i) => i);
  for (let i = 1; i <= al; i++) {
    const cur: number[] = [i];
    for (let j = 1; j <= bl; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prevPrev[j - 2] + 1);
      }
      cur[j] = v;
    }
    prevPrev = prev;
    prev = cur;
  }
  return prev[bl];
}

/** 0..1 similarity based on edit distance. */
export function similarity(a: string, b: string): number {
  const x = normalizeLoose(a);
  const y = normalizeLoose(b);
  if (!x || !y) return 0;
  const max = Math.max(x.length, y.length);
  return 1 - editDistance(x, y) / max;
}

export function commonPrefixLength(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i;
}

export function commonSuffixLength(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}

export function wordCount(s: string): number {
  return normalizeLoose(s).split(' ').filter(Boolean).length;
}

/** Deterministic PRNG (mulberry32) so sessions can be reproduced in tests. */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Unbiased Fisher-Yates shuffle (the old code used sort(() => 0.5 - Math.random()), which is biased). */
export function shuffle<T>(items: T[], rng: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
