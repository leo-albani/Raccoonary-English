import React from 'react';
import { Check } from 'lucide-react';
import { GrammarTopicProgress, UserProfile, VocabItem } from '../types';
import { GOALS, setGoal, useStats } from '../services/stats';
import { ladders } from '../services/milestones';

/**
 * The learner's progress: today's goal, the week, the totals, how well the words are known, the milestones.
 * Shown inside a full-screen sheet.
 */

export const GoalRing: React.FC<{ value: number; goal: number; size?: number }> = ({ value, goal, size = 72 }) => {
  const stroke = Math.max(6, size * 0.11);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const done = value >= goal;
  const share = Math.min(1, value / Math.max(1, goal));
  return (
    <span className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${value} su ${goal} risposte oggi`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-ink/10" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={done ? 'var(--ok)' : 'var(--primary)'}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - share)}
          style={{ transition: 'stroke-dashoffset 600ms ease-out' }}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-bold tabular-nums" style={{ fontSize: size * 0.3 }}>
        {done ? <Check style={{ width: size * 0.38, height: size * 0.38 }} className="text-ok-ink" strokeWidth={3} /> : value}
      </span>
    </span>
  );
};

/** Seven days at a glance: a mark for each day with at least one answer, filled when the goal was reached. */
export const WeekStrip: React.FC<{ className?: string }> = ({ className = '' }) => {
  const stats = useStats();
  return (
    <ol className={`grid grid-cols-7 gap-1.5 ${className}`} aria-label="Ultimi sette giorni">
      {stats.week.map(({ key, letter, day, isToday }) => {
        const reached = day.a >= stats.goal;
        const active = day.a > 0;
        return (
          <li key={key} className="min-w-0 flex flex-col items-center gap-1" aria-label={`${letter}: ${day.a} risposte`}>
            <span className={`text-xs font-bold ${isToday ? 'text-ink' : 'text-muted'}`}>{letter}</span>
            <span
              className={`w-full max-w-8 aspect-square rounded-full flex items-center justify-center text-xs font-bold ${
                reached ? 'bg-ok text-white' : active ? 'bg-primary/15 text-primary' : 'bg-ink/8 text-muted'
              } ${isToday ? 'ring-2 ring-primary/50 ring-offset-2 ring-offset-surface' : ''}`}
            >
              {reached ? <Check className="w-4 h-4" strokeWidth={3} /> : active ? day.a : ''}
            </span>
          </li>
        );
      })}
    </ol>
  );
};

interface ProgressProps {
  user: UserProfile;
  vocabItems: VocabItem[];
  grammarProgress: Record<string, GrammarTopicProgress>;
}

const BOX_LABELS = ['Nuove', 'In arrivo', 'A metà', 'Quasi', 'Sicure'];

export const Progress: React.FC<ProgressProps> = ({ user, vocabItems, grammarProgress }) => {
  const stats = useStats();
  const boxes = [1, 2, 3, 4, 5].map((b) => vocabItems.filter((v) => Math.min(5, Math.max(1, v.box)) === b).length);
  const maxBox = Math.max(1, ...boxes);
  const accuracy = stats.totals.answers ? Math.round((stats.totals.right / stats.totals.answers) * 100) : null;
  const maxDay = Math.max(stats.goal, ...stats.week.map((d) => d.day.a));
  const views = ladders({ user, vocab: vocabItems, grammar: grammarProgress, stats });
  const card = 'bg-surface rounded-[20px] border border-edge shadow-card';
  const heading = 'text-lg font-bold mb-2';
  const left = Math.max(0, stats.goal - stats.today.a);

  return (
    <div className="space-y-7 pb-4">
      <section>
        <div className={`${card} p-4 flex items-center gap-4`}>
          <GoalRing value={stats.today.a} goal={stats.goal} size={84} />
          <div className="min-w-0">
            <p className="text-lg font-bold leading-tight">{left === 0 ? 'Obiettivo di oggi raggiunto' : `Ancora ${left} per l'obiettivo di oggi`}</p>
            <p className="text-muted mt-0.5">
              {stats.today.a} su {stats.goal} risposte, {stats.today.r} giuste
            </p>
          </div>
        </div>
        <fieldset className="mt-3">
          <legend className="text-sm font-bold text-muted mb-1.5 px-1">Quante risposte al giorno</legend>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-ink/6">
            {GOALS.map((g, i) => (
              <button
                key={g}
                type="button"
                aria-pressed={stats.goal === g}
                onClick={() => setGoal(g)}
                className={`h-12 rounded-xl font-bold cursor-pointer leading-tight ${stats.goal === g ? 'bg-surface shadow-card text-ink' : 'text-muted'}`}
              >
                {g}
                <span className="block text-xs font-medium">{['con calma', 'regolare', 'intenso'][i]}</span>
              </button>
            ))}
          </div>
        </fieldset>
      </section>

      <section>
        <h3 className={heading}>Questa settimana</h3>
        <div className={`${card} p-4`}>
          <div className="relative flex items-end justify-between gap-2 h-36" role="img" aria-label="Risposte al giorno negli ultimi sette giorni">
            <span className="absolute inset-x-0 border-t-2 border-dashed border-primary/40" style={{ bottom: `${(stats.goal / maxDay) * 100}%` }} />
            {stats.week.map(({ key, day, isToday }) => (
              <span key={key} className="relative flex-1 h-full flex flex-col justify-end items-center">
                {day.a > 0 && <span className="text-xs font-bold tabular-nums mb-1">{day.a}</span>}
                <span
                  className={`w-full max-w-9 rounded-t-lg ${day.a >= stats.goal ? 'bg-ok' : isToday ? 'bg-primary' : 'bg-primary/45'}`}
                  style={{ height: `${Math.max(day.a > 0 ? 4 : 1.5, (day.a / maxDay) * 78)}%` }}
                />
              </span>
            ))}
          </div>
          <div className="flex justify-between gap-2 mt-2">
            {stats.week.map(({ key, letter, isToday }) => (
              <span key={key} className={`flex-1 text-center text-xs font-bold ${isToday ? 'text-ink' : 'text-muted'}`}>
                {letter}
              </span>
            ))}
          </div>
          <p className="text-sm text-muted mt-3">La linea tratteggiata è il tuo obiettivo. In verde i giorni in cui l'hai raggiunto.</p>
        </div>
      </section>

      <section>
        <h3 className={heading}>In totale</h3>
        <dl className="grid grid-cols-2 gap-2.5">
          {[
            { label: 'giorni di fila', value: user.streakCount || 0 },
            { label: 'giorni di studio', value: stats.totals.activeDays },
            { label: 'risposte date', value: stats.totals.answers },
            { label: 'giuste al primo colpo', value: accuracy === null ? 'nessun dato' : `${accuracy}%` },
            { label: 'sessioni finite', value: stats.totals.sessions },
            { label: 'ghiande', value: user.totalAcorns || 0 },
          ].map((t) => (
            <div key={t.label} className={`${card} px-4 py-3`}>
              <dd className="text-2xl font-bold tabular-nums leading-tight">{typeof t.value === 'number' ? t.value.toLocaleString('it-IT') : t.value}</dd>
              <dt className="text-sm text-muted">{t.label}</dt>
            </div>
          ))}
        </dl>
        <p className="text-sm text-muted mt-2">Risposte e sessioni si contano da quando esiste questa pagina.</p>
      </section>

      <section>
        <h3 className={heading}>Quanto sai le tue parole</h3>
        <div className={`${card} p-4 space-y-2.5`}>
          {boxes.map((count, i) => (
            <div key={i} className="flex items-center gap-3">
              <span className="w-20 shrink-0 text-sm font-bold">{BOX_LABELS[i]}</span>
              <span className="flex-1 h-4 rounded-full bg-ink/8 overflow-hidden">
                <span className={`block h-full rounded-full ${i % 2 ? 'bg-primary' : 'bg-ring-dark'}`} style={{ width: `${(count / maxBox) * 100}%` }} />
              </span>
              <span className="w-9 shrink-0 text-right text-sm font-bold tabular-nums">{count}</span>
            </div>
          ))}
          <p className="text-sm text-muted pt-1">Una parola sale di una scatola ogni volta che la sai, e torna alla prima quando la sbagli.</p>
        </div>
      </section>

      <section>
        <h3 className={heading}>Traguardi</h3>
        <ul className={`${card} divide-y divide-edge overflow-hidden`}>
          {views.map((l) => (
            <li key={l.id} className="px-4 py-3.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-bold">{l.title}</span>
                <span className="text-sm text-muted tabular-nums">{l.unit(l.value)}</span>
              </div>
              <div className="flex items-center gap-1.5 mt-2.5">
                {l.steps.map((s) => {
                  const done = l.value >= s;
                  const isNext = s === l.next;
                  return (
                    <span
                      key={s}
                      className={`flex-1 h-9 rounded-full flex items-center justify-center text-xs font-bold tabular-nums ${
                        done ? 'bg-reward text-on-reward' : isNext ? 'bg-reward-soft text-reward-ink outline outline-2 outline-reward/60' : 'bg-ink/6 text-muted'
                      }`}
                      aria-label={`${s}${done ? ', raggiunto' : ''}`}
                    >
                      {s >= 1000 ? `${s / 1000}k` : s}
                    </span>
                  );
                })}
              </div>
              <p className="text-sm text-muted mt-2">{l.next === null ? 'Tutti raggiunti.' : `Prossimo: ${l.unit(l.next)}. Te ne mancano ${(l.next - l.value).toLocaleString('it-IT')}.`}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};
