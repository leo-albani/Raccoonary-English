import React, { useMemo, useState } from 'react';
import { Mascot } from '../mascot/Mascot';

type MascotPose = React.ComponentProps<typeof Mascot>['pose'];
import { VocabItem } from '../types';
import { viewOf } from '../engine/distractors';
import { shuffle } from '../engine/text';

/**
 * The few moments when there is really nothing ready yet.
 * Instead of a spinner, a word from the tana to turn over: the wait becomes a tiny review.
 */

let waitWords: VocabItem[] = [];
let waitNative = 'it';
/** The app hands over the learner's words once; every waiting screen can then use them. */
export function setWaitWords(items: VocabItem[], nativeLang: string): void {
  waitWords = items;
  waitNative = nativeLang;
}

export const WaitScreen: React.FC<{ title: string; detail?: string; pose?: MascotPose; onCancel?: () => void }> = ({
  title,
  detail,
  pose = 'thinking',
  onCancel,
}) => {
  const cards = useMemo(() => shuffle(waitWords.filter((w) => w.term && w.translation)).slice(0, 12).map((w) => viewOf(w, waitNative)), []);
  const [at, setAt] = useState(0);
  const [turned, setTurned] = useState(false);
  const card = cards.length ? cards[at % cards.length] : null;
  return (
    <div className="fixed inset-0 z-[60] bg-ground text-ink flex flex-col items-center justify-center gap-3 px-6 text-center">
      <Mascot pose={pose} size={120} />
      <p className="font-bold text-lg" role="status">
        {title}
      </p>
      {detail && <p className="text-muted -mt-2">{detail}</p>}
      {card && (
        <div className="w-full max-w-sm mt-5">
          <p className="text-sm font-bold text-muted mb-2">Intanto: te la ricordi?</p>
          <button
            type="button"
            onClick={() => {
              if (turned) setAt(at + 1);
              setTurned(!turned);
            }}
            className="w-full min-h-[7.5rem] rounded-[20px] bg-surface border-[1.5px] border-edge shadow-[0_3px_0_var(--edge)] px-5 py-4 cursor-pointer active:translate-y-[3px] active:shadow-none transition-[transform,box-shadow]"
          >
            <span className="block font-word text-2xl font-semibold leading-tight">{card.foreign}</span>
            <span className={`block mt-1.5 text-lg font-bold ${turned ? 'text-primary' : 'text-muted'}`}>
              {turned ? card.native : 'Tocca per vedere cosa vuol dire'}
            </span>
          </button>
        </div>
      )}
      {onCancel && (
        <button type="button" onClick={onCancel} className="mt-4 h-11 px-4 text-sm font-bold text-muted cursor-pointer">
          Annulla
        </button>
      )}
    </div>
  );
};

/** Between two exercises, when the next one is still being written. */
export const NextIsComing: React.FC<{ label?: string }> = ({ label = 'Sto scrivendo il prossimo esercizio…' }) => (
  <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center pb-24" role="status">
    <Mascot pose="thinking" size={96} disableEntrance />
    <p className="font-bold">{label}</p>
  </div>
);
