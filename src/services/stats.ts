import { useEffect, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';

/**
 * What the learner did, day by day: the numbers behind the daily goal, the week strip, the statistics and the
 * milestones. Kept on the device and, for signed-in learners, copied to their profile so it follows them.
 */

export interface Day {
  /** Exercises answered. */
  a: number;
  /** Of which right at the first try. */
  r: number;
  /** Words added to the tana. */
  w: number;
  /** Sessions completed (reviews, lessons, readings…). */
  s: number;
}

export type Days = Record<string, Day>;

const GOAL_KEY = 'raccoonary_goal';
export const GOALS = [10, 20, 40] as const;
const KEEP_DAYS = 400;

let scope = { userId: 'local_user', lang: 'en' };
let days: Days = {};
const listeners = new Set<() => void>();
let pushTimer: ReturnType<typeof setTimeout> | null = null;

const storeKey = () => `raccoonary_days_${scope.lang}`;
const notify = () => listeners.forEach((l) => l());

export function dayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function readLocal(): Days {
  try {
    const parsed = JSON.parse(localStorage.getItem(storeKey()) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocal(): void {
  const keys = Object.keys(days).sort();
  keys.slice(0, Math.max(0, keys.length - KEEP_DAYS)).forEach((k) => delete days[k]);
  try {
    localStorage.setItem(storeKey(), JSON.stringify(days));
  } catch {
    /* not kept */
  }
}

// Kept as a field of the profile document, which the security rules already let its owner write.
const remote = () => (db && !scope.userId.startsWith('local_user') ? doc(db, 'users', scope.userId, 'profiles', scope.lang) : null);

function merge(a: Days, b: Days): Days {
  const out: Days = { ...a };
  Object.entries(b || {}).forEach(([k, d]) => {
    const mine = out[k];
    out[k] = mine
      ? { a: Math.max(mine.a || 0, d.a || 0), r: Math.max(mine.r || 0, d.r || 0), w: Math.max(mine.w || 0, d.w || 0), s: Math.max(mine.s || 0, d.s || 0) }
      : { a: d.a || 0, r: d.r || 0, w: d.w || 0, s: d.s || 0 };
  });
  return out;
}

/** Called when the learner or the language studied changes. */
export function setStatsScope(userId: string, lang: string): void {
  scope = { userId: userId || 'local_user', lang: lang || 'en' };
  days = readLocal();
  notify();
  const ref = remote();
  if (!ref) return;
  const asked = { ...scope };
  getDoc(ref)
    .then((snap) => {
      if (asked.userId !== scope.userId || asked.lang !== scope.lang) return;
      const data = snap.exists() ? (snap.data().statsDays as Days) : null;
      if (data) {
        days = merge(days, data);
        writeLocal();
        notify();
      }
    })
    .catch(() => {});
}

function bump(field: keyof Day, by = 1): void {
  const k = dayKey();
  const d = days[k] || { a: 0, r: 0, w: 0, s: 0 };
  days = { ...days, [k]: { ...d, [field]: Math.max(0, (d[field] || 0) + by) } };
  writeLocal();
  notify();
  const ref = remote();
  if (!ref) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    setDoc(ref, { statsDays: { [k]: days[k] } }, { merge: true }).catch(() => {});
  }, 4000);
}

export const recordAnswer = (right: boolean): void => {
  bump('a');
  if (right) bump('r');
};
/** A wrong answer the learner marked as acceptable. */
export const recordOverride = (): void => bump('r');
export const recordWord = (count = 1): void => bump('w', count);
export const recordSession = (): void => bump('s');

export function getGoal(): number {
  try {
    const saved = Number(localStorage.getItem(GOAL_KEY));
    return (GOALS as readonly number[]).includes(saved) ? saved : 20;
  } catch {
    return 20;
  }
}

export function setGoal(goal: number): void {
  try {
    localStorage.setItem(GOAL_KEY, String(goal));
  } catch {
    /* not kept */
  }
  notify();
}

export interface StatsView {
  days: Days;
  goal: number;
  today: Day;
  /** The last seven days, oldest first. */
  week: Array<{ key: string; letter: string; day: Day; isToday: boolean }>;
  totals: { answers: number; right: number; words: number; sessions: number; activeDays: number; goalDays: number };
}

const LETTERS = ['D', 'L', 'M', 'M', 'G', 'V', 'S'];
const EMPTY: Day = { a: 0, r: 0, w: 0, s: 0 };

export function viewStats(): StatsView {
  const goal = getGoal();
  const now = new Date();
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i));
    const key = dayKey(date);
    return { key, letter: LETTERS[date.getDay()], day: days[key] || EMPTY, isToday: i === 6 };
  });
  const all = Object.values(days);
  return {
    days,
    goal,
    today: days[dayKey()] || EMPTY,
    week,
    totals: {
      answers: all.reduce((n, d) => n + (d.a || 0), 0),
      right: all.reduce((n, d) => n + (d.r || 0), 0),
      words: all.reduce((n, d) => n + (d.w || 0), 0),
      sessions: all.reduce((n, d) => n + (d.s || 0), 0),
      activeDays: all.filter((d) => (d.a || 0) > 0).length,
      goalDays: all.filter((d) => (d.a || 0) >= goal).length,
    },
  };
}

export function subscribeStats(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useStats(): StatsView {
  const [, tick] = useState(0);
  useEffect(() => subscribeStats(() => tick((n) => n + 1)), []);
  return viewStats();
}
