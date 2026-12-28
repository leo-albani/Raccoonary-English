import React, { useEffect, useMemo, useRef, useState } from 'react';
import { recordAnswer, recordOverride } from '../services/stats';
import { bank as exerciseBank } from '../services/bank';
import { Rate } from './Rate';
import { Check, Volume2, X } from 'lucide-react';
import { Exercise } from '../types';
import { gradeSentence, normalizeSentence, sameSentence } from '../engine/gradeSentence';
import { shuffle } from '../engine/text';
import { Mascot } from '../mascot/Mascot';
import { haptic } from '../services/haptics';
import { canSpeak, speak } from '../services/speech';
import type { Exercise as ReviewExercise } from '../engine/session';

/**
 * One exercise, the same way everywhere: grammar, scenarios, checkpoints.
 * Choices sit at the bottom for the thumb, typing sits under the question,
 * and a sentence to reorder is built by tapping its pieces instead of typing it out.
 */

export type PlayKind = 'choice' | 'gap' | 'reorder' | 'write';
export type PlayOutcome = 'right' | 'almost' | 'wrong';

export interface PlayExercise {
  id: string;
  kind: PlayKind;
  instruction: string;
  /** The question or the sentence; a gap is written as ___. */
  prompt: string;
  options?: string[];
  /** Pieces to put in order. */
  words?: string[];
  answer: string;
  accepted: string[];
  explanation?: string;
  /** The prompt is a word being studied: set it like a dictionary headword. */
  wordPrompt?: boolean;
  /** The answer buttons are in the learner's own language (plain type instead of the headword face). */
  nativeOptions?: boolean;
  /** Text the learner can hear by tapping the speaker next to the prompt. */
  speak?: string;
  /** For each wrong option, what it really means. Shown when that option is picked. */
  optionNotes?: Record<string, string>;
  /** Always shown with the verdict, e.g. "thorough = accurato". */
  detail?: string;
}

/** A vocabulary question from the review engine, in the shape this player shows. Listening is not covered here. */
export function fromReviewExercise(ex: ReviewExercise, id: string, detail: string): PlayExercise | null {
  const base = { id, instruction: ex.instruction, answer: ex.answer, accepted: ex.accepted, detail };
  const gapped = ex.sentence ? `${ex.sentence.before}___${ex.sentence.after}` : '';
  switch (ex.kind) {
    case 'choose_meaning':
      return { ...base, kind: 'choice', prompt: ex.prompt, options: ex.options, optionNotes: ex.optionNotes, wordPrompt: true, nativeOptions: true, speak: ex.speak };
    case 'choose_word':
      return { ...base, kind: 'choice', prompt: ex.prompt, options: ex.options, optionNotes: ex.optionNotes };
    case 'cloze_choice':
      return { ...base, kind: 'choice', prompt: gapped, options: ex.options, optionNotes: ex.optionNotes, wordPrompt: true, explanation: ex.sentence?.translation };
    case 'cloze_type':
      return { ...base, kind: 'gap', prompt: gapped, explanation: ex.sentence?.translation };
    case 'type_word':
    case 'verb_form':
      return { ...base, kind: 'write', prompt: ex.prompt, explanation: ex.mask ? `Lettere: ${ex.mask}` : undefined };
    default:
      return null;
  }
}

const DEFAULT_INSTRUCTION: Record<PlayKind, string> = {
  choice: 'Scegli la risposta giusta',
  gap: 'Completa la frase',
  reorder: 'Metti le parole in ordine',
  write: 'Scrivi la risposta',
};

function tokens(sentence: string): string[] {
  return sentence.trim().split(/\s+/).filter(Boolean);
}

function sameBag(a: string[], b: string[]): boolean {
  const norm = (list: string[]) => list.map((w) => normalizeSentence(w)).filter(Boolean).join(' ').split(' ').sort().join(' ');
  return norm(a) === norm(b);
}

