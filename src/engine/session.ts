import { ExerciseError, VocabItem } from '../types';
import { acceptedAnswers } from './checkAnswer';
import { collectCandidates, pickDistractorPairs, viewOf, WordView } from './distractors';
import { normalizeLoose, primaryGloss, shuffle, splitAlternatives } from './text';

/**
 * Exercise ladder. The better a word is known (higher box), the more the learner has to
 * produce instead of recognise. The old app picked the format by position in the list.
 */
export type ExerciseKind =
  | 'choose_meaning' // see the word, pick its meaning
  | 'choose_word' // see the meaning, pick the word
  | 'cloze_choice' // sentence with a gap, pick the word
  | 'type_meaning' // see the word, type its meaning
  | 'cloze_type' // sentence with a gap, type the word
  | 'listen_type' // hear the word, write it
  | 'type_word' // see the meaning, type the word
  | 'verb_form' // base form, type the past or participle
  | 'error_choice'
  | 'error_type';

export type VerbFormType = 'passato' | 'participio';

export interface Card {
  key: string;
  source: 'vocab' | 'error';
  itemId: string;
  kind: ExerciseKind;
  /** 0 on the first showing; retries after a mistake do not touch the schedule again. */
  attempt: number;
  /** Free practice: the word was not due, so a right answer must not promote it. */
  practice: boolean;
  verbForm?: VerbFormType;
}

export interface Exercise {
  kind: ExerciseKind;
  instruction: string;
  /** Big text on the card (empty for listening). */
  prompt: string;
  promptIsForeign: boolean;
  /** Small line under the prompt. */
  context?: string;
  sentence?: { before: string; after: string; translation: string };
  options?: string[];
  /** For each wrong option, what it really means (or which word it really translates). */
  optionNotes?: Record<string, string>;
  /** What is shown as the right answer. */
  answer: string;
  accepted: string[];
  /** Letter mask such as "r___ __". */
  mask?: string;
  /** Text to read aloud when the card appears. */
  speak?: string;
  /** Free translation: synonyms are possible, the AI may give a second opinion. */
  openEnded: boolean;
  /** The learner is writing in the studied language, so spelling matters. */
  strictSpelling: boolean;
}

const MULTIPLE_CHOICE: ExerciseKind[] = ['choose_meaning', 'choose_word', 'cloze_choice', 'error_choice'];
export const isMultipleChoice = (kind: ExerciseKind) => MULTIPLE_CHOICE.includes(kind);

const stripTo = (s: string) => s.trim().replace(/^to\s+/i, '');

const SUFFIXES = ['', 's', 'es', 'ed', 'd', 'ing', 'ly', 'er', 'est'];

/** Inflected forms a base word may take inside a sentence (regular morphology only). */
function surfaceForms(base: string): Set<string> {
  const b = base.toLowerCase();
  const forms = new Set<string>(SUFFIXES.map((s) => b + s));
  if (b.endsWith('e')) ['ing', 'ed', 'er', 'est'].forEach((s) => forms.add(b.slice(0, -1) + s));
  if (b.endsWith('y')) ['ies', 'ied', 'ier', 'iest', 'ily'].forEach((s) => forms.add(b.slice(0, -1) + s));
  const last = b[b.length - 1];
  if (b.length >= 3 && /[bdgmnprt]/.test(last)) ['ing', 'ed', 'er', 'est'].forEach((s) => forms.add(b + last + s));
  return forms;
}

export interface Cloze {
  before: string;
  gap: string;
  after: string;
}

