import React from 'react';

/**
 * The raccoon's ringed tail, used wherever the app shows progress.
 * TailProgress grows a striped tail across the screen as a session advances.
 * TailBoxes shows the five review boxes as the five rings of the tail.
 */

interface TailProgressProps {
  /** 0..1 */
  value: number;
  label?: string;
  className?: string;
}

export const TailProgress: React.FC<TailProgressProps> = ({ value, label, className = '' }) => {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div
      className={`relative h-3.5 rounded-full bg-ink/10 overflow-hidden ${className}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-label={label || 'Avanzamento'}
    >
      <div
        className="relative h-full rounded-full overflow-hidden transition-[width] duration-500 ease-out"
        style={{
          width: `${Math.max(pct, 5)}%`,
          backgroundImage: 'repeating-linear-gradient(90deg, var(--ring-dark) 0 11px, var(--ring-light) 11px 18px)',
        }}
      >
        {/* A glint runs along the tail every time it grows */}
        {pct > 0 && <span key={Math.round(pct * 10)} className="tail-shine" aria-hidden="true" />}
      </div>
    </div>
  );
};

interface TailBoxesProps {
  /** Number of words in each of the five boxes. */
  counts: number[];
  onSelect?: () => void;
}

const BOX_DELAY = ['1 g', '3 g', '7 g', '14 g', '30 g'];

export const TailBoxes: React.FC<TailBoxesProps> = ({ counts, onSelect }) => {
  const Tag = onSelect ? 'button' : 'div';
  return (
    <Tag
      type={onSelect ? 'button' : undefined}
      onClick={onSelect}
      className={`block w-full text-left ${onSelect ? 'cursor-pointer active:scale-[0.99] transition-transform' : ''}`}
      aria-label={`Parole per scatola: ${counts.join(', ')}`}
    >
      <div className="flex h-14 rounded-full overflow-hidden ring-1 ring-ink/10">
        {counts.map((count, i) => {
          const dark = i % 2 === 0;
          return (
            <div
              key={i}
              className={`flex-1 flex items-center justify-center text-xl font-bold tabular-nums ${
                dark ? 'bg-ring-dark text-white' : 'bg-ring-light text-[#1c2740]'
              } ${i === 4 ? 'pr-2' : ''} ${i === 0 ? 'pl-2' : ''}`}
            >
              {count}
            </div>
          );
        })}
      </div>
      <div className="flex mt-1.5 text-xs text-muted">
        {BOX_DELAY.map((d, i) => (
          <div key={d} className="flex-1 text-center">
            {i === 0 ? 'nuove' : i === 4 ? 'sapute' : `ogni ${d}`}
          </div>
        ))}
      </div>
    </Tag>
  );
};
