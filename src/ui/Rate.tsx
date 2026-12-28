import React, { useState } from 'react';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { bank } from '../services/bank';
import { haptic } from '../services/haptics';

/**
 * One tap to say how an exercise, a text or a scenario came out. A thumbs-down takes it out of circulation;
 * a thumbs-up makes it come back more willingly. Shown only for material kept in the bank.
 */
export const Rate: React.FC<{ id: string; question?: string; compact?: boolean }> = ({ id, question = 'Com\u2019era questo esercizio?', compact = false }) => {
  const item = bank.get(id);
  const [voted, setVoted] = useState<'up' | 'down' | undefined>(item?.voted);
  if (!item) return null;
  const vote = (v: 'up' | 'down') => {
    bank.vote(id, v);
    haptic.tap();
    setVoted(v);
  };
  if (voted) {
    return (
      <p className={`text-sm font-bold text-muted ${compact ? 'mt-2' : ''}`} role="status">
        {voted === 'up' ? 'Segnato come buono.' : 'Tolto: non verrà più proposto.'}
      </p>
    );
  }
  return (
    <div className={`flex items-center gap-2 ${compact ? 'mt-2' : ''}`}>
      <span className="flex-1 text-sm text-muted">{question}</span>
      <button type="button" onClick={() => vote('up')} className="w-10 h-10 rounded-full bg-ink/6 flex items-center justify-center cursor-pointer" aria-label="Buono">
        <ThumbsUp className="w-[1.1rem] h-[1.1rem]" />
      </button>
      <button type="button" onClick={() => vote('down')} className="w-10 h-10 rounded-full bg-ink/6 flex items-center justify-center cursor-pointer" aria-label="Da scartare">
        <ThumbsDown className="w-[1.1rem] h-[1.1rem]" />
      </button>
    </div>
  );
};