/** Turn an exercise as the AI returns it into something that can always be played. */
export function fromLegacyExercise(ex: Exercise, index = 0): PlayExercise {
  const type = ex.tipo || ex.type || 'fill_in_blank';
  const prompt = (ex.domanda || ex.question || '').trim();
  const answer = (ex.rispostaCorretta || ex.correctAnswer || ex.correctSentence || '').trim();
  const options = (ex.opzioni || ex.options || []).map((o) => String(o).trim()).filter(Boolean);
  const extra = (ex.accepted || []).map((a) => String(a).trim()).filter(Boolean);
  const base = {
    id: ex.id || `ex_${index}`,
    prompt,
    answer,
    accepted: [answer, ...extra],
    explanation: (ex.spiegazione || ex.explanation || '').trim(),
  };

  if (type === 'multiple_choice' && options.length >= 2) {
    // The right answer must be one of the buttons, written exactly as the button.
    const match = options.find((o) => sameSentence(o, answer));
    if (match) {
      const unique = options.filter((o, i) => options.findIndex((p) => sameSentence(p, o)) === i);
      return { ...base, kind: 'choice', instruction: ex.instruction || DEFAULT_INSTRUCTION.choice, options: shuffle(unique), answer: match, accepted: [match] };
    }
  }

  if (type === 'sentence_reorder') {
    const sentence = (ex.correctSentence || answer).trim();
    const model = tokens(sentence);
    if (model.length >= 3) {
      const given = (ex.scrambledWords || []).map((w) => String(w).trim()).filter(Boolean);
      // If the pieces do not rebuild the model sentence the exercise could not be solved: cut the model instead.
      let words = given.length >= 2 && sameBag(given, model) ? given : model;
      for (let i = 0; i < 5 && words.join(' ') === model.join(' '); i++) words = shuffle(words);
      const isInstruction = !prompt || /riordina|ordina|metti in ordine|reorder/i.test(prompt);
      return {
        ...base,
        kind: 'reorder',
        instruction: DEFAULT_INSTRUCTION.reorder,
        prompt: isInstruction ? '' : prompt,
        words,
        answer: sentence,
        accepted: [sentence, ...extra],
      };
    }
  }

  const kind: PlayKind = /_{2,}/.test(prompt) ? 'gap' : 'write';
  return { ...base, kind, instruction: ex.instruction || DEFAULT_INSTRUCTION[kind] };
}

interface ExercisePlayerProps {
  exercise: PlayExercise;
  /** Language of the answers, for the keyboard and for screen readers. */
  lang: string;
  onResult: (outcome: PlayOutcome, given: string) => void;
  /** The learner says a marked-wrong answer was acceptable. */
  onOverride?: () => void;
  onNext: () => void;
  nextLabel?: string;
}

