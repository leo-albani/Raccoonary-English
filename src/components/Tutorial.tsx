import React, { useEffect, useLayoutEffect, useState } from 'react';
import { Mascot } from '../mascot/Mascot';

/**
 * The first visit: five taps that show what each tab at the bottom is for.
 * The tab being described stays lit; everything else dims.
 */

const STEPS: Array<{ title: string; text: string }> = [
  { title: 'Oggi', text: 'Da qui parte tutto: cosa c\u2019è da ripassare, la prossima lezione e gli allenamenti liberi.' },
  { title: 'Ripasso', text: 'Le parole che hai salvato e gli errori tornano qui al momento giusto, finché non le sai.' },
  { title: 'Percorso', text: 'Otto lezioni e un checkpoint per il tuo livello: parole, grammatica e letture, una tappa alla volta.' },
  { title: 'Traduttore', text: 'Cerca una parola o una frase. Con un tocco finisce nella tana e poi nel ripasso.' },
  { title: 'Profilo', text: 'Lingue, promemoria, suoni e tutte le tue parole.' },
];

export const Tutorial: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [step, setStep] = useState(0);
  const [spot, setSpot] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const tab = document.querySelectorAll('nav[aria-label="Navigazione principale"] button')[step] as HTMLElement | undefined;
      if (!tab) return setSpot(null);
      const r = tab.getBoundingClientRect();
      setSpot({ x: r.left + 4, y: r.top + 4, w: r.width - 8, h: r.height - 8 });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [step]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onDone();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const last = step === STEPS.length - 1;
  return (
    <div className="fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-label="Presentazione dell'app">
      {spot ? (
        <div
          className="absolute rounded-2xl transition-all duration-300 pointer-events-none"
          style={{ left: spot.x, top: spot.y, width: spot.w, height: spot.h, boxShadow: '0 0 0 4px var(--primary), 0 0 0 200vmax rgba(10, 16, 30, 0.72)' }}
        />
      ) : (
        <div className="absolute inset-0 bg-[rgba(10,16,30,0.72)]" />
      )}
      <div className="absolute inset-x-0 bottom-24 px-5 pb-[env(safe-area-inset-bottom)] md:bottom-auto md:top-1/2 md:-translate-y-1/2 md:left-[var(--side)]">
        <div key={step} className="max-w-md mx-auto bg-surface text-ink rounded-[24px] shadow-float p-5 animate-rise">
          <div className="flex items-center gap-3">
            <Mascot pose={last ? 'happy' : 'greeting'} size={64} disableEntrance className="shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-muted">
                {step + 1} di {STEPS.length}
              </p>
              <h2 className="text-xl font-bold leading-tight">{STEPS[step].title}</h2>
            </div>
          </div>
          <p className="leading-relaxed mt-3">{STEPS[step].text}</p>
          <div className="flex items-center gap-2.5 mt-4">
            {!last && (
              <button type="button" onClick={onDone} className="btn-secondary text-sm">
                Salta
              </button>
            )}
            <button type="button" onClick={() => (last ? onDone() : setStep(step + 1))} className="btn-zucca flex-1 text-base">
              {last ? 'Cominciamo' : 'Avanti'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
