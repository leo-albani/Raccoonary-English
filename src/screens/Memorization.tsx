import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Ear, Flame, List, Turtle, Volume2, X } from 'lucide-react';
import { Mascot } from '../mascot/Mascot';
import { ExerciseError, UserProfile, VocabItem } from '../types';
import { evaluateUserAnswer } from '../services/gemini';
import { calculateNextReview, LEITNER_DELAYS, repeatSameBox } from '../services/leitner';
import { fetchConfusables, Confusable } from '../services/reviewApi';
import { canSpeak, speak, stopSpeaking } from '../services/speech';
import { canListenNow, pauseListening, playSound } from '../services/sound';
import { haptic } from '../services/haptics';
import { Confetti, CountUp } from '../ui/Confetti';
import { TanaManager } from '../components/TanaManager';
import { TailProgress } from '../ui/TailRings';
import { NATIVE_LANGUAGES, TARGET_LANGUAGES } from '../data/languages';
import { gradeTyped, sameAnswer } from '../engine/checkAnswer';
import { viewOf } from '../engine/distractors';
import {
  buildErrorExercise,
  buildQueue,
  buildVocabExercise,
  Card,
  dueItems,
  Exercise,
  isMultipleChoice,
  requeue,
  ReviewMode,
} from '../engine/session';
import { normalizeLoose, primaryGloss } from '../engine/text';

export type { ReviewMode };

interface MemorizationProps {
  vocabItems: VocabItem[];
  exerciseErrors?: ExerciseError[];
  onSaveItem: (item: VocabItem) => void;
  onSaveExerciseError?: (item: ExerciseError) => void;
  onDeleteItem: (itemId: string) => void;
  onDeleteExerciseError?: (errorId: string) => void;
  onSessionComplete: (acornsEarned: number) => void;
  onBackToHome: () => void;
  /** Tells the shell to hide the bottom bar while a session is running. */
  onImmersiveChange?: (immersive: boolean) => void;
  userProfile?: UserProfile;
  t?: (key: string, params?: Record<string, string | number>) => string;
}

type Phase = 'launcher' | 'preparing' | 'question' | 'feedback' | 'summary';
type Outcome = 'right' | 'almost' | 'wrong';

const DAY_MS = 24 * 60 * 60 * 1000;
const ACORNS_PER_WORD = 5;