export const ExercisePlayer: React.FC<ExercisePlayerProps> = ({ exercise, lang, onResult, onOverride, onNext, nextLabel = 'Continua' }) => {
  const [chosen, setChosen] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [outcome, setOutcome] = useState<PlayOutcome | null>(null);
  const [note, setNote] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const locked = outcome !== null;

  const bank = useMemo(() => exercise.words || [], [exercise]);

  useEffect(() => {
    if (!locked && (exercise.kind === 'gap' || exercise.kind === 'write')) inputRef.current?.focus({ preventScroll: true });
  }, [exercise, locked]);

  // With a keyboard, the number keys pick an answer.
  useEffect(() => {
    if (locked || exercise.kind !== 'choice' || !exercise.options) return;
    const options = exercise.options;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= options.length) {
        e.preventDefault();
        answerChoice(options[n - 1]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    if (!locked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !e.repeat) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const settle = (result: PlayOutcome, given: string, message = '') => {
    if (result === 'wrong') haptic.wrong();
    else haptic.right();
    setOutcome(result);
    setNote(message);
    recordAnswer(result !== 'wrong');
    exerciseBank.result(exercise.id, result !== 'wrong');
    onResult(result, given);
  };

  const answerChoice = (option: string) => {
    if (locked) return;
    setChosen(option);
    if (sameSentence(option, exercise.answer)) settle('right', option);
    else settle('wrong', option, exercise.optionNotes?.[option] || '');
  };

  const answerTyped = () => {
    if (locked || !typed.trim()) return;
    const grade = gradeSentence(typed, exercise.accepted);
    if (grade.verdict === 'correct') settle('right', typed);
    else if (grade.verdict === 'almost') settle('almost', typed, `Hai scritto \u201C${typed.trim()}\u201D. Si scrive \u201C${grade.closest}\u201D.`);
    else settle('wrong', typed);
  };

  const answerOrder = () => {
    if (locked || picked.length !== bank.length) return;
    const built = picked.map((i) => bank[i]).join(' ');
    settle(exercise.accepted.some((a) => sameSentence(a, built)) ? 'right' : 'wrong', built);
  };

  const override = () => {
    setOutcome('right');
    setNote('Segnata come giusta.');
    recordOverride();
    exerciseBank.doubt(exercise.id);
    onOverride?.();
  };

  const tone =
    outcome === 'right' ? 'bg-ok-soft text-ok-ink' : outcome === 'almost' ? 'bg-reward-soft text-reward-ink' : 'bg-bad-soft text-bad-ink';

  const feedback = outcome && (
    <div role="status" className={`rounded-2xl p-4 animate-rise ${tone}`}>
      <div className="flex items-center gap-3">
        <Mascot
          pose={outcome === 'wrong' ? 'thinking' : 'happy'}
          size={52}
          mood={outcome === 'wrong' ? 'droop' : 'cheer'}
          disableEntrance
          className="shrink-0 -my-1"
        />
        <h2 className="text-xl font-bold">{outcome === 'right' ? 'Giusto' : outcome === 'almost' ? 'Quasi' : 'Non ancora'}</h2>
      </div>
      <div className="mt-1 text-ink">
        {exercise.detail ? (
          <p className="font-word text-lg font-semibold leading-snug">{exercise.detail}</p>
        ) : (
          outcome !== 'right' && (
            <p className="leading-snug">
              <span className="text-muted">Risposta: </span>
              <span className="font-word text-lg font-semibold">{exercise.answer}</span>
            </p>
          )
        )}
        {note && <p className="text-sm mt-1.5">{note}</p>}
        {exercise.explanation && <p className="text-sm mt-1.5 leading-snug">{exercise.explanation}</p>}
        <Rate key={exercise.id} id={exercise.id} compact />
      </div>
    </div>
  );

  const actions = outcome && (
    <div className="flex items-center gap-2.5">
      {outcome === 'wrong' && onOverride && (
        <button type="button" onClick={override} className="btn-secondary h-12 min-h-0 py-0 text-sm">
          Era giusta
        </button>
      )}
      <button
        type="button"
        onClick={onNext}
        autoFocus
        className={`flex-1 h-12 rounded-2xl text-base font-bold cursor-pointer ${
          outcome === 'right' ? 'bg-ok text-white' : outcome === 'almost' ? 'bg-reward text-on-reward' : 'bg-bad text-white'
        }`}
      >
        {nextLabel}
      </button>
    </div>
  );

  const gapParts = exercise.kind === 'gap' ? exercise.prompt.split(/_{2,}/) : [];

  return (
    <div className="flex-1 flex flex-col pt-6 short:pt-3 pb-[max(env(safe-area-inset-bottom),1.25rem)] short:pb-[max(env(safe-area-inset-bottom),0.75rem)] animate-screen">
      <p className="text-sm font-bold text-muted">{exercise.instruction}</p>

      {/* Question */}
      {exercise.kind === 'gap' ? (
        <p className="font-word text-[1.6rem] leading-snug font-medium text-pretty mt-3" lang={lang}>
          {gapParts.map((part, i) => (
            <React.Fragment key={i}>
              {part}
              {i < gapParts.length - 1 && (
                <span
                  className={`inline-block align-baseline min-w-[4rem] px-1 border-b-[3px] text-center ${
                    locked ? (outcome === 'wrong' ? 'border-bad text-bad-ink' : 'border-ok text-ok-ink') : 'border-primary text-primary'
                  }`}
                >
                  {locked ? exercise.answer : typed || '\u00A0'}
                </span>
              )}
            </React.Fragment>
          ))}
        </p>
      ) : (
        exercise.prompt && (
          <div className="flex items-start gap-3 mt-3">
            <p
              className={`flex-1 min-w-0 text-pretty break-words ${
                exercise.wordPrompt
                  ? `font-word font-semibold leading-[1.15] ${exercise.prompt.length <= 14 ? 'text-[2.5rem]' : exercise.prompt.length <= 40 ? 'text-3xl' : 'text-[1.6rem] font-medium leading-snug'}`
                  : `font-bold leading-snug ${exercise.prompt.length <= 60 ? 'text-2xl' : 'text-xl'}`
              }`}
            >
              {exercise.prompt.replace(/_{2,}/g, '\u2009_____\u2009')}
            </p>
            {exercise.speak && canSpeak() && (
              <button
                type="button"
                onClick={() => speak(exercise.speak || '', lang)}
                className="shrink-0 w-11 h-11 rounded-full bg-primary/10 text-primary flex items-center justify-center cursor-pointer mt-1"
                aria-label="Ascolta"
              >
                <Volume2 className="w-5 h-5" />
              </button>
            )}
          </div>
        )
      )}

      {exercise.kind === 'choice' && exercise.options && (
        <>
          <div className="flex-1 flex flex-col justify-end py-4 min-h-4">{feedback}</div>
          <div className="space-y-2.5 short:space-y-2">
            {exercise.options.map((option, optionIndex) => {
              const isAnswer = sameSentence(option, exercise.answer);
              const isChosen = chosen === option;
              let style = 'bg-surface border-edge text-ink shadow-[0_3px_0_var(--edge)] hover:border-primary/60 active:translate-y-[3px] active:shadow-none';
              if (locked) {
                if (isAnswer) style = 'bg-ok-soft border-ok text-ok-ink';
                else if (isChosen) style = 'bg-bad-soft border-bad text-bad-ink animate-shake';
                else style = 'bg-surface border-edge text-ink opacity-45';
              }
              return (
                <button
                  key={option}
                  type="button"
                  disabled={locked}
                  onClick={() => answerChoice(option)}
                  lang={exercise.nativeOptions ? undefined : lang}
                  className={`w-full min-h-[3.5rem] short:min-h-12 px-4 py-3 short:py-2 rounded-2xl border-[1.5px] text-left text-lg leading-snug flex items-center gap-3 cursor-pointer transition-[transform,box-shadow,opacity] ${
                    exercise.nativeOptions ? 'font-medium' : 'font-word font-semibold'
                  } ${style}`}
                >
                  {!locked && (
                    <span className="hidden desk:flex shrink-0 w-6 h-6 rounded-md border border-edge text-xs font-bold text-muted items-center justify-center font-sans" aria-hidden="true">
                      {optionIndex + 1}
                    </span>
                  )}
                  <span className="flex-1 min-w-0 break-words">{option}</span>
                  {locked && isAnswer && <Check className="w-5 h-5 shrink-0" />}
                  {locked && isChosen && !isAnswer && <X className="w-5 h-5 shrink-0" />}
                </button>
              );
            })}
          </div>
          <div className="mt-3 min-h-12">
            {locked ? (
              actions
            ) : (
              <button type="button" onClick={() => settle('wrong', '')} className="w-full h-12 text-sm font-bold text-muted cursor-pointer">
                Non lo so
              </button>
            )}
          </div>
        </>
      )}

      {exercise.kind === 'reorder' && (
        <>
          {/* The sentence being built */}
          <div
            className={`mt-5 min-h-[6.5rem] rounded-2xl border-[1.5px] border-dashed p-3 flex flex-wrap content-start gap-2 ${
              locked ? (outcome === 'right' ? 'border-ok bg-ok-soft' : 'border-bad bg-bad-soft') : 'border-line/40'
            }`}
            aria-label="La tua frase"
          >
            {picked.length === 0 && <p className="text-muted text-sm self-center mx-auto">Tocca le parole nell'ordine giusto</p>}
            {picked.map((wordIndex, position) => (
              <button
                key={`${wordIndex}_${position}`}
                type="button"
                disabled={locked}
                onClick={() => setPicked((list) => list.filter((_, i) => i !== position))}
                lang={lang}
                className="h-11 px-3.5 rounded-xl bg-surface border-[1.5px] border-edge shadow-[0_2px_0_var(--edge)] font-word text-lg font-semibold cursor-pointer text-ink"
              >
                {bank[wordIndex]}
              </button>
            ))}
          </div>

          <div className="flex-1 flex flex-col justify-end py-4 min-h-4">{feedback}</div>

          {!locked && (
            <div className="flex flex-wrap justify-center gap-2" aria-label="Parole disponibili">
              {bank.map((word, i) => {
                const used = picked.includes(i);
                return (
                  <button
                    key={`${word}_${i}`}
                    type="button"
                    disabled={used}
                    onClick={() => setPicked((list) => [...list, i])}
                    lang={lang}
                    className={`h-11 px-3.5 rounded-xl border-[1.5px] font-word text-lg font-semibold cursor-pointer transition-opacity ${
                      used ? 'border-edge bg-ink/5 text-transparent' : 'border-edge bg-surface text-ink shadow-[0_2px_0_var(--edge)]'
                    }`}
                  >
                    {word}
                  </button>
                );
              })}
            </div>
          )}
          <div className="mt-4 min-h-12">
            {locked ? (
              actions
            ) : (
              <div className="flex items-center gap-2.5">
                <button type="button" onClick={() => settle('wrong', '')} className="btn-secondary text-sm">
                  Non lo so
                </button>
                <button type="button" onClick={answerOrder} disabled={picked.length !== bank.length} className="btn-zucca flex-1 text-base">
                  Controlla
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {(exercise.kind === 'gap' || exercise.kind === 'write') && (
        <form
          className="mt-5"
          onSubmit={(e) => {
            e.preventDefault();
            answerTyped();
          }}
        >
          <input
            ref={inputRef}
            type="text"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            disabled={locked}
            placeholder={exercise.kind === 'gap' ? 'Scrivi la parola che manca' : 'Scrivi la risposta'}
            lang={lang}
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="done"
            className={`input-tana text-xl h-14 font-word font-semibold ${
              locked ? (outcome === 'right' ? 'border-ok!' : outcome === 'almost' ? 'border-reward!' : 'border-bad!') : ''
            }`}
          />
          {locked ? (
            <div className="mt-3 space-y-3">
              {feedback}
              {actions}
            </div>
          ) : (
            <div className="flex items-center gap-2.5 mt-3">
              <button type="button" onClick={() => settle('wrong', '')} className="btn-secondary text-sm">
                Non lo so
              </button>
              <button type="submit" disabled={!typed.trim()} className="btn-zucca flex-1 text-base">
                Controlla
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  );
};
