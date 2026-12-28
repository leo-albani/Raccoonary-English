import React, { useEffect, useMemo, useState } from 'react';
import { Ear, Turtle, Volume2, X } from 'lucide-react';
import { Mascot } from '../mascot/Mascot';
import { MINIMAL_PAIRS_EN, MinimalPair } from '../data/minimalPairs';
import { shuffle } from '../engine/text';
import { speak, stopSpeaking } from '../services/speech';
import { canListenNow, playSound } from '../services/sound';
import { haptic } from '../services/haptics';
import { recordAnswer } from '../services/stats';
import { TailProgress } from '../ui/TailRings';
import { Confetti, CountUp } from '../ui/Confetti';

/**
 * Training the ear on the sounds Italian speakers merge: one of two near-identical words is said,
 * the learner picks which. The meanings come after the answer, so only the sound can decide.
 */

const ROUNDS = 10;

interface Round {
  pair: MinimalPair;
  /** Which of the two is said. */
  said: 'a' | 'b';
}

const makeRounds = (): Round[] =>
  shuffle(MINIMAL_PAIRS_EN)
    .slice(0, ROUNDS)
    .map((pair): Round => ({ pair, said: Math.random() < 0.5 ? 'a' : 'b' }));

export const MinimalPairs: React.FC<{ onClose: () => void; onSessionComplete?: (acorns: number) => void }> = ({ onClose, onSessionComplete }) => {
  const [rounds, setRounds] = useState<Round[]>(makeRounds);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<'a' | 'b' | null>(null);
  const [results, setResults] = useState<boolean[]>([]);
  const [finished, setFinished] = useState(false);
  const autoPlay = useMemo(() => canListenNow(), []);

  const round = rounds[index];
  const word = (side: 'a' | 'b') => (side === 'a' ? round.pair.a : round.pair.b);

  useEffect(() => () => stopSpeaking(), []);
  useEffect(() => {
    if (!finished && round && autoPlay) {
      const timer = setTimeout(() => speak(word(round.said), 'en'), 350);
      return () => clearTimeout(timer);
    }
  }, [index, finished]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (side: 'a' | 'b') => {
    if (picked) return;
    const right = side === round.said;
    setPicked(side);
    setResults((list) => [...list, right]);
    recordAnswer(right);
    playSound(right ? 'correct' : 'review');
    if (right) haptic.right();
    else haptic.wrong();
  };

  const next = () => {
    stopSpeaking();
    if (index + 1 < rounds.length) {
      setIndex(index + 1);
      setPicked(null);
      return;
    }
    const right = results.filter(Boolean).length;
    playSound('sessionComplete');
    haptic.win();
    if (right >= 7) onSessionComplete?.(5);
    setFinished(true);
  };

  const frame = (children: React.ReactNode) => (
    <div className="fixed inset-0 z-[60] bg-ground text-ink overflow-y-auto">
      <div className="max-w-xl mx-auto min-h-dvh flex flex-col px-5 pt-[max(env(safe-area-inset-top),0.75rem)] pb-[max(env(safe-area-inset-bottom),1.25rem)]">{children}</div>
    </div>
  );

  if (finished) {
    const right = results.filter(Boolean).length;
    const good = right >= 7;
    const missed = rounds.filter((_, i) => results[i] === false);
    return (
      <div className="fixed inset-0 z-[60] bg-ground text-ink overflow-y-auto">
        {good && <Confetti />}
        <div className="max-w-xl mx-auto pb-[max(env(safe-area-inset-bottom),1.25rem)]">
          <header className="bg-tela text-[#1c2740] rounded-b-[28px] px-5 pb-6 pt-[max(env(safe-area-inset-top),1.25rem)] text-center">
            <Mascot pose={good ? 'happy' : 'thinking'} size={140} variant="blend" mood={good ? 'cheer' : 'idle'} className="mx-auto" />
            <h1 className="text-[2rem] leading-tight font-bold mt-1">
              <CountUp to={right} /> su {rounds.length}
            </h1>
            <p className="opacity-75 mt-1">{good ? 'Hai un buon orecchio.' : 'Questi suoni in italiano non esistono: ci vuole un po\u2019 di allenamento.'}</p>
          </header>
          <div className="px-5 mt-6 space-y-6">
            {missed.length > 0 && (
              <section>
                <h2 className="text-lg font-bold mb-2">Da riascoltare</h2>
                <ul className="bg-surface rounded-[20px] border border-edge shadow-card divide-y divide-edge overflow-hidden">
                  {missed.map(({ pair }) => (
                    <li key={pair.a + pair.b} className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        {(['a', 'b'] as const).map((side) => (
                          <button
                            key={side}
                            type="button"
                            onClick={() => speak(side === 'a' ? pair.a : pair.b, 'en')}
                            className="flex-1 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center gap-2 font-word text-lg font-semibold cursor-pointer"
                          >
                            <Volume2 className="w-4 h-4" />
                            {side === 'a' ? pair.a : pair.b}
                          </button>
                        ))}
                      </div>
                      <p className="text-sm text-muted mt-2 leading-snug">{pair.tip}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  setRounds(makeRounds());
                  setIndex(0);
                  setPicked(null);
                  setResults([]);
                  setFinished(false);
                }}
                className="btn-zucca w-full text-base"
              >
                Altre dieci coppie
              </button>
              <button type="button" onClick={onClose} className="btn-secondary w-full text-base">
                Torna alla pronuncia
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Always in the same order as the hint describes them ("la prima… la seconda…"); which one is said is random.
  const sides: Array<'a' | 'b'> = ['a', 'b'];
  const right = picked === round.said;
  return frame(
    <>
      <div className="flex items-center gap-3 h-12">
        <button type="button" onClick={onClose} className="shrink-0 w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-muted hover:text-ink cursor-pointer" aria-label="Esci dalle coppie">
          <X className="w-6 h-6" />
        </button>
        <TailProgress value={index / rounds.length} className="flex-1" label="Avanzamento" />
        <span className="shrink-0 text-sm font-bold tabular-nums text-muted">
          {index + 1}/{rounds.length}
        </span>
      </div>

      <div key={index} className="flex-1 flex flex-col pt-4 animate-screen">
        <p className="text-sm font-bold text-muted">Quale delle due senti?</p>
        <div className="flex items-center gap-3 mt-4">
          <button
            type="button"
            onClick={() => speak(word(round.said), 'en')}
            className="w-24 h-24 rounded-full bg-primary text-on-primary flex items-center justify-center cursor-pointer active:scale-95 transition-transform shadow-[0_4px_0_var(--primary-deep)]"
            aria-label="Ascolta la parola"
          >
            <Ear className="w-10 h-10" />
          </button>
          <button
            type="button"
            onClick={() => speak(word(round.said), 'en', { rate: 0.6 })}
            className="h-12 px-4 rounded-full border border-edge bg-surface flex items-center gap-2 font-bold text-sm cursor-pointer"
          >
            <Turtle className="w-5 h-5" />
            Lento
          </button>
        </div>

        {picked && (
          <div role="status" className={`rounded-2xl p-4 mt-6 animate-rise ${right ? 'bg-ok-soft' : 'bg-bad-soft'}`}>
            <p className={`font-bold text-lg ${right ? 'text-ok-ink' : 'text-bad-ink'}`}>{right ? 'Giusto' : `Era «${word(round.said)}»`}</p>
            <p className="text-sm leading-snug mt-1">{round.pair.tip}</p>
          </div>
        )}

        <div className="mt-auto pt-6 grid grid-cols-2 gap-3">
          {sides.map((side) => {
            const isSaid = side === round.said;
            const state = !picked ? 'idle' : isSaid ? 'right' : side === picked ? 'wrong' : 'other';
            return (
              <button
                key={side}
                type="button"
                onClick={() => (picked ? speak(word(side), 'en') : choose(side))}
                lang="en"
                className={`min-h-[7.5rem] px-3 py-4 rounded-[20px] border-[1.5px] flex flex-col items-center justify-center text-center cursor-pointer transition-[transform,box-shadow] active:translate-y-[3px] active:shadow-none ${
                  state === 'right'
                    ? 'bg-ok-soft border-ok shadow-[0_3px_0_var(--ok)]'
                    : state === 'wrong'
                    ? 'bg-bad-soft border-bad shadow-[0_3px_0_var(--bad)]'
                    : 'bg-surface border-edge shadow-[0_3px_0_var(--edge)]'
                }`}
              >
                <span className="font-word text-[1.75rem] font-semibold leading-tight">{word(side)}</span>
                {picked && (
                  <>
                    <span className="text-sm text-muted mt-1">{side === 'a' ? round.pair.ipaA : round.pair.ipaB}</span>
                    <span className="text-sm font-bold mt-0.5" lang="it">
                      {side === 'a' ? round.pair.itA : round.pair.itB}
                    </span>
                    <span className="flex items-center gap-1 text-xs font-bold text-primary mt-2" lang="it">
                      <Volume2 className="w-3.5 h-3.5" /> riascolta
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
        <div className="pt-4 h-[4.5rem]">
          {picked && (
            <button type="button" onClick={next} className="btn-zucca w-full text-base">
              {index + 1 < rounds.length ? 'Continua' : 'Vedi il risultato'}
            </button>
          )}
        </div>
      </div>
    </>
  );
};