/** Find the studied word inside its example sentence so it can be blanked out. */
export function findCloze(foreign: string, example: string, extraForms: string[] = []): Cloze | null {
  if (!foreign || !example) return null;
  const words = normalizeLoose(foreign).split(' ').filter(Boolean);
  if (!words.length || words.length > 4) return null;

  const tokens: Array<{ text: string; start: number; end: number }> = [];
  const re = /[A-Za-z][A-Za-z'’-]*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(example))) tokens.push({ text: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length });

  const firstForms = surfaceForms(words[0]);
  extraForms.forEach((f) => splitAlternatives(f).forEach((x) => firstForms.add(normalizeLoose(x))));

  for (let i = 0; i < tokens.length; i++) {
    if (!firstForms.has(tokens[i].text)) continue;
    let ok = true;
    for (let k = 1; k < words.length; k++) {
      if (!tokens[i + k] || tokens[i + k].text !== words[k]) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    const start = tokens[i].start;
    const end = tokens[i + words.length - 1].end;
    return { before: example.slice(0, start), gap: example.slice(start, end), after: example.slice(end) };
  }
  return null;
}

function letterMask(answer: string, showFirst: boolean): string {
  return stripTo(answer)
    .split(' ')
    .map((w, wi) =>
      w
        .split('')
        .map((ch, ci) => (/[a-zA-Z]/.test(ch) ? (showFirst && wi === 0 && ci === 0 ? ch : '_') : ch))
        .join('')
    )
    .join(' ');
}

function hasIrregularForms(item: VocabItem): boolean {
  const f = item.formeVerbali;
  return Boolean(f && item.tipoVerbo === 'irregolare' && (f.passato || f.participio));
}

export interface PlanContext {
  rng: () => number;
  /** The browser can read text aloud in the studied language. */
  canSpeak: boolean;
  nativeLang: string;
}

/** Decide the exercise format for a word from how well it is known. */
export function planKind(item: VocabItem, ctx: PlanContext): { kind: ExerciseKind; verbForm?: VerbFormType } {
  const view = viewOf(item, ctx.nativeLang);
  const box = Math.min(5, Math.max(1, item.box || 1));
  const cloze = findCloze(view.foreign, view.exampleForeign, verbExtraForms(item));
  const clozeIsBaseForm = Boolean(cloze && normalizeLoose(cloze.gap) === normalizeLoose(view.foreign));
  const r = ctx.rng();

  if (box >= 2 && hasIrregularForms(item) && r < 0.3) {
    const f = item.formeVerbali!;
    const verbForm: VerbFormType = f.passato && (!f.participio || ctx.rng() < 0.5) ? 'passato' : 'participio';
    return { kind: 'verb_form', verbForm };
  }

  if (box === 1) return { kind: 'choose_meaning' };
  if (box === 2) {
    if (clozeIsBaseForm && r < 0.6) return { kind: 'cloze_choice' };
    return { kind: r < 0.8 ? 'choose_word' : 'type_meaning' };
  }
  if (box === 3) {
    if (cloze && r < 0.5) return { kind: 'cloze_type' };
    if (ctx.canSpeak && r < 0.75) return { kind: 'listen_type' };
    return { kind: 'type_meaning' };
  }
  if (box === 4) {
    if (ctx.canSpeak && r < 0.3) return { kind: 'listen_type' };
    if (cloze && r < 0.55) return { kind: 'cloze_type' };
    return { kind: 'type_word' };
  }
  return { kind: 'type_word' };
}

function verbExtraForms(item: VocabItem): string[] {
  const f = item.formeVerbali;
  if (!f) return [];
  return [f.presente, f.passato, f.participio].filter(Boolean) as string[];
}

export type ReviewMode = 'all' | 'vocab_only' | 'errors_only' | 'practice';

export interface QueueInput {
  vocab: VocabItem[];
  errors: ExerciseError[];
  mode: ReviewMode;
  size: number;
  now: number;
  ctx: PlanContext;
}

export function dueItems<T extends { nextReviewAt: number }>(items: T[], now: number): T[] {
  return items.filter((i) => i.nextReviewAt <= now).sort((a, b) => a.nextReviewAt - b.nextReviewAt);
}

/**
 * Build the session. Only words that are really due are reviewed for the schedule.
 * (The old version padded the session with words that were not due and promoted them anyway.)
 * 'practice' takes the weakest words and never promotes them.
 */
export function buildQueue(input: QueueInput): Card[] {
  const { vocab, errors, mode, size, now, ctx } = input;
  const cards: Card[] = [];

  const vocabCard = (item: VocabItem, practice: boolean): Card => {
    const plan = planKind(item, ctx);
    return { key: `v_${item.id}_0`, source: 'vocab', itemId: item.id, kind: plan.kind, verbForm: plan.verbForm, attempt: 0, practice };
  };
  const errorCard = (item: ExerciseError, practice: boolean): Card => ({
    key: `e_${item.id}_0`,
    source: 'error',
    itemId: item.id,
    kind: item.opzioni && item.opzioni.length >= 2 ? 'error_choice' : 'error_type',
    attempt: 0,
    practice,
  });

  if (mode === 'practice') {
    const weakest = [...vocab].sort(
      (a, b) => a.box - b.box || b.wrongCount - a.wrongCount || (a.lastReviewedAt || 0) - (b.lastReviewedAt || 0)
    );
    weakest.slice(0, size).forEach((item) => cards.push(vocabCard(item, item.nextReviewAt > now)));
    return shuffle(cards, ctx.rng);
  }

  const dueVocab = mode === 'errors_only' ? [] : dueItems(vocab, now);
  const dueErrors = mode === 'vocab_only' ? [] : dueItems(errors, now);

  if (mode === 'all' && dueVocab.length && dueErrors.length) {
    // Keep both kinds in the session, in proportion to how many are waiting.
    const total = dueVocab.length + dueErrors.length;
    const errorSlots = Math.min(dueErrors.length, Math.max(1, Math.round((size * dueErrors.length) / total)));
    const vocabSlots = Math.min(dueVocab.length, size - errorSlots);
    dueVocab.slice(0, vocabSlots).forEach((i) => cards.push(vocabCard(i, false)));
    dueErrors.slice(0, errorSlots).forEach((i) => cards.push(errorCard(i, false)));
  } else {
    dueVocab.slice(0, size).forEach((i) => cards.push(vocabCard(i, false)));
    dueErrors.slice(0, size - cards.length).forEach((i) => cards.push(errorCard(i, false)));
  }
  return shuffle(cards, ctx.rng);
}

/** The card shown again a few questions after a mistake, in an easier format. */
export function retryCard(card: Card): Card {
  const attempt = card.attempt + 1;
  let kind: ExerciseKind = card.kind;
  if (card.source === 'vocab') {
    kind = card.kind === 'choose_meaning' ? 'choose_word' : 'choose_meaning';
  }
  return { ...card, key: `${card.key.replace(/_\d+$/, '')}_${attempt}`, kind, attempt, verbForm: undefined };
}

/** Put a missed card back three questions later (or at the end). */
export function requeue(queue: Card[], currentIndex: number, card: Card, gap = 3): Card[] {
  const next = [...queue];
  const position = Math.min(next.length, currentIndex + 1 + gap);
  next.splice(position, 0, retryCard(card));
  return next;
}

export interface BuildContext {
  nativeLang: string;
  tana: WordView[];
  rng: () => number;
  usedCounts: Map<string, number>;
  canSpeak: boolean;
  useBank: boolean;
  /** Names of the two languages, for the instructions. */
  nativeName: string;
  foreignName: string;
}

const VERB_FORM_LABEL: Record<VerbFormType, string> = {
  passato: 'passato (simple past)',
  participio: 'participio passato',
};

/** Turn a planned card into the concrete question, choosing the wrong answers. */
export function buildVocabExercise(card: Card, item: VocabItem, ctx: BuildContext): Exercise {
  const view = viewOf(item, ctx.nativeLang);
  const candidates = collectCandidates(view, { ai: item.confusables, tana: ctx.tana, useBank: ctx.useBank });
  const notes: Record<string, string> = {};
  const pick = (side: 'native' | 'foreign', strip = false) =>
    pickDistractorPairs(view, candidates, side, { rng: ctx.rng, usedCounts: ctx.usedCounts }).map((p) => {
      const text = strip ? stripTo(p.text) : p.text;
      // "sensibile" is what "sensitive" means; "sensitive" means "sensibile".
      notes[text] = side === 'native' ? `“${p.native}” è il significato di “${p.foreign}”` : `“${p.foreign}” significa “${p.native}”`;
      return text;
    });

  let kind = card.kind;
  const cloze = findCloze(view.foreign, view.exampleForeign, verbExtraForms(item));

  if (kind === 'verb_form') {
    const form = card.verbForm && item.formeVerbali ? item.formeVerbali[card.verbForm] : '';
    if (form && card.verbForm) {
      return {
        kind,
        instruction: `Scrivi il ${VERB_FORM_LABEL[card.verbForm]}`,
        prompt: view.foreign,
        promptIsForeign: true,
        context: primaryGloss(view.native),
        answer: form,
        accepted: acceptedAnswers(form),
        openEnded: false,
        strictSpelling: true,
      };
    }
    kind = 'type_word';
  }

  if (kind === 'listen_type' && !ctx.canSpeak) kind = 'type_word';
  if ((kind === 'cloze_choice' || kind === 'cloze_type') && !cloze) kind = kind === 'cloze_choice' ? 'choose_word' : 'type_word';

  if (kind === 'cloze_choice' && cloze) {
    const wrong = pick('foreign', true);
    if (wrong.length >= 2) {
      const answer = stripTo(view.foreign);
      return {
        kind,
        instruction: 'Completa la frase',
        prompt: '',
        promptIsForeign: true,
        sentence: { before: cloze.before, after: cloze.after, translation: view.exampleNative },
        options: shuffle([answer, ...wrong], ctx.rng),
        optionNotes: notes,
        answer,
        accepted: [answer],
        openEnded: false,
        strictSpelling: false,
      };
    }
    kind = 'cloze_type';
  }

  if (kind === 'choose_meaning') {
    const wrong = pick('native');
    if (wrong.length >= 2) {
      const answer = primaryGloss(view.native);
      return {
        kind,
        instruction: 'Cosa significa?',
        prompt: view.foreign,
        promptIsForeign: true,
        options: shuffle([answer, ...wrong], ctx.rng),
        optionNotes: notes,
        answer,
        accepted: [answer],
        speak: view.foreign,
        openEnded: false,
        strictSpelling: false,
      };
    }
    kind = 'type_meaning';
  }

  if (kind === 'choose_word') {
    const wrong = pick('foreign');
    if (wrong.length >= 2) {
      return {
        kind,
        instruction: `Come si dice in ${ctx.foreignName}?`,
        prompt: view.native,
        promptIsForeign: false,
        options: shuffle([view.foreign.trim(), ...wrong], ctx.rng),
        optionNotes: notes,
        answer: view.foreign.trim(),
        accepted: [view.foreign.trim()],
        openEnded: false,
        strictSpelling: false,
      };
    }
    kind = 'type_word';
  }

  if (kind === 'cloze_type' && cloze) {
    const base = stripTo(view.foreign);
    return {
      kind,
      instruction: 'Scrivi la parola che manca',
      prompt: '',
      promptIsForeign: true,
      sentence: { before: cloze.before, after: cloze.after, translation: view.exampleNative },
      answer: cloze.gap,
      accepted: acceptedAnswers(cloze.gap, [base]),
      mask: letterMask(cloze.gap, true),
      openEnded: false,
      strictSpelling: true,
    };
  }

  if (kind === 'listen_type') {
    return {
      kind,
      instruction: 'Ascolta e scrivi quello che senti',
      prompt: '',
      promptIsForeign: true,
      answer: view.foreign.trim(),
      accepted: acceptedAnswers(view.foreign),
      speak: view.foreign,
      context: primaryGloss(view.native),
      openEnded: false,
      strictSpelling: true,
    };
  }

  if (kind === 'type_meaning') {
    return {
      kind,
      instruction: `Scrivi il significato in ${ctx.nativeName}`,
      prompt: view.foreign,
      promptIsForeign: true,
      answer: view.native,
      accepted: acceptedAnswers(view.native, view.nativeSynonyms),
      speak: view.foreign,
      openEnded: true,
      strictSpelling: false,
    };
  }

  // type_word
  const box = Math.min(5, Math.max(1, item.box || 1));
  return {
    kind: 'type_word',
    instruction: `Scrivi in ${ctx.foreignName}`,
    prompt: view.native,
    promptIsForeign: false,
    answer: view.foreign.trim(),
    accepted: acceptedAnswers(view.foreign, view.foreignSynonyms),
    mask: letterMask(view.foreign, box < 5 || card.attempt > 0),
    openEnded: false,
    strictSpelling: true,
  };
}

export function buildErrorExercise(card: Card, item: ExerciseError, rng: () => number): Exercise {
  const hasOptions = Boolean(item.opzioni && item.opzioni.length >= 2);
  return {
    kind: hasOptions ? 'error_choice' : 'error_type',
    instruction: `Errore da correggere: ${item.argomentoRiferimento}`,
    prompt: item.domanda,
    promptIsForeign: true,
    options: hasOptions ? shuffle(item.opzioni!, rng) : undefined,
    answer: item.rispostaCorretta,
    accepted: [item.rispostaCorretta],
    openEnded: false,
    strictSpelling: false,
  };
}
