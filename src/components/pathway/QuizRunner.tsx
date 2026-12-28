import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Mascot } from '../../mascot/Mascot';
import { CheckpointQuestion, ExerciseError } from '../../types';
import { playSound } from '../../services/sound';
import { haptic } from '../../services/haptics';
import { ExercisePlayer, fromLegacyExercise, PlayExercise, PlayOutcome } from '../../ui/ExercisePlayer';
import { TailProgress } from '../../ui/TailRings';
import { Confetti } from '../../ui/Confetti';

/**
 * A full-screen test of a few questions with a pass mark: the checkpoint at the end of the path
 * and the mini test for the next level are the same thing with different questions and endings.
 */

interface QuizRunnerProps {
  title: string;
  loadingText: string;
  load: () => Promise<CheckpointQuestion[]>;
  /** Share of right answers needed, 0..1. */
  passShare?: number;
  lang: string;
  errorTopic: string;
  onSaveExerciseError?: (item: ExerciseError) => void;
  onComplete: (passed: boolean, score: number) => void;
  onClose: () => void;
  passed: { text: string; action: string; onAction: () => void };
  failed: { text: string; action: string; onAction: () => void };
}

export const QuizRunner: React.FC<QuizRunnerProps> = ({
  title,
  loadingText,
  load,
  passShare = 0.6,
  lang,
  errorTopic,
  onSaveExerciseError,
  onComplete,
  onClose,
  passed,
  failed,
}) => {
  const [loading, setLoading] = useState(true);
  const [failedToLoad, setFailedToLoad] = useState(false);
  const [questions, setQuestions] = useState<CheckpointQuestion[]>([]);
  const [plays, setPlays] = useState<PlayExercise[]>([]);
  const [index, setIndex] = useState(0);
  const [outcomes, setOutcomes] = useState<Record<number, PlayOutcome>>({});
  const [finished, setFinished] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setFailedToLoad(false);
    load()
      .then((list) => {
        if (!alive) return;
        const ten = list.slice(0, 10);
        setQuestions(ten);
        setPlays(
          ten.map((q, i) =>
            fromLegacyExercise(
              {
                id: q.id || `q_${i}`,
                tipo: q.tipo,
                domanda: q.domanda,
                opzioni: q.opzioni,
                rispostaCorretta: q.rispostaCorretta,
                spiegazione: q.spiegazione,
              },
              i
            )
          )
        );
        if (!ten.length) setFailedToLoad(true);
      })
      .catch(() => alive && setFailedToLoad(true))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const right = plays.filter((_, i) => outcomes[i] && outcomes[i] !== 'wrong').length;
  const isPassed = plays.length > 0 && right / plays.length >= passShare;

  const next = () => {
    const q = questions[index];
    if (outcomes[index] === 'wrong' && q && onSaveExerciseError) {
      onSaveExerciseError({
        id: `quiz_err_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        domanda: q.domanda,
        rispostaCorretta: q.rispostaCorretta,
        tipo: 'grammatica',
        argomentoRiferimento: errorTopic,
        createdAt: Date.now(),
        box: 1,
        nextReviewAt: Date.now(),
        wrongCount: 1,
        lastReviewedAt: null,
        correctStreak: 0,
        spiegazione: q.spiegazione,
        ...(q.opzioni && q.opzioni.length >= 2 ? { opzioni: q.opzioni } : {}),
      });
    }
    if (index + 1 < plays.length) {
      setIndex(index + 1);
      return;
    }
    playSound(isPassed ? 'levelAchieved' : 'sessionComplete');
    haptic.win();
    setFinished(true);
    onComplete(isPassed, right);
  };

  return (
    <div className="fixed inset-0 z-[60] bg-ground text-ink overflow-y-auto">
      <div className="max-w-xl mx-auto min-h-dvh flex flex-col px-5 pt-[max(env(safe-area-inset-top),0.75rem)]">
        {finished ? (
          <div className="flex-1 flex flex-col pb-[max(env(safe-area-inset-bottom),1.25rem)]">
            {isPassed && <Confetti />}
            <div className="flex-1 flex flex-col items-center justify-center text-center">
              <Mascot pose={isPassed ? 'happy' : 'reading'} size={170} mood={isPassed ? 'cheer' : 'idle'} />
              <p className="text-sm font-bold text-muted mt-5">{title}</p>
              <h1 className="text-[2.5rem] font-bold leading-tight tabular-nums">
                {right} su {plays.length}
              </h1>
              <p className="mt-2 leading-relaxed max-w-sm">{isPassed ? passed.text : failed.text}</p>
            </div>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  (isPassed ? passed : failed).onAction();
                }}
                className="btn-zucca w-full text-base"
              >
                {(isPassed ? passed : failed).action}
              </button>
              <button type="button" onClick={onClose} className="btn-secondary w-full text-base">
                Torna al percorso
              </button>
            </div>
          </div>
        ) : loading || failedToLoad || !plays[index] ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center pb-10">
            <Mascot pose={failedToLoad ? 'thinking' : 'digging'} size={130} />
            <p className="font-bold text-lg">{failedToLoad ? 'Non sono riuscito a preparare le domande.' : loadingText}</p>
            {failedToLoad && (
              <button type="button" onClick={() => setAttempt((n) => n + 1)} className="btn-zucca">
                Riprova
              </button>
            )}
            <button type="button" onClick={onClose} className="text-sm font-bold text-muted h-11 px-4 cursor-pointer">
              Torna al percorso
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 h-12">
              <button
                type="button"
                onClick={onClose}
                className="shrink-0 w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-muted hover:text-ink cursor-pointer"
                aria-label={`Esci da ${title}`}
              >
                <X className="w-6 h-6" />
              </button>
              <TailProgress value={index / plays.length} className="flex-1" label="Avanzamento" />
              <span className="shrink-0 text-sm font-bold tabular-nums text-muted">
                {index + 1}/{plays.length}
              </span>
            </div>
            <ExercisePlayer
              key={`${plays[index].id}_${index}`}
              exercise={plays[index]}
              lang={lang}
              onResult={(outcome) => {
                setOutcomes((prev) => ({ ...prev, [index]: outcome }));
                playSound(outcome === 'wrong' ? 'review' : 'correct');
              }}
              onOverride={() => setOutcomes((prev) => ({ ...prev, [index]: 'right' }))}
              onNext={next}
              nextLabel={index + 1 < plays.length ? 'Continua' : 'Vedi il risultato'}
            />
          </>
        )}
      </div>
    </div>
  );
};