function daysLabel(box: number): string {
  const days = Math.round((LEITNER_DELAYS[box] || DAY_MS) / DAY_MS);
  return days === 1 ? 'domani' : `tra ${days} giorni`;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const Memorization: React.FC<MemorizationProps> = ({
  vocabItems,
  exerciseErrors = [],
  onSaveItem,
  onSaveExerciseError,
  onDeleteItem,
  onDeleteExerciseError,
  onSessionComplete,
  onBackToHome,
  onImmersiveChange,
  userProfile,
}) => {
  const nativeLang = userProfile?.nativeLanguage || 'it';
  const targetLang = userProfile?.activeProfileId || 'en';
  const foreignName = (TARGET_LANGUAGES.find((l) => l.code === targetLang)?.name || 'inglese').toLowerCase();
  const nativeName = (NATIVE_LANGUAGES.find((l) => l.code === nativeLang)?.name || 'italiano').toLowerCase();
  const speechOk = useMemo(() => canSpeak(), []);

  const [phase, setPhase] = useState<Phase>('launcher');
  const [mode, setMode] = useState<ReviewMode>('all');
  const [size, setSize] = useState<10 | 20>(20);
  const [showTana, setShowTana] = useState(false);

  const [queue, setQueue] = useState<Card[]>([]);
  const [index, setIndex] = useState(0);
  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [typed, setTyped] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [note, setNote] = useState('');
  const [nextReview, setNextReview] = useState('');

  const [answered, setAnswered] = useState(0);
  const [firstTryRight, setFirstTryRight] = useState(0);
  const [missed, setMissed] = useState<Array<{ id: string; foreign: string; native: string }>>([]);
  /** Right answers in a row, and the milestone to cheer when one is reached. */
  const [run, setRun] = useState(0);
  const [combo, setCombo] = useState(0);

  // Latest data by id, so answers always update the freshest copy of a word.
  const vocabRef = useRef<Map<string, VocabItem>>(new Map());
  const errorsRef = useRef<Map<string, ExerciseError>>(new Map());
  vocabRef.current = new Map(vocabItems.map((v) => [v.id, v]));
  errorsRef.current = new Map(exerciseErrors.map((e) => [e.id, e]));

  const aiTraps = useRef<Record<string, Confusable[]>>({});
  const usedOptions = useRef<Map<string, number>>(new Map());
  /** What the last answer changed, so "it was right" can undo it. */
  const undo = useRef<{ card: Card; before?: VocabItem | ExerciseError; retryKey?: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(
    () => () => {
      stopSpeaking();
      onImmersiveChange?.(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const now = Date.now();
  const dueVocab = useMemo(() => dueItems(vocabItems, now), [vocabItems, phase]); // eslint-disable-line react-hooks/exhaustive-deps
  const dueErrors = useMemo(() => dueItems(exerciseErrors, now), [exerciseErrors, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const withTraps = (item: VocabItem): VocabItem =>
    item.confusables?.length || !aiTraps.current[item.id] ? item : { ...item, confusables: aiTraps.current[item.id] };

  const makeExercise = (card: Card): Exercise | null => {
    if (card.source === 'vocab') {
      const item = vocabRef.current.get(card.itemId);
      if (!item) return null;
      return buildVocabExercise(card, withTraps(item), {
        nativeLang,
        tana: vocabItems.map((v) => viewOf(v, nativeLang)),
        rng: Math.random,
        usedCounts: usedOptions.current,
        canSpeak: speechOk && canListenNow(),
        useBank: targetLang === 'en' && nativeLang === 'it',
        nativeName,
        foreignName,
      });
    }
    const err = errorsRef.current.get(card.itemId);
    return err ? buildErrorExercise(card, err, Math.random) : null;
  };

  const showCard = (cards: Card[], at: number) => {
    let i = at;
    let built: Exercise | null = null;
    while (i < cards.length && !(built = makeExercise(cards[i]))) i++;
    if (!built) {
      finish();
      return;
    }
    setIndex(i);
    setExercise(built);
    setTyped('');
    setChosen(null);
    setOutcome(null);
    setNote('');
    setNextReview('');
    setPhase('question');
    if (built.kind === 'listen_type' && built.speak) speak(built.speak, targetLang);
  };

  // One request per batch of words: wrong answers written for each word, then saved on the word for good.
  const trapsAsked = useRef(new Set<string>());
  const ensureTraps = (items: VocabItem[]): Promise<void> => {
    const need = items.filter((v) => !v.confusables?.length && !aiTraps.current[v.id] && !trapsAsked.current.has(v.id)).slice(0, 24);
    if (!need.length) return Promise.resolve();
    need.forEach((v) => trapsAsked.current.add(v.id));
    return fetchConfusables(
      need.map((v) => {
        const view = viewOf(v, nativeLang);
        return { id: v.id, term: view.foreign, translation: view.native };
      }),
      foreignName,
      nativeName
    )
      .then((result) => {
        Object.entries(result).forEach(([id, traps]) => {
          aiTraps.current[id] = traps;
          const latest = vocabRef.current.get(id);
          if (latest && !latest.confusables?.length) onSaveItem({ ...latest, confusables: traps });
        });
      })
      .catch(() => {
        need.forEach((v) => trapsAsked.current.delete(v.id));
      });
  };
  // Asked for as soon as the screen opens, so they are there before the first question.
  useEffect(() => {
    ensureTraps(dueItems(vocabItems, Date.now()));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    const cards = buildQueue({
      vocab: vocabItems,
      errors: exerciseErrors,
      mode,
      size,
      now: Date.now(),
      ctx: { rng: Math.random, canSpeak: speechOk && canListenNow(), nativeLang },
    });
    if (!cards.length) return;
    playSound('review');
    onImmersiveChange?.(true);
    setQueue(cards);
    setAnswered(0);
    setFirstTryRight(0);
    setMissed([]);
    setRun(0);
    setCombo(0);
    usedOptions.current = new Map();
    setPhase('preparing');

    // Wrong answers written for each word are asked for when the screen opens (see below), not here:
    // the session starts at once and each card uses the ones that have arrived by the time it is shown.
    const needTraps = cards
      .filter((c) => c.source === 'vocab')
      .map((c) => vocabRef.current.get(c.itemId))
      .filter((v): v is VocabItem => Boolean(v));
    await Promise.race([ensureTraps(needTraps), sleep(350)]);
    showCard(cards, 0);
  };

  const finish = () => {
    stopSpeaking();
    setPhase('summary');
    onImmersiveChange?.(false);
    playSound('sessionComplete');
    haptic.win();
  };

  // Acorns are credited once, when the summary appears.
  const credited = useRef(false);
  useEffect(() => {
    if (phase === 'summary' && !credited.current) {
      credited.current = true;
      onSessionComplete(firstTryRight * ACORNS_PER_WORD);
    }
    if (phase === 'preparing') credited.current = false;
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const applySchedule = (card: Card, result: Outcome) => {
    if (card.attempt > 0) return;
    const stamp = Date.now();
    if (card.source === 'vocab') {
      const item = vocabRef.current.get(card.itemId);
      if (!item) return;
      undo.current = { ...(undo.current || { card }), card, before: item };
      let box = item.box;
      let nextReviewAt = item.nextReviewAt;
      if (result === 'wrong') ({ box, nextReviewAt } = calculateNextReview(item.box, false));
      else if (!card.practice) ({ box, nextReviewAt } = result === 'right' ? calculateNextReview(item.box, true) : repeatSameBox(item.box));
      onSaveItem({
        ...withTraps(item),
        box,
        nextReviewAt,
        lastReviewedAt: stamp,
        correctStreak: result === 'wrong' ? 0 : item.correctStreak + 1,
        wrongCount: result === 'wrong' ? item.wrongCount + 1 : item.wrongCount,
      });
      setNextReview(
        result === 'wrong'
          ? 'La rivedi tra poco, poi torna domani.'
          : card.practice
          ? 'Allenamento libero: la scadenza non cambia.'
          : result === 'almost'
          ? `Resta nella stessa scatola, torna ${daysLabel(box)}.`
          : `Prossimo ripasso ${daysLabel(box)}.`
      );
    } else if (onSaveExerciseError) {
      const err = errorsRef.current.get(card.itemId);
      if (!err) return;
      undo.current = { ...(undo.current || { card }), card, before: err };
      const { box, nextReviewAt } =
        result === 'wrong' || !card.practice ? calculateNextReview(err.box, result !== 'wrong') : err;
      onSaveExerciseError({
        ...err,
        box,
        nextReviewAt,
        lastReviewedAt: stamp,
        correctStreak: result === 'wrong' ? 0 : (err.correctStreak || 0) + 1,
        wrongCount: result === 'wrong' ? err.wrongCount + 1 : err.wrongCount,
      });
      setNextReview(result === 'wrong' ? 'Lo rivedi tra poco, poi torna domani.' : `Prossimo ripasso ${daysLabel(box)}.`);
    }
  };

  const settle = (result: Outcome, message: string) => {
    const card = queue[index];
    undo.current = { card };
    applySchedule(card, result);

    if (card.attempt === 0) {
      setAnswered((n) => n + 1);
      if (result !== 'wrong') setFirstTryRight((n) => n + 1);
    }
    if (result === 'wrong') {
      if (card.attempt === 0 && card.source === 'vocab') {
        const item = vocabRef.current.get(card.itemId);
        if (item) {
          const view = viewOf(item, nativeLang);
          setMissed((list) => (list.some((m) => m.id === item.id) ? list : [...list, { id: item.id, foreign: view.foreign, native: view.native }]));
        }
      }
      if (card.attempt < 2) {
        const next = requeue(queue, index, card);
        undo.current.retryKey = next.find((c, i) => i > index && c.itemId === card.itemId && c.attempt === card.attempt + 1)?.key;
        setQueue(next);
      }
    }

    playSound(result === 'wrong' ? 'review' : 'correct');
    if (result === 'wrong') {
      haptic.wrong();
      setRun(0);
    } else {
      haptic.right();
      const streak = run + 1;
      setRun(streak);
      if (streak === 3 || streak === 5 || streak % 10 === 0) setCombo(streak);
    }
    setOutcome(result);
    setNote(message);
    setPhase('feedback');
  };

  const answerChoice = (option: string) => {
    if (!exercise || phase !== 'question') return;
    setChosen(option);
    if (sameAnswer(option, exercise.answer)) settle('right', '');
    else settle('wrong', exercise.optionNotes?.[option] || '');
  };

  const answerTyped = async () => {
    if (!exercise || phase !== 'question' || checking || !typed.trim()) return;
    const grade = gradeTyped(typed, exercise.accepted, exercise.openEnded);

    if (grade.verdict === 'correct') {
      // In a gap the base form is understood but the sentence needs the inflected one.
      const needsInflection =
        exercise.kind === 'cloze_type' && normalizeLoose(grade.closest) !== normalizeLoose(exercise.answer);
      if (needsInflection) settle('almost', `La parola è quella, ma nella frase va scritta \u201C${exercise.answer}\u201D.`);
      else settle('right', '');
      return;
    }
    if (grade.verdict === 'typo') {
      if (exercise.strictSpelling) settle('almost', `Hai scritto \u201C${typed.trim()}\u201D. Si scrive \u201C${grade.closest}\u201D.`);
      else settle('right', `Occhio alla battitura: \u201C${grade.closest}\u201D.`);
      return;
    }
    if (grade.verdict === 'unsure') {
      // A different word that may still be a valid translation: ask for a second opinion.
      setChecking(true);
      try {
        const card = queue[index];
        const item = vocabRef.current.get(card.itemId);
        const verdict = await evaluateUserAnswer(exercise.prompt, exercise.answer, typed, item?.synonyms || []);
        if (verdict.corretto) settle('right', `\u201C${typed.trim()}\u201D va bene. In tana è salvata come \u201C${primaryGloss(exercise.answer)}\u201D.`);
        else settle('wrong', '');
      } finally {
        setChecking(false);
      }
      return;
    }
    settle('wrong', '');
  };

  const dontKnow = () => {
    if (phase !== 'question' || checking) return;
    settle('wrong', '');
  };

  /** The learner says the marked-wrong answer was acceptable: undo the demotion and count it. */
  const itWasRight = () => {
    const last = undo.current;
    if (!last || outcome !== 'wrong') return;
    if (last.card.attempt === 0 && last.before) {
      if (last.card.source === 'vocab') {
        const before = last.before as VocabItem;
        const { box, nextReviewAt } = last.card.practice ? before : calculateNextReview(before.box, true);
        onSaveItem({ ...withTraps(before), box, nextReviewAt, lastReviewedAt: Date.now(), correctStreak: before.correctStreak + 1 });
        setNextReview(last.card.practice ? 'Allenamento libero: la scadenza non cambia.' : `Prossimo ripasso ${daysLabel(box)}.`);
        setMissed((list) => list.filter((m) => m.id !== before.id));
      } else if (onSaveExerciseError) {
        const before = last.before as ExerciseError;
        const { box, nextReviewAt } = calculateNextReview(before.box, true);
        onSaveExerciseError({ ...before, box, nextReviewAt, lastReviewedAt: Date.now(), correctStreak: (before.correctStreak || 0) + 1 });
        setNextReview(`Prossimo ripasso ${daysLabel(box)}.`);
      }
      setFirstTryRight((n) => n + 1);
    }
    if (last.retryKey) setQueue((q) => q.filter((c) => c.key !== last.retryKey));
    undo.current = null;
    setOutcome('right');
    setNote('Segnata come giusta.');
  };

  const goNext = () => {
    stopSpeaking();
    if (index + 1 < queue.length) showCard(queue, index + 1);
    else finish();
  };

  const leave = () => {
    stopSpeaking();
    onImmersiveChange?.(false);
    setPhase('launcher');
  };

  // Enter moves on from the feedback sheet.
  useEffect(() => {
    if (phase !== 'feedback') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !e.repeat) {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (phase === 'question' && exercise && !isMultipleChoice(exercise.kind)) inputRef.current?.focus({ preventScroll: true });
  }, [phase, exercise]);

  /* ---------- Launcher ---------- */

  if (phase === 'launcher') {
    const practiceCount = Math.min(size, vocabItems.length);
    const modes: Array<{ id: ReviewMode; title: string; note: string; count: number }> = [
      { id: 'all', title: 'Tutto quello che scade oggi', note: 'Parole ed errori insieme', count: dueVocab.length + dueErrors.length },
      { id: 'vocab_only', title: 'Solo parole', note: 'Dalla tua tana', count: dueVocab.length },
      { id: 'errors_only', title: 'Solo errori', note: 'Quelli fatti in grammatica, letture e test', count: dueErrors.length },
      { id: 'practice', title: 'Allenamento libero', note: 'Le parole più deboli, senza spostare le scadenze', count: practiceCount },
    ];
    const selected = modes.find((m) => m.id === mode)!;
    const sessionCount = Math.min(selected.count, size);
    const nothingDue = dueVocab.length + dueErrors.length === 0;

    return (
      <div className="max-w-xl mx-auto px-5 pt-[max(env(safe-area-inset-top),1.25rem)] pb-44">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold">Ripasso</h1>
          <button
            type="button"
            onClick={() => setShowTana(true)}
            className="flex items-center gap-1.5 h-10 px-3 rounded-full border border-edge bg-surface text-sm font-bold cursor-pointer"
          >
            <List className="w-4 h-4" />
            Le mie parole
          </button>
        </div>

        <div className="flex items-center gap-3.5 mt-5">
          <Mascot pose={nothingDue ? 'happy' : 'reading'} size={72} disableEntrance />
          <p className="text-base leading-snug">
            {vocabItems.length === 0 && exerciseErrors.length === 0
              ? 'La tana è vuota. Aggiungi qualche parola e torno a interrogarti.'
              : nothingDue
              ? 'Oggi non scade niente. Se vuoi, ti alleno sulle parole più deboli.'
              : 'Più conosci una parola, più te la faccio sudare: prima scegli, poi completi, poi la scrivi tu.'}
          </p>
        </div>

        <fieldset className="mt-6">
          <legend className="text-sm font-bold text-muted mb-2">Cosa ripassiamo</legend>
          <div className="bg-surface rounded-[20px] border border-edge divide-y divide-edge overflow-hidden shadow-card">
            {modes.map((m) => {
              const active = m.id === mode;
              return (
                <label
                  key={m.id}
                  className={`flex items-center gap-3 px-4 py-3.5 cursor-pointer ${m.count === 0 ? 'opacity-50' : ''} ${active ? 'bg-primary/8' : ''}`}
                >
                  <input
                    type="radio"
                    name="review-mode"
                    className="sr-only"
                    checked={active}
                    onChange={() => setMode(m.id)}
                  />
                  <span
                    className={`shrink-0 w-5 h-5 rounded-full border-2 flex items-center justify-center ${active ? 'border-primary' : 'border-line/50'}`}
                    aria-hidden="true"
                  >
                    {active && <span className="w-2.5 h-2.5 rounded-full bg-primary" />}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold leading-tight">{m.title}</span>
                    <span className="block text-sm text-muted mt-0.5">{m.note}</span>
                  </span>
                  <span className="text-lg font-bold tabular-nums">{m.count}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="mt-5">
          <legend className="text-sm font-bold text-muted mb-2">Quante domande</legend>
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-ink/6">
            {([10, 20] as const).map((n) => (
              <label
                key={n}
                className={`h-11 rounded-xl flex items-center justify-center font-bold cursor-pointer transition-colors ${
                  size === n ? 'bg-surface shadow-card text-ink' : 'text-muted'
                }`}
              >
                <input type="radio" name="review-size" className="sr-only" checked={size === n} onChange={() => setSize(n)} />
                {n === 10 ? 'Breve, 10' : 'Completa, 20'}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="fixed bottom-16 inset-x-0 z-30 pb-[env(safe-area-inset-bottom)] pointer-events-none">
          <div className="max-w-xl mx-auto px-5 pb-3 pt-6 bg-gradient-to-t from-ground via-ground to-transparent pointer-events-auto">
            <button type="button" onClick={start} disabled={sessionCount === 0} className="btn-zucca w-full text-base">
              {sessionCount === 0 ? 'Niente da ripassare qui' : `Inizia, ${sessionCount} ${sessionCount === 1 ? 'domanda' : 'domande'}`}
            </button>
          </div>
        </div>

        {showTana && (
          <div className="fixed inset-0 z-50 bg-black/60 p-3 overflow-y-auto flex items-start justify-center animate-fade-in">
            <div className="w-full max-w-3xl my-auto">
              <TanaManager
                vocabItems={vocabItems}
                exerciseErrors={exerciseErrors}
                onDeleteItem={onDeleteItem}
                onDeleteExerciseError={onDeleteExerciseError}
                onClose={() => setShowTana(false)}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  /* ---------- Summary ---------- */

  if (phase === 'summary') {
    const stillDue = dueVocab.length + dueErrors.length;
    const perfect = answered > 0 && firstTryRight === answered;
    return (
      <div className="max-w-xl mx-auto pb-28 animate-screen">
        {answered > 0 && firstTryRight / answered >= 0.7 && <Confetti />}
        <header className="bg-tela text-[#1c2740] rounded-b-[28px] px-5 pb-6 pt-[max(env(safe-area-inset-top),1.25rem)] text-center">
          <Mascot pose={perfect ? 'happy' : 'greeting'} size={170} variant="blend" mood="cheer" className="mx-auto" />
          <h1 className="text-[2rem] leading-tight font-bold mt-1">{perfect ? 'Nemmeno un errore' : 'Sessione finita'}</h1>
          <div className="grid grid-cols-2 gap-3 mt-4 text-left">
            <div className="rounded-2xl bg-white/65 px-4 py-3">
              <p className="text-3xl font-bold tabular-nums leading-none">
                <CountUp to={firstTryRight} />
                <span className="text-lg opacity-60"> / {answered}</span>
              </p>
              <p className="text-sm opacity-70 mt-1">al primo colpo</p>
            </div>
            <div className="rounded-2xl bg-[#e2a129] text-[#2a1e00] px-4 py-3">
              <p className="text-3xl font-bold tabular-nums leading-none">
                +<CountUp to={firstTryRight * ACORNS_PER_WORD} />
              </p>
              <p className="text-sm opacity-80 mt-1">ghiande</p>
            </div>
          </div>
        </header>

        <div className="px-5 mt-6 space-y-6">
          {missed.length > 0 && (
            <section>
              <h2 className="text-lg font-bold mb-2">Da tenere d'occhio</h2>
              <ul className="bg-surface rounded-[20px] border border-edge divide-y divide-edge overflow-hidden shadow-card">
                {missed.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="flex-1 min-w-0">
                      <span className="block font-word text-lg font-semibold leading-tight">{m.foreign}</span>
                      <span className="block text-sm text-muted">{m.native}</span>
                    </span>
                    {speechOk && (
                      <button
                        type="button"
                        onClick={() => speak(m.foreign, targetLang)}
                        className="shrink-0 w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center cursor-pointer"
                        aria-label={`Ascolta ${m.foreign}`}
                      >
                        <Volume2 className="w-5 h-5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <p className="text-sm text-muted mt-2">Sono tornate nella prima scatola: le rivedi domani.</p>
            </section>
          )}

          <div className="space-y-2.5">
            {stillDue > 0 && (
              <button type="button" onClick={() => setPhase('launcher')} className="btn-zucca w-full text-base">
                Altro giro, ne restano {stillDue}
              </button>
            )}
            <button type="button" onClick={onBackToHome} className={`${stillDue > 0 ? 'btn-secondary' : 'btn-zucca'} w-full text-base`}>
              Torna a oggi
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ---------- Preparing ---------- */

  if (phase === 'preparing' || !exercise) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-4 px-6 text-center">
        <Mascot pose="digging" size={120} />
        <p className="font-bold">Preparo le domande…</p>
      </div>
    );
  }

  /* ---------- Question and feedback ---------- */

  const card = queue[index];
  const item = card.source === 'vocab' ? vocabRef.current.get(card.itemId) : undefined;
  const view = item ? viewOf(item, nativeLang) : null;
  const locked = phase === 'feedback';
  const multiple = isMultipleChoice(exercise.kind);
  const foreignOptions = exercise.kind === 'choose_word' || exercise.kind === 'cloze_choice';
  const promptSize =
    exercise.prompt.length <= 14 ? 'text-[2.5rem]' : exercise.prompt.length <= 30 ? 'text-3xl' : 'text-xl';

  const sheetTone =
    outcome === 'right'
      ? 'bg-ok-soft text-ok-ink'
      : outcome === 'almost'
      ? 'bg-reward-soft text-reward-ink'
      : 'bg-bad-soft text-bad-ink';

  const errorNote = !view && card.source === 'error' ? errorsRef.current.get(card.itemId)?.spiegazione : '';

  // What was right, why the chosen one was wrong, and when the word comes back.
  const feedbackPanel = outcome && (
    <div role="status" className={`rounded-2xl p-4 animate-rise ${sheetTone}`}>
      <div className="flex items-center gap-3">
        <Mascot
          pose={outcome === 'wrong' ? 'thinking' : 'happy'}
          size={52}
          mood={outcome === 'wrong' ? 'droop' : 'cheer'}
          disableEntrance
          className="shrink-0 -my-1"
        />
        <h2 className="flex-1 text-xl font-bold">{outcome === 'right' ? 'Giusto' : outcome === 'almost' ? 'Quasi' : 'Non ancora'}</h2>
        {view && speechOk && (
          <button
            type="button"
            onClick={() => speak(view.foreign, targetLang)}
            className="w-10 h-10 -my-1 rounded-full bg-surface/70 flex items-center justify-center cursor-pointer"
            aria-label="Ascolta la parola"
          >
            <Volume2 className="w-5 h-5" />
          </button>
        )}
      </div>
      <div className="mt-1 text-ink">
        {view ? (
          <p className="leading-snug">
            <span className="font-word text-xl font-semibold">{view.foreign}</span>
            <span className="text-muted"> = </span>
            <span className="font-medium">{view.native}</span>
          </p>
        ) : (
          <p className="font-medium leading-snug">Risposta: {exercise.answer}</p>
        )}
        {exercise.kind === 'verb_form' && item?.formeVerbali && (
          <p className="font-word mt-1">
            {[item.formeVerbali.presente, item.formeVerbali.passato, item.formeVerbali.participio].filter(Boolean).join(', ')}
          </p>
        )}
        {note && <p className="text-sm mt-1.5">{note}</p>}
        {view?.exampleForeign && !exercise.sentence && (
          <p className="text-sm text-muted mt-1.5 font-word italic">{view.exampleForeign}</p>
        )}
        {errorNote && <p className="text-sm text-muted mt-1.5">{errorNote}</p>}
        {nextReview && <p className="text-sm text-muted mt-1.5">{nextReview}</p>}
      </div>
    </div>
  );

  const actions = outcome && (
    <div className="flex items-center gap-2.5">
      {outcome === 'wrong' && (
        <button type="button" onClick={itWasRight} className="btn-secondary h-12 min-h-0 py-0 text-sm">
          Era giusta
        </button>
      )}
      <button
        type="button"
        onClick={goNext}
        autoFocus
        className={`flex-1 h-12 rounded-2xl text-base font-bold cursor-pointer ${
          outcome === 'right' ? 'bg-ok text-white' : outcome === 'almost' ? 'bg-reward text-on-reward' : 'bg-bad text-white'
        }`}
      >
        Continua
      </button>
    </div>
  );

  return (
    <div className="max-w-xl mx-auto min-h-dvh flex flex-col px-5 pt-[max(env(safe-area-inset-top),0.75rem)]">
      {/* Progress: the tail grows as you go */}
      <div className="flex items-center gap-3 h-12">
        <button
          type="button"
          onClick={leave}
          className="shrink-0 w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-muted hover:text-ink cursor-pointer"
          aria-label="Esci dal ripasso"
        >
          <X className="w-6 h-6" />
        </button>
        <TailProgress value={index / queue.length} className="flex-1" label="Avanzamento della sessione" />
        <span className="shrink-0 text-sm font-bold tabular-nums text-muted">
          {index + 1}/{queue.length}
        </span>
      </div>

      {combo > 0 && (
        <div
          key={combo}
          onAnimationEnd={() => setCombo(0)}
          className="pointer-events-none fixed top-16 inset-x-0 z-40 flex justify-center animate-combo"
          role="status"
        >
          <span className="flex items-center gap-2 h-11 px-5 rounded-full bg-reward text-on-reward font-bold text-lg shadow-float">
            <Flame className="w-5 h-5" />
            {combo} di fila
          </span>
        </div>
      )}

      <div key={card.key} className="flex-1 flex flex-col pt-6 pb-[max(env(safe-area-inset-bottom),1.25rem)] animate-screen">
        <p className="text-sm font-bold text-muted">
          {card.attempt > 0 ? 'Riproviamo. ' : ''}
          {exercise.instruction}
        </p>

        {/* Prompt */}
        <div className="mt-3">
          {exercise.kind === 'listen_type' ? (
            <div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => speak(exercise.speak || '', targetLang)}
                className="w-20 h-20 rounded-full bg-primary text-on-primary flex items-center justify-center cursor-pointer active:scale-95 transition-transform shadow-[0_4px_0_var(--primary-deep)]"
                aria-label="Riascolta"
              >
                <Ear className="w-9 h-9" />
              </button>
              <button
                type="button"
                onClick={() => speak(exercise.speak || '', targetLang, { rate: 0.6 })}
                className="h-12 px-4 rounded-full border border-edge bg-surface flex items-center gap-2 font-bold text-sm cursor-pointer"
              >
                <Turtle className="w-5 h-5" />
                Lento
              </button>
            </div>
            {!locked && (
              <button
                type="button"
                onClick={() => {
                  // No listening for a quarter of an hour: this card comes back as a written one.
                  stopSpeaking();
                  pauseListening(15);
                  showCard(queue, index);
                }}
                className="mt-3 h-10 text-sm font-bold text-muted underline underline-offset-4 cursor-pointer"
              >
                Non posso ascoltare ora
              </button>
            )}
            </div>
          ) : exercise.sentence ? (
            <div>
              <p className="font-word text-[1.6rem] leading-snug font-medium text-pretty">
                {exercise.sentence.before}
                <span
                  className={`inline-block align-baseline min-w-[4.5rem] px-1 border-b-[3px] text-center ${
                    locked ? (outcome === 'wrong' ? 'border-bad text-bad-ink' : 'border-ok text-ok-ink') : 'border-primary text-transparent'
                  }`}
                >
                  {locked ? exercise.answer : '\u00A0'}
                </span>
                {exercise.sentence.after}
              </p>
              {exercise.sentence.translation && <p className="text-muted mt-2">{exercise.sentence.translation}</p>}
            </div>
          ) : (
            <div className="flex items-start gap-3">
              <p
                className={`flex-1 min-w-0 leading-[1.12] text-pretty break-words ${promptSize} ${
                  exercise.promptIsForeign && card.source === 'vocab' ? 'font-word font-semibold' : 'font-bold'
                }`}
                lang={exercise.promptIsForeign ? targetLang : nativeLang}
              >
                {exercise.prompt}
              </p>
              {exercise.promptIsForeign && card.source === 'vocab' && speechOk && (
                <button
                  type="button"
                  onClick={() => speak(exercise.prompt, targetLang)}
                  className="shrink-0 w-11 h-11 rounded-full bg-primary/10 text-primary flex items-center justify-center cursor-pointer mt-1"
                  aria-label="Ascolta la parola"
                >
                  <Volume2 className="w-5 h-5" />
                </button>
              )}
            </div>
          )}
          {exercise.context && exercise.kind !== 'listen_type' && <p className="text-muted mt-2">{exercise.context}</p>}
        </div>

        {/* Answer. Choices sit at the bottom for the thumb; typing sits under the prompt, clear of the keyboard. */}
        {multiple && exercise.options ? (
          <>
            <div className="flex-1 flex flex-col justify-end py-4 min-h-4">{locked && feedbackPanel}</div>
            <div className="space-y-2.5">
              {exercise.options.map((option) => {
                const isAnswer = sameAnswer(option, exercise.answer);
                const isChosen = chosen === option;
                let tone = 'bg-surface border-edge text-ink shadow-[0_3px_0_var(--edge)] active:translate-y-[3px] active:shadow-none';
                if (locked) {
                  if (isAnswer) tone = 'bg-ok-soft border-ok text-ok-ink';
                  else if (isChosen) tone = 'bg-bad-soft border-bad text-bad-ink animate-shake';
                  else tone = 'bg-surface border-edge text-ink opacity-45';
                }
                return (
                  <button
                    key={option}
                    type="button"
                    disabled={locked}
                    onClick={() => answerChoice(option)}
                    className={`w-full min-h-[3.5rem] px-4 py-3 rounded-2xl border-[1.5px] text-left text-lg leading-snug flex items-center gap-3 cursor-pointer transition-[transform,box-shadow,opacity] ${tone} ${
                      foreignOptions ? 'font-word font-semibold' : 'font-medium'
                    }`}
                  >
                    <span className="flex-1 min-w-0 break-words">{option}</span>
                    {locked && isAnswer && <Check className="w-5 h-5 shrink-0" />}
                    {locked && isChosen && !isAnswer && <X className="w-5 h-5 shrink-0" />}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 h-12">
              {locked ? (
                actions
              ) : (
                <button type="button" onClick={dontKnow} className="w-full h-12 text-sm font-bold text-muted cursor-pointer">
                  Non lo so
                </button>
              )}
            </div>
          </>
        ) : (
          <form
            className="mt-5"
            onSubmit={(e) => {
              e.preventDefault();
              answerTyped();
            }}
          >
            {exercise.mask && !locked && (
              <p className="font-word text-2xl tracking-[0.3em] text-muted mb-2" aria-label="Lettere della risposta">
                {exercise.mask}
              </p>
            )}
            <input
              ref={inputRef}
              type="text"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              disabled={locked || checking}
              placeholder={exercise.strictSpelling ? `Scrivi in ${foreignName}` : `Scrivi in ${nativeName}`}
              lang={exercise.strictSpelling ? targetLang : nativeLang}
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="done"
              className={`input-tana text-xl h-14 ${exercise.strictSpelling ? 'font-word font-semibold' : 'font-medium'} ${
                locked ? (outcome === 'right' ? 'border-ok!' : outcome === 'almost' ? 'border-reward!' : 'border-bad!') : ''
              }`}
            />
            {locked ? (
              <div className="mt-3 space-y-3">
                {feedbackPanel}
                {actions}
              </div>
            ) : (
              <div className="flex items-center gap-2.5 mt-3">
                <button type="button" onClick={dontKnow} disabled={checking} className="btn-secondary text-sm">
                  Non lo so
                </button>
                <button type="submit" disabled={!typed.trim() || checking} className="btn-zucca flex-1 text-base">
                  {checking ? 'Controllo…' : 'Controlla'}
                </button>
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
};
