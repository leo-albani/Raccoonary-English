import React, { useEffect } from 'react';
import { X } from 'lucide-react';

/** A panel that rises from the bottom over the current screen: a short form, a choice, a confirmation. */
export const Sheet: React.FC<{
  title: string;
  onClose: () => void;
  /** Takes the whole screen, for long lists. */
  full?: boolean;
  children: React.ReactNode;
}> = ({ title, onClose, full = false, children }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-end md:items-center md:justify-center md:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`w-full bg-ground text-ink overflow-y-auto animate-rise md:rounded-[24px] md:shadow-float md:pt-3 md:pb-6 ${
          full ? 'h-dvh md:h-[min(86dvh,52rem)] md:max-w-2xl' : 'max-h-[88dvh] rounded-t-[24px] md:max-w-xl'
        } pt-[max(env(safe-area-inset-top),0.75rem)] pb-[max(env(safe-area-inset-bottom),1.25rem)]`}
      >
        <div className="page px-5">
          <div className="flex items-center justify-between gap-3 min-h-12 py-1 sticky top-0 bg-ground z-10">
            <h2 className="text-xl font-bold leading-tight text-balance min-w-0">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 w-10 h-10 -mr-2 rounded-full flex items-center justify-center text-muted hover:text-ink cursor-pointer"
              aria-label="Chiudi"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
          <div className="pt-2">{children}</div>
        </div>
      </div>
    </div>
  );
};

/** On/off switch with a visible label next to it. */
export const Toggle: React.FC<{ on: boolean; label: string; onChange: (on: boolean) => void; disabled?: boolean }> = ({ on, label, onChange, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!on)}
    className={`relative shrink-0 w-12 h-7 rounded-full p-0.5 cursor-pointer transition-colors disabled:opacity-50 after:absolute after:-inset-2.5 ${on ? 'bg-primary' : 'bg-ink/20'}`}
  >
    <span className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
  </button>
);
