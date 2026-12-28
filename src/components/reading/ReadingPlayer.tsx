import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Pause, Play, Turtle, X } from 'lucide-react';
import { ExerciseError, ReadingText, VocabItem } from '../../types';
import { playSound } from '../../services/sound';
import { canSpeak, speak, stopSpeaking } from '../../services/speech';
import { ExercisePlayer, fromLegacyExercise, PlayExercise, PlayOutcome } from '../../ui/ExercisePlayer';
import { TailProgress } from '../../ui/TailRings';
import { TapText, useWordLookup } from '../../ui/WordLookup';
import { NextIsComing } from '../../ui/Waiting';

/**
 * A text to read and then be asked about, full screen.
 * Tap a word for its meaning, listen to the whole text paragraph by paragraph, then answer one question at a time
 * (the text stays one tap away: this tests understanding, not memory).
 */

interface ReadingPlayerProps {
  reading: ReadingText;
  targetLang: string;
  nativeLang: string;
  targetName: string;
  nativeName: string;
  label: string;
  /** The text is on screen but its questions are still being written. */
  pending?: boolean;
  onSaveVocabItem?: (item: VocabItem) => void;
  onSaveExerciseError?: (item: ExerciseError) => void;
  onDone: (right: number, total: number) => void;
  onClose: () => void;
}

