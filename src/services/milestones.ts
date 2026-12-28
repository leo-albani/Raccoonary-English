import { GrammarTopicProgress, UserProfile, VocabItem } from '../types';
import { StatsView } from './stats';

/** Things worth marking: each line is a ladder of targets, and where the learner stands on it. */

export interface Ladder {
  id: string;
  title: string;
  /** "12 parole", "3 giorni"… */
  unit: (n: number) => string;
  value: number;
  steps: number[];
}

export interface LadderView extends Ladder {
  reached: number[];
  next: number | null;
  /** 0..1 towards the next step (1 when the ladder is finished). */
  progress: number;
}

const plural = (one: string, many: string) => (n: number) => `${n.toLocaleString('it-IT')} ${n === 1 ? one : many}`;

export function ladders(input: { user: UserProfile; vocab: VocabItem[]; grammar: Record<string, GrammarTopicProgress>; stats: StatsView }): LadderView[] {
  const { user, vocab, grammar, stats } = input;
  const list: Ladder[] = [
    { id: 'words', title: 'Parole nella tana', unit: plural('parola', 'parole'), value: vocab.length, steps: [10, 50, 100, 250, 500, 1000] },
    { id: 'safe', title: 'Parole che sai', unit: plural('parola sicura', 'parole sicure'), value: vocab.filter((v) => v.box >= 4).length, steps: [5, 25, 50, 100, 250, 500] },
    { id: 'streak', title: 'Giorni di fila', unit: plural('giorno', 'giorni'), value: user.streakCount || 0, steps: [3, 7, 14, 30, 60, 100, 365] },
    { id: 'goal', title: 'Obiettivo del giorno', unit: plural('giorno centrato', 'giorni centrati'), value: stats.totals.goalDays, steps: [1, 7, 30, 100] },
    { id: 'right', title: 'Risposte giuste', unit: plural('risposta giusta', 'risposte giuste'), value: stats.totals.right, steps: [50, 250, 1000, 5000, 10000] },
    { id: 'grammar', title: 'Grammatica', unit: plural('argomento superato', 'argomenti superati'), value: Object.values(grammar).filter((g) => g?.passed).length, steps: [1, 5, 10, 20, 40] },
    { id: 'acorns', title: 'Ghiande', unit: plural('ghianda', 'ghiande'), value: user.totalAcorns || 0, steps: [100, 500, 1000, 2500, 5000] },
  ];
  return list.map((l) => {
    const reached = l.steps.filter((s) => l.value >= s);
    const next = l.steps.find((s) => l.value < s) ?? null;
    const floor = reached.length ? reached[reached.length - 1] : 0;
    return { ...l, reached, next, progress: next === null ? 1 : Math.max(0, Math.min(1, (l.value - floor) / (next - floor))) };
  });
}

const SEEN_KEY = 'raccoonary_milestones_seen';

/** Steps reached since the last time the learner was told: at most one is announced at a time. */
export function freshMilestone(views: LadderView[]): { ladder: LadderView; step: number } | null {
  let seen: Record<string, number> = {};
  try {
    seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '{}');
  } catch {
    seen = {};
  }
  const first = Object.keys(seen).length === 0;
  let found: { ladder: LadderView; step: number } | null = null;
  views.forEach((l) => {
    const top = l.reached.length ? l.reached[l.reached.length - 1] : 0;
    if (top > (seen[l.id] || 0)) {
      // The first time, everything already reached is taken as known: no fanfare for old progress.
      if (!first && !found) found = { ladder: l, step: top };
      else seen[l.id] = top;
    }
  });
  if (first) {
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify({ ...seen, _: 1 }));
    } catch {
      /* not kept */
    }
  }
  return found;
}

export function markMilestoneSeen(id: string, step: number): void {
  try {
    const seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '{}');
    seen[id] = step;
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
  } catch {
    /* not kept */
  }
}
