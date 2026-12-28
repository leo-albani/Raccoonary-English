import { editDistance } from './text';

/**
 * Grading for grammar answers (a word in a gap, a rewritten sentence, a reordered sentence).
 * Unlike vocabulary, the ending of a word is the point of the exercise, so "watches" for "watched"
 * is wrong, while "do not" for "don't" and a slip in the middle of a long word are not.
 */

const CONTRACTIONS: Array<[RegExp, string]> = [
  [/\bcan't\b/g, 'can not'],
  [/\bcannot\b/g, 'can not'],
  [/\bwon't\b/g, 'will not'],
  [/\bshan't\b/g, 'shall not'],
  [/\blet's\b/g, 'let us'],
  [/\b(\w+)n't\b/g, '$1 not'],
  [/\bi'm\b/g, 'i am'],
  [/\b(\w+)'re\b/g, '$1 are'],
  [/\b(\w+)'ve\b/g, '$1 have'],
  [/\b(\w+)'ll\b/g, '$1 will'],
  [/\b(he|she|it|that|there|here|what|who|where|how)'s\b/g, '$1 is'],
];

export function normalizeSentence(input: string): string {
  let s = (input || '')
    .toLowerCase()
    .replace(/[’`´]/g, "'")
    .replace(/[“”"«»]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  CONTRACTIONS.forEach(([pattern, replacement]) => {
    s = s.replace(pattern, replacement);
  });
  return s
    .replace(/[^a-z0-9àèéìòùäöüßçñ' -]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export type SentenceVerdict = 'correct' | 'almost' | 'wrong';

export interface SentenceGrade {
  verdict: SentenceVerdict;
  closest: string;
}

/** A slip that leaves the ending intact: "recieved" for "received" yes, "watches" for "watched" no. */
function isSpellingSlip(given: string, expected: string): boolean {
  if (expected.length < 6 || given.length < 4) return false;
  if (given.slice(-2) !== expected.slice(-2)) return false;
  return editDistance(given.slice(0, -2), expected.slice(0, -2)) === 1;
}

export function gradeSentence(input: string, accepted: string[]): SentenceGrade {
  const given = normalizeSentence(input);
  let slip: string | null = null;
  for (const candidate of accepted) {
    const expected = normalizeSentence(candidate);
    if (!expected) continue;
    if (given === expected) return { verdict: 'correct', closest: candidate };

    const a = given.split(' ');
    const b = expected.split(' ');
    if (a.length !== b.length) continue;
    const different = a.map((w, i) => [w, b[i]] as const).filter(([x, y]) => x !== y);
    if (different.length === 1 && isSpellingSlip(different[0][0], different[0][1])) slip = slip || candidate;
  }
  if (slip) return { verdict: 'almost', closest: slip };
  return { verdict: 'wrong', closest: accepted[0] || '' };
}

/** Compare the order of chosen pieces with the model sentence. */
export function sameSentence(a: string, b: string): boolean {
  return normalizeSentence(a) === normalizeSentence(b);
}
