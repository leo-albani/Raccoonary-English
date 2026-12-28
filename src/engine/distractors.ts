import { VocabItem } from '../types';
import { CONFUSABLE_GROUPS } from './confusablesEnIt';
import {
  commonPrefixLength,
  commonSuffixLength,
  normalizeLoose,
  primaryGloss,
  similarity,
  splitAlternatives,
  wordCount,
} from './text';

/** A word seen from the learner's side, whatever direction it was saved in. */
export interface WordView {
  id: string;
  /** The word in the language being studied. */
  foreign: string;
  /** Its meaning in the learner's language. */
  native: string;
  foreignSynonyms: string[];
  nativeSynonyms: string[];
  exampleForeign: string;
  exampleNative: string;
  topic: string;
}

export function viewOf(item: VocabItem, nativeLang = 'it'): WordView {
  // Words saved from an Italian search have the Italian on the `term` side.
  // (Scenario words were once saved with the two languages swapped but the foreign word on `term`.)
  const flipped = item.sourceLang === nativeLang && item.targetLang !== nativeLang && item.origin !== 'context_practice';
  return {
    id: item.id,
    foreign: flipped ? item.translation : item.term,
    native: flipped ? item.term : item.translation,
    foreignSynonyms: flipped ? item.synonyms || [] : [],
    nativeSynonyms: flipped ? [] : item.synonyms || [],
    exampleForeign: item.exampleSource || '',
    exampleNative: item.exampleTranslation || '',
    topic: item.originDetail || '',
  };
}

export interface Candidate {
  foreign: string;
  native: string;
  /** ai: trap written for this word; group: same built-in confusable set; tana: learner's own word; bank: any built-in word. */
  source: 'ai' | 'group' | 'tana' | 'bank';
  topic?: string;
}

export type Pos = 'verb' | 'adverb' | 'other';

const NOT_ADVERBS = new Set([
  'friendly', 'lovely', 'lonely', 'likely', 'unlikely', 'silly', 'early', 'daily', 'weekly', 'monthly',
  'elderly', 'lively', 'costly', 'family', 'reply', 'supply', 'apply', 'belly', 'jelly', 'bully', 'rally',
  'holy', 'ugly', 'curly', 'deadly', 'cowardly', 'orderly', 'assembly', 'anomaly', 'butterfly',
]);

export function guessPos(foreign: string, native: string): Pos {
  const f = foreign.trim().toLowerCase();
  const n = normalizeLoose(primaryGloss(native));
  const firstNativeWord = n.split(' ')[0] || '';
  if (f.startsWith('to ')) return 'verb';
  if (/(are|ere|ire|arsi|ersi|irsi|rre)$/.test(firstNativeWord) && firstNativeWord.length > 4) return 'verb';
  if (/mente$/.test(n)) return 'adverb';
  if (/ly$/.test(f) && f.length > 4 && !NOT_ADVERBS.has(f)) return 'adverb';
  return 'other';
}

function altKeys(text: string, synonyms: string[] = []): Set<string> {
  const keys = new Set<string>();
  [text, ...synonyms].forEach((t) => {
    keys.add(normalizeLoose(t));
    splitAlternatives(t).forEach((a) => keys.add(normalizeLoose(a)));
  });
  keys.delete('');
  return keys;
}

function overlaps(a: Set<string>, b: Set<string>): boolean {
  for (const k of a) if (b.has(k)) return true;
  return false;
}

/** Built-in words that share a confusable group with the target. */
function groupMates(foreign: string): Candidate[] {
  const key = normalizeLoose(foreign);
  const out: Candidate[] = [];
  for (const group of CONFUSABLE_GROUPS) {
    if (group.entries.some((e) => normalizeLoose(e.term) === key)) {
      group.entries.forEach((e) => {
        if (normalizeLoose(e.term) !== key) out.push({ foreign: e.term, native: e.translation, source: 'group' });
      });
    }
  }
  return out;
}

export interface CandidateSources {
  /** Traps the AI wrote for this specific word. */
  ai?: Array<{ term: string; translation: string }>;
  /** The learner's other words. */
  tana?: WordView[];
  /** Include the built-in English/Italian bank. */
  useBank?: boolean;
}