export const ReadingPlayer: React.FC<ReadingPlayerProps> = ({
  reading,
  targetLang,
  nativeLang,
  targetName,
  nativeName,
  label,
  pending = false,
  onSaveVocabItem,
  onSaveExerciseError,
  onDone,
  onClose,
}) => {
  const paragraphs = useMemo(
    () =>
      reading.paragraphs && reading.paragraphs.length > 0
        ? reading.paragraphs
        : reading.testo
        ? reading.testo.split(/\n\n+/).filter(Boolean)
        : [],
    [reading]
  );
  const questions = reading.domande || reading.questions || [];
  // Each question is prepared once, when it arrives: the ones already on screen never reshuffle.
  const built = useRef(new Map<string, PlayExercise>());
  const plays: PlayExercise[] = questions.map((q, i) => {
    const id = q.id || `q_${i}`;
    let play = built.current.get(id);
    if (!play) {
      play = fromLegacyExercise(
        {
          id,
          tipo: 'multiple_choice',
          domanda: q.domanda || q.question || '',
          opzioni: q.opzioni || q.options || [],
          rispostaCorretta: q.rispostaCorretta || q.correctAnswer || '',
          spiegazione: q.spiegazione || q.explanation || '',
        },
        i
      );
      built.current.set(id, play);
    }
    return play;
  });
  const speechOk = useMemo(() => canSpeak(), []);

  const [phase, setPhase] = useState<'read' | 'questions'>('read');
  const [playing, setPlaying] = useState<number | null>(null);
  const [slow, setSlow] = useState(false);
  const [index, setIndex] = useState(0);
  const [outcomes, setOutcomes] = useState<Record<number, PlayOutcome>>({});
  const [peek, setPeek] = useState(false);
  const runRef = useRef(0);
  const lookup = useWordLookup({
    targetLang,
    nativeLang,
    targetName,
    nativeName,
    known: (reading.vocabulary || []).map((v) => ({ word: v.word, translation: v.translation, example: v.context })),
    origin: 'reading_word',
    originDetail: `Lettura: ${reading.title}`,
    onSaveVocabItem,
  });

  useEffect(() => () => stopSpeaking(), []);

  const stop = () => {
    runRef.current++;
    setPlaying(null);
    stopSpeaking();
  };

  // Read the text aloud one paragraph after the other, marking the one being read.
  // Each start gets its own number: an utterance cut short by a newer one must not move the reading on.
  const playFrom = (i: number, rate: number, run = ++runRef.current) => {
    if (run !== runRef.current) return;
    if (i >= paragraphs.length) {
      stop();
      return;
    }
    setPlaying(i);
    speak(paragraphs[i], targetLang, { rate, onEnd: () => playFrom(i + 1, rate, run) });
  };

  const next = () => {
    const q = questions[index];
    if (outcomes[index] === 'wrong' && q && onSaveExerciseError) {
      const options = q.opzioni || q.options || [];
      onSaveExerciseError({
        id: `reading_err_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        domanda: q.domanda || q.question || 'Domanda di lettura',
        rispostaCorretta: q.rispostaCorretta || q.correctAnswer || '',
        tipo: 'lettura',
        argomentoRiferimento: `Lettura: ${reading.title}`,
        createdAt: Date.now(),
        box: 1,
        nextReviewAt: Date.now(),
        wrongCount: 1,
        lastReviewedAt: null,
        correctStreak: 0,
        ...(q.spiegazione || q.explanation ? { spiegazione: q.spiegazione || q.explanation } : {}),
        ...(options.length >= 2 ? { opzioni: options } : {}),
      });
    }
    setIndex(index + 1);
  };

  // Past the last question: finished, unless one more is still on its way.
  useEffect(() => {
    if (phase === 'questions' && !pending && index >= plays.length) {
      onDone(plays.filter((_, i) => outcomes[i] && outcomes[i] !== 'wrong').length, plays.length);
    }
  }, [phase, pending, index, plays.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const passage = (tappable: boolean) => (
    <div className="space-y-5">
      {paragraphs.map((paragraph, pi) => (
        <p
          key={pi}
          lang={targetLang}
          className={`font-word text-[1.3rem] leading-[1.7] rounded-xl transition-colors ${
            playing === pi ? 'bg-primary/10 -mx-2 px-2' : ''
          }`}
        >
          {tappable ? <TapText text={paragraph} active={lookup.card?.word} onWord={lookup.open} /> : paragraph}
        </p>
      ))}
    </div>
  );

  const closeButton = (
    <button
      type="button"
      onClick={() => {
        stop();
        onClose();
      }}
      className="shrink-0 w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-muted hover:text-ink cursor-pointer"
      aria-label="Esci dalla lettura"
    >
      <X className="w-6 h-6" />
    </button>
  );

  if (phase === 'questions' && !plays[index]) {
    return (
      <>
        <div className="flex items-center gap-3 h-12">{closeButton}</div>
        <NextIsComing label="Sto scrivendo la prossima domanda…" />
      </>
    );
  }

  if (phase === 'questions' && plays[index]) {
    const total = pending ? Math.max(plays.length, 5) : plays.length;
    return (
      <>
        <div className="flex items-center gap-3 h-12">
          {closeButton}
          <TailProgress value={index / total} className="flex-1" label="Avanzamento delle domande" />
          <button
            type="button"
            onClick={() => setPeek(true)}
            className="shrink-0 h-9 px-3 rounded-full border border-edge bg-surface flex items-center gap-1.5 text-sm font-bold cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            Testo
          </button>
        </div>
        <ExercisePlayer
          key={`${plays[index].id}_${index}`}
          exercise={plays[index]}
          lang={targetLang}
          onResult={(outcome) => {
            setOutcomes((prev) => ({ ...prev, [index]: outcome }));
            playSound(outcome === 'wrong' ? 'review' : 'correct');
          }}
          onOverride={() => setOutcomes((prev) => ({ ...prev, [index]: 'right' }))}
          onNext={next}
          nextLabel={index + 1 < plays.length || pending ? 'Continua' : 'Vedi il risultato'}
        />
        {peek && (
          <div className="fixed inset-0 z-[70] bg-black/50 flex items-end" onClick={() => setPeek(false)}>
            <div
              className="w-full max-h-[82dvh] overflow-y-auto bg-surface rounded-t-[24px] px-5 pt-4 pb-[max(env(safe-area-inset-bottom),1.25rem)] animate-rise"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="max-w-xl mx-auto">
                <div className="flex items-center justify-between gap-3 mb-3">
                  <h2 className="font-word text-xl font-semibold">{reading.title}</h2>
                  <button
                    type="button"
                    onClick={() => setPeek(false)}
                    className="shrink-0 w-10 h-10 rounded-full bg-ink/6 flex items-center justify-center cursor-pointer"
                    aria-label="Chiudi il testo"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                {passage(false)}
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <div className="flex items-center gap-3 h-12">
        {closeButton}
        <p className="flex-1 text-sm font-bold text-muted truncate">{label}</p>
        {speechOk && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-pressed={slow}
              onClick={() => {
                const nextSlow = !slow;
                setSlow(nextSlow);
                if (playing !== null) playFrom(playing, nextSlow ? 0.65 : 0.95);
              }}
              className={`h-9 px-3 rounded-full flex items-center gap-1.5 text-sm font-bold cursor-pointer border ${
                slow ? 'bg-primary text-on-primary border-primary' : 'bg-surface border-edge'
              }`}
            >
              <Turtle className="w-4 h-4" />
              Lento
            </button>
            <button
              type="button"
              onClick={() => (playing === null ? playFrom(0, slow ? 0.65 : 0.95) : stop())}
              className="h-9 px-3 rounded-full bg-primary text-on-primary flex items-center gap-1.5 text-sm font-bold cursor-pointer"
            >
              {playing === null ? <Play className="w-4 h-4" fill="currentColor" /> : <Pause className="w-4 h-4" fill="currentColor" />}
              {playing === null ? 'Ascolta' : 'Ferma'}
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 pt-4 pb-40 animate-screen">
        <h1 className="font-word text-[2rem] leading-tight font-semibold text-balance" lang={targetLang}>
          {reading.title}
        </h1>
        {reading.titleTranslation && <p className="text-muted mt-1">{reading.titleTranslation}</p>}
        <p className="text-sm text-muted mt-2">
          Circa {reading.estimatedMinutes || 3} minuti. Tocca una parola per sapere cosa vuol dire.
        </p>
        <div className="mt-6">{passage(true)}</div>
      </div>

      {/* Meaning of the tapped word, or the way on to the questions */}
      <div className="fixed bottom-0 inset-x-0 z-[65] pointer-events-none">
        <div className="max-w-xl mx-auto px-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] pt-8 bg-gradient-to-t from-ground via-ground to-transparent pointer-events-auto">
          {lookup.panel ? (
            lookup.panel
          ) : (
            <button
              type="button"
              onClick={() => {
                stop();
                if (plays.length || pending) {
                  setPhase('questions');
                  window.scrollTo(0, 0);
                } else onDone(0, 0);
              }}
              className="btn-zucca w-full text-base"
            >
              {pending ? 'Vai alle domande' : plays.length ? `Vai alle domande, ${plays.length}` : 'Ho finito di leggere'}
            </button>
          )}
        </div>
      </div>
    </>
  );
};
