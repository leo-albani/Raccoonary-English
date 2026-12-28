import { editDistance, normalize, normalizeLoose, splitAlternatives } from './text';

/**
 * correct: matches an accepted answer
 * typo:    one or two letters off an accepted answer
 * unsure:  could be a valid synonym; worth asking the AI (free translation only)
 * wrong:   not close to anything accepted
 */
export type Verdict = 'correct' | 'typo' | 'unsure' | 'wrong';

export interface GradeResult {
  verdict: Verdict;
  /** The accepted answer the input was closest to. */
  closest: string;
  distance: number;
}

/** All the strings that count as right for a stored answer plus its synonyms. */
export function acceptedAnswers(answer: string, synonyms: string[] = []): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (s: string) => {
    const key = normalizeLoose(s);
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(s.trim());
    }
  };
  add(answer);
  splitAlternatives(answer).forEach(add);
  synonyms.forEach((syn) => {
    add(syn);
    splitAlternatives(syn).forEach(add);
  });
  return out;
}

function typoBudget(length: number): number {
  if (length <= 3) return 0;
  if (length <= 7) return 1;
  return 2;
}

/**
 * Grade a typed answer locally, without the network.
 * `openEnded` marks free translations (target language to native language), where a
 * different but valid word is possible and the AI can be asked as a second opinion.
 */
export function gradeTyped(input: string, accepted: string[], openEnded = false): GradeResult {
  const typed = normalizeLoose(input);
  let best: GradeResult = { verdict: 'wrong', closest: accepted[0] || '', distance: Infinity };
  if (!typed) return best;

  for (const candidate of accepted) {
    const target = normalizeLoose(candidate);
    if (!target) continue;
    if (typed === target || normalize(input) === normalize(candidate)) {
      return { verdict: 'correct', closest: candidate, distance: 0 };
    }
    const distance = editDistance(typed, target);
    if (distance < best.distance) {
      best = { verdict: 'wrong', closest: candidate, distance };
    }
  }

  const targetLength = normalizeLoose(best.closest).length;
  if (best.distance <= typoBudget(targetLength)) {
    return { ...best, verdict: 'typo' };
  }
  return { ...best, verdict: openEnded ? 'unsure' : 'wrong' };
}

/** Exact comparison for multiple choice. */
export function sameAnswer(a: string, b: string): boolean {
  return normalize(a) === normalize(b);
}