export function collectCandidates(target: WordView, sources: CandidateSources): Candidate[] {
  const out: Candidate[] = [];
  (sources.ai || []).forEach((c) => {
    if (c && c.term && c.translation) out.push({ foreign: c.term, native: c.translation, source: 'ai' });
  });
  if (sources.useBank !== false) out.push(...groupMates(target.foreign));
  (sources.tana || []).forEach((w) => {
    if (w.id !== target.id) out.push({ foreign: w.foreign, native: w.native, source: 'tana', topic: w.topic });
  });
  if (sources.useBank !== false) {
    CONFUSABLE_GROUPS.forEach((g) =>
      g.entries.forEach((e) => out.push({ foreign: e.term, native: e.translation, source: 'bank' }))
    );
  }
  return out;
}

const SOURCE_BONUS: Record<Candidate['source'], number> = { ai: 6, group: 5, tana: 1.5, bank: 0 };

/**
 * How tempting a wrong answer is. Higher is harder to rule out.
 * The old app picked wrong answers almost at random, so they could be eliminated without knowing the word.
 */
export function confusability(target: WordView, cand: Candidate, side: 'native' | 'foreign'): number {
  const tf = normalizeLoose(target.foreign);
  const cf = normalizeLoose(cand.foreign);
  const answer = side === 'native' ? primaryGloss(target.native) : target.foreign;
  const option = side === 'native' ? primaryGloss(cand.native) : cand.foreign;

  let score = SOURCE_BONUS[cand.source];

  // Same grammatical shape: a verb among nouns is ruled out at a glance.
  const tp = guessPos(target.foreign, target.native);
  const cp = guessPos(cand.foreign, cand.native);
  score += tp === cp ? 3 : -5;
  score += wordCount(answer) === wordCount(option) ? 1.5 : -1;

  // Similar length, so the right answer does not stand out.
  const la = answer.length;
  const lo = option.length;
  score += 2 * (Math.min(la, lo) / Math.max(la, lo, 1)) - 1;

  // Looks or sounds like the word being studied.
  score += 5 * similarity(tf, cf);
  if (commonPrefixLength(tf, cf) >= 3) score += 1.5;
  if (commonSuffixLength(tf, cf) >= 3) score += 1;

  // False-friend pull: the option resembles the word on the other side.
  if (side === 'native') {
    score += 3 * Math.max(0, similarity(option, target.foreign) - 0.45);
  } else {
    score += 3 * Math.max(0, similarity(option, primaryGloss(target.native)) - 0.45);
  }

  if (cand.topic && target.topic && cand.topic === target.topic) score += 0.5;
  return score;
}

export interface PickOptions {
  count?: number;
  rng?: () => number;
  /** Option texts already used as wrong answers in this session, to avoid showing the same ones over and over. */
  usedCounts?: Map<string, number>;
}

export interface PickedDistractor {
  /** The text on the button. */
  text: string;
  /** The wrong option as a word pair, so the feedback can say what it really means. */
  foreign: string;
  native: string;
}

/**
 * Choose the wrong answers for a multiple-choice question.
 * `side` is the language of the answer buttons.
 * Never returns something that would also be a correct answer.
 */
export function pickDistractorPairs(
  target: WordView,
  candidates: Candidate[],
  side: 'native' | 'foreign',
  options: PickOptions = {}
): PickedDistractor[] {
  const count = options.count ?? 3;
  const rng = options.rng ?? Math.random;
  const used = options.usedCounts;

  const correctNative = altKeys(target.native, target.nativeSynonyms);
  const correctForeign = altKeys(target.foreign, target.foreignSynonyms);

  const scored: Array<PickedDistractor & { key: string; score: number }> = [];
  const seen = new Set<string>();

  for (const cand of candidates) {
    const candNative = altKeys(cand.native);
    const candForeign = altKeys(cand.foreign);
    // A candidate that shares a meaning or a spelling with the target would be a second right answer.
    if (overlaps(candNative, correctNative) || overlaps(candForeign, correctForeign)) continue;

    const text = side === 'native' ? primaryGloss(cand.native) : cand.foreign.trim();
    const key = normalizeLoose(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    let score = confusability(target, cand, side);
    score -= 2.5 * (used?.get(key) || 0);
    score += (rng() - 0.5) * 2.4;
    scored.push({ text, key, score, foreign: cand.foreign.trim(), native: primaryGloss(cand.native) });
  }

  scored.sort((a, b) => b.score - a.score);
  const picked = scored.slice(0, count);
  if (used) picked.forEach((p) => used.set(p.key, (used.get(p.key) || 0) + 1));
  return picked.map(({ text, foreign, native }) => ({ text, foreign, native }));
}

export function pickDistractors(
  target: WordView,
  candidates: Candidate[],
  side: 'native' | 'foreign',
  options: PickOptions = {}
): string[] {
  return pickDistractorPairs(target, candidates, side, options).map((p) => p.text);
}
