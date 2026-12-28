import React, { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { dayKey, useStats } from '../services/stats';
import { haptic } from '../services/haptics';
import { playSound } from '../services/sound';

/** The moment the daily goal is reached, wherever the learner is: a short banner from the top, once a day. */
export const GoalToast: React.FC = () => {
  const stats = useStats();
  const [open, setOpen] = useState(false);
  const before = useRef<{ day: string; answers: number } | null>(null);

  useEffect(() => {
    const day = dayKey();
    const previous = before.current;
    before.current = { day, answers: stats.today.a };
    // Only a real crossing counts: not the first reading of the day's numbers, not a goal made smaller.
    if (!previous || previous.day !== day || previous.answers >= stats.goal || stats.today.a < stats.goal || stats.today.a !== previous.answers + 1) return;
    let told = '';
    try {
      told = localStorage.getItem('raccoonary_goal_told') || '';
    } catch {
      told = '';
    }
    if (told === day) return;
    try {
      localStorage.setItem('raccoonary_goal_told', day);
    } catch {
      /* not kept */
    }
    setOpen(true);
    haptic.win();
    playSound('levelAchieved');
    const timer = setTimeout(() => setOpen(false), 3800);
    return () => clearTimeout(timer);
  }, [stats.today.a, stats.goal]);

  if (!open) return null;
  return (
    <div className="fixed top-0 inset-x-0 z-[90] px-4 pt-[max(env(safe-area-inset-top),0.75rem)] pointer-events-none" role="status">
      <div className="max-w-md mx-auto rounded-2xl bg-ok text-white shadow-float px-4 py-3 flex items-center gap-3 animate-rise">
        <span className="shrink-0 w-9 h-9 rounded-full bg-white/20 flex items-center justify-center">
          <Check className="w-5 h-5" strokeWidth={3} />
        </span>
        <span className="font-bold leading-tight">Obiettivo di oggi raggiunto: {stats.goal} risposte.</span>
      </div>
    </div>
  );
};
