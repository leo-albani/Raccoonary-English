import React, { useMemo } from 'react';

const COLORS = ['var(--primary)', 'var(--reward)', 'var(--ok)', 'var(--bad)', 'var(--ring-dark)', '#ffffff'];

/** A burst of paper for the moments worth celebrating. Pure CSS, removed from the tree when the parent unmounts. */
export const Confetti: React.FC<{ pieces?: number }> = ({ pieces = 42 }) => {
  const items = useMemo(
    () =>
      Array.from({ length: pieces }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.5,
        duration: 1.8 + Math.random() * 1.4,
        drift: (Math.random() - 0.5) * 160,
        spin: (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 540),
        size: 7 + Math.random() * 7,
        color: COLORS[i % COLORS.length],
        round: Math.random() < 0.3,
      })),
    [pieces]
  );
  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden" aria-hidden="true">
      {items.map((p, i) => (
        <span
          key={i}
          className="confetti-piece absolute top-[-5%]"
          style={
            {
              left: `${p.left}%`,
              width: p.size,
              height: p.round ? p.size : p.size * 0.5,
              borderRadius: p.round ? '50%' : 2,
              background: p.color,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.duration}s`,
              '--drift': `${p.drift}px`,
              '--spin': `${p.spin}deg`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
};

/** Counts up to a number, for rewards. */
export const CountUp: React.FC<{ to: number; duration?: number; className?: string }> = ({ to, duration = 900, className }) => {
  const [value, setValue] = React.useState(0);
  React.useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || to <= 0) {
      setValue(to);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      setValue(Math.round(to * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to, duration]);
  return <span className={className}>{value}</span>;
};
