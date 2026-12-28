import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Plus, Search, Volume2, X } from 'lucide-react';
import { Mascot } from '../mascot/Mascot';
import {
  Exercise,
  ExerciseError,
  GrammarTopic,
  GrammarTopicProgress,
  SharedLanguagePairContent,
  UserProfile,
  VocabItem,
} from '../types';
import { GRAMMAR_SYLLABUS, IRREGULAR_VERBS } from '../data/grammarSyllabus';
import { GrammarLesson } from '../services/gemini';
import { grammarContent, openContent, prepareContent } from '../services/content';
import { Live, useLive } from '../services/live';
import { NextIsComing } from '../ui/Waiting';
import { useGrowing } from '../ui/useGrowing';
import { NATIVE_LANGUAGES, TARGET_LANGUAGES } from '../data/languages';
import { playSound } from '../services/sound';
import { canSpeak, speak } from '../services/speech';
import { ExercisePlayer, fromLegacyExercise, PlayExercise, PlayOutcome } from '../ui/ExercisePlayer';
import { Markdown } from '../ui/Markdown';
import { TailProgress } from '../ui/TailRings';
import { Confetti } from '../ui/Confetti';

interface GrammarProps {
  onSaveErrorVocab: (item: VocabItem) => void;
  onSaveExerciseError?: (item: ExerciseError) => void;
  selectedTopicId?: string | null;
  grammarProgress?: Record<string, GrammarTopicProgress>;
  onUpdateGrammarProgress?: (progress: GrammarTopicProgress) => void;
  lastActiveTopicId?: string | null;
  onSetLastActiveTopicId?: (topicId: string) => void;
  sharedContent?: SharedLanguagePairContent | null;
  userProfile?: UserProfile;
  /** Tells the shell to hide the bottom bar during the exercises. */
  onImmersiveChange?: (immersive: boolean) => void;
  t?: (key: string, params?: Record<string, string | number>) => string;
}

type Tab = 'topics' | 'special' | 'irregular';
type View = 'list' | 'topic' | 'practice' | 'result';

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const PASS_PERCENT = 70;

const randomId = (prefix: string) => `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

export const Grammar: React.FC<GrammarProps> = ({
  onSaveErrorVocab,
  onSaveExerciseError,
  selectedTopicId,
  grammarProgress = {},
  onUpdateGrammarProgress,
  lastActiveTopicId,
  onSetLastActiveTopicId,
  sharedContent,
  userProfile,
  onImmersiveChange,
}) => {
  const allTopics: GrammarTopic[] = useMemo(
    () =>
      sharedContent?.syllabus
        ? [
            ...(sharedContent.syllabus.base || []),
            ...(sharedContent.syllabus.intermedio || []),
            ...(sharedContent.syllabus.avanzato || []),
          ]
        : GRAMMAR_SYLLABUS,
    [sharedContent]
  );
  const specialSections = sharedContent?.specialSections || [];
  const showIrregular = sharedContent?.irregularVerbsEquivalent ? sharedContent.irregularVerbsEquivalent.applicabile : true;
  const irregularVerbs = sharedContent?.irregularVerbsEquivalent?.verbi || IRREGULAR_VERBS;

  const targetLang = userProfile?.activeProfileId || 'en';
  const nativeLang = userProfile?.nativeLanguage || 'it';
  const targetName = TARGET_LANGUAGES.find((l) => l.code === targetLang)?.name || targetLang.toUpperCase();
  const nativeName = NATIVE_LANGUAGES.find((l) => l.code === nativeLang)?.name || nativeLang.toUpperCase();
  const speechOk = useMemo(() => canSpeak(), []);

  const activeLevel = userProfile?.livelloStudioAttivo || 'A1';
  const nextLevel = LEVELS[LEVELS.indexOf(activeLevel) + 1] || null;

  const [tab, setTab] = useState<Tab>('topics');
  const [levelFilter, setLevelFilter] = useState<string>(activeLevel);
  const [view, setView] = useState<View>(selectedTopicId ? 'topic' : 'list');
  const [topic, setTopic] = useState<GrammarTopic | null>(
    selectedTopicId ? allTopics.find((tp) => tp.id === selectedTopicId) || null : null
  );

  // The lesson is used while it is being written: the rule first, then one exercise after the other.
  const [live, setLive] = useState<Live<GrammarLesson> | null>(null);
  useLive(live);
  const [session, setSession] = useState(0);
  const langs = { targetLang, nativeLang, targetName, nativeName };
  const lesson = live?.value || null;
  const pending = Boolean(live && !live.done);
  const theory = lesson?.theory || '';
  const generic = Boolean(live?.done && lesson?.fallback);
  const { plays, raws: rawExercises } = useGrowing<Exercise>(
    lesson?.exercises || [],
    (ex, i) => ex.id || `ex_${i}`,
    (ex, i) => fromLegacyExercise(ex, i),
    session
  );
  // A small head start, so that answering fast never catches up with the writing.
  const loading = pending && plays.length < 3;
  const loadFailed = Boolean(live?.done && (live.failed || !plays.length));
  const [index, setIndex] = useState(0);
  const [outcomes, setOutcomes] = useState<Record<number, PlayOutcome>>({});
  const requestRef = useRef(0);

  const [specialIndex, setSpecialIndex] = useState(0);
  const [specialQuery, setSpecialQuery] = useState('');
  const [verbQuery, setVerbQuery] = useState('');
  const [savedEntries, setSavedEntries] = useState<Set<string>>(new Set());

  useEffect(() => {
    onImmersiveChange?.(view === 'practice');
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onImmersiveChange?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view, topic]);

  const loadLesson = (target: GrammarTopic) => {
    requestRef.current++;
    setSession((n) => n + 1);
    setLive(openContent(grammarContent(target.name, target.level, langs)));
  };

  const openTopic = (target: GrammarTopic) => {
    setTopic(target);
    setView('topic');
    onSetLastActiveTopicId?.(target.id);
    loadLesson(target);
  };

  // Arriving from the Home with a topic already chosen
  useEffect(() => {
    if (topic && view === 'topic' && !live) loadLesson(topic);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // On the list, the exercises of the topic the learner is most likely to open next are written ahead.
  useEffect(() => {
    if (view !== 'list') return;
    const nextUp = allTopics.find((tp) => tp.level === activeLevel && !grammarProgress[tp.id]?.passed);
    if (!nextUp) return;
    const timer = setTimeout(() => prepareContent(grammarContent(nextUp.name, nextUp.level, langs)), 1200);
    return () => clearTimeout(timer);
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  const startPractice = () => {
    setIndex(0);
    setOutcomes({});
    setView('practice');
  };

  const recordError = (ex: Exercise) => {
    if (!topic) return;
    if (onSaveExerciseError) {
      onSaveExerciseError({
        id: randomId('grammar'),
        domanda: ex.domanda,
        rispostaCorretta: ex.rispostaCorretta,
        tipo: 'grammatica',
        argomentoRiferimento: topic.name,
        createdAt: Date.now(),
        box: 1,
        nextReviewAt: Date.now(),
        wrongCount: 1,
        lastReviewedAt: null,
        correctStreak: 0,
        spiegazione: ex.spiegazione,
        ...(ex.opzioni && ex.opzioni.length >= 2 ? { opzioni: ex.opzioni } : {}),
      });
    }
  };

  const finish = (finalOutcomes: Record<number, PlayOutcome>) => {
    if (!topic) return;
    const right = plays.filter((_, i) => finalOutcomes[i] && finalOutcomes[i] !== 'wrong').length;
    const percent = Math.round((right / Math.max(1, plays.length)) * 100);
    const previous = grammarProgress[topic.id];
    // Generic stand-in exercises do not test this topic, so they cannot pass it.
    if (!generic && onUpdateGrammarProgress) {
      onUpdateGrammarProgress({
        topicId: topic.id,
        topicName: topic.name,
        exercisesCompleted: (previous?.exercisesCompleted || 0) + plays.length,
        lastGeneratedAt: Date.now(),
        currentExerciseSet: rawExercises,
        passed: Boolean(previous?.passed) || percent >= PASS_PERCENT,
        bestScorePercent: Math.max(previous?.bestScorePercent || 0, percent),
        lastScorePercent: percent,
        attemptsCount: (previous?.attemptsCount || 0) + 1,
      });
    }
    playSound(!previous?.passed && percent >= PASS_PERCENT && !generic ? 'levelAchieved' : 'sessionComplete');
    setView('result');
  };

  const next = () => {
    // The mistake is filed for review only now, so "it was right" can still take it back.
    if (outcomes[index] === 'wrong' && rawExercises[index]) recordError(rawExercises[index]);
    setIndex(index + 1);
  };

  // Past the last exercise: the result, unless more exercises are still being written.
  useEffect(() => {
    if (view === 'practice' && !pending && plays.length > 0 && index >= plays.length) finish(outcomes);
  }, [view, pending, index, plays.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // While the learner looks at the result, the next set for this topic is prepared.
  useEffect(() => {
    if (view === 'result' && topic) prepareContent(grammarContent(topic.name, topic.level, langs));
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- Exercises ---------- */

  if (view === 'practice' && topic && !plays[index]) {
    return (
      <div className="max-w-xl mx-auto min-h-dvh flex flex-col px-5 pt-[max(env(safe-area-inset-top),0.75rem)]">
        <div className="flex items-center h-12">
          <button
            type="button"
            onClick={() => setView('topic')}
            className="shrink-0 w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-muted hover:text-ink cursor-pointer"
            aria-label="Esci dagli esercizi"
          >
            <X className="w-6 h-6" />
          </button>
        </div>
        <NextIsComing />
      </div>
    );
  }

  if (view === 'practice' && topic && plays[index]) {
    const total = pending ? Math.max(plays.length, 10) : plays.length;
    return (
      <div className="max-w-xl mx-auto min-h-dvh flex flex-col px-5 pt-[max(env(safe-area-inset-top),0.75rem)]">
        <div className="flex items-center gap-3 h-12">
          <button
            type="button"
            onClick={() => setView('topic')}
            className="shrink-0 w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-muted hover:text-ink cursor-pointer"
            aria-label="Esci dagli esercizi"
          >
            <X className="w-6 h-6" />
          </button>
          <TailProgress value={index / total} className="flex-1" label="Avanzamento degli esercizi" />
          <span className="shrink-0 text-sm font-bold tabular-nums text-muted">
            {index + 1}/{total}
          </span>
        </div>
        <ExercisePlayer
          key={`${plays[index].id}_${index}`}
          exercise={plays[index]}
          lang={targetLang}
          onResult={(outcome) => {
            setOutcomes((prev) => ({ ...prev, [index]: outcome }));
            playSound(outcome === 'wrong' ? 'review' : 'correct');
          }}
          onOverride={() => setOutcomes((prev) => ({ ...prev, [index]: 'right' }))}
          onNext={next}
          nextLabel={index + 1 < plays.length || pending ? 'Continua' : 'Vedi il risultato'}
        />
      </div>
    );
  }

  /* ---------- Result ---------- */

  if (view === 'result' && topic) {
    const right = plays.filter((_, i) => outcomes[i] && outcomes[i] !== 'wrong').length;
    const percent = Math.round((right / Math.max(1, plays.length)) * 100);
    const passed = percent >= PASS_PERCENT;
    const wrong = plays.filter((_, i) => outcomes[i] === 'wrong');
    return (
      <div className="max-w-xl mx-auto pb-28">
        {passed && !generic && <Confetti />}
        <header className="bg-tela text-[#1c2740] rounded-b-[28px] px-5 pb-6 pt-[max(env(safe-area-inset-top),1.25rem)] text-center">
          <Mascot pose={passed ? 'happy' : 'thinking'} size={150} variant="blend" mood={passed ? 'cheer' : 'idle'} className="mx-auto" />
          <h1 className="text-[1.75rem] leading-tight font-bold mt-1">
            {right} su {plays.length}
          </h1>
          <p className="opacity-75 mt-1">
            {generic
              ? 'Erano esercizi generici: non contano per questo argomento.'
              : passed
              ? `Argomento superato (serve il ${PASS_PERCENT}%).`
              : `Per superare l'argomento serve il ${PASS_PERCENT}%. Rileggi la regola e riprova.`}
          </p>
        </header>

        <div className="px-5 mt-6 space-y-6">
          {wrong.length > 0 && (
            <section>
              <h2 className="text-lg font-bold mb-2">Da rivedere</h2>
              <ul className="bg-surface rounded-[20px] border border-edge divide-y divide-edge overflow-hidden shadow-card">
                {wrong.map((ex) => (
                  <li key={ex.id} className="px-4 py-3">
                    {ex.prompt && <p className="text-sm text-muted leading-snug">{ex.prompt}</p>}
                    <p className="font-word text-lg font-semibold leading-snug mt-0.5">{ex.answer}</p>
                    {ex.explanation && <p className="text-sm mt-1 leading-snug">{ex.explanation}</p>}
                  </li>
                ))}
              </ul>
              {onSaveExerciseError && <p className="text-sm text-muted mt-2">Li ritrovi nel Ripasso, tra gli errori.</p>}
            </section>
          )}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => {
                setView('topic');
                loadLesson(topic);
              }}
              className={`${passed ? 'btn-secondary' : 'btn-zucca'} w-full text-base`}
            >
              Altri esercizi su questo argomento
            </button>
            <button type="button" onClick={() => setView('list')} className={`${passed ? 'btn-zucca' : 'btn-secondary'} w-full text-base`}>
              Torna agli argomenti
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ---------- Topic: the rule, then the exercises ---------- */

  if (view === 'topic' && topic) {
    const progress = grammarProgress[topic.id];
    return (
      <div className="max-w-xl mx-auto px-5 pt-[max(env(safe-area-inset-top),1rem)] pb-48">
        <button
          type="button"
          onClick={() => {
            requestRef.current++;
            setView('list');
          }}
          className="flex items-center gap-1.5 h-10 -ml-1 pr-3 text-sm font-bold text-muted hover:text-ink cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
          Grammatica
        </button>

        <div className="flex items-center gap-2 mt-3 text-sm font-bold">
          <span className="px-2.5 py-0.5 rounded-full bg-primary text-on-primary">{topic.level}</span>
          {progress?.passed ? (
            <span className="flex items-center gap-1 text-ok-ink">
              <Check className="w-4 h-4" /> Superato, migliore {progress.bestScorePercent}%
            </span>
          ) : progress?.attemptsCount ? (
            <span className="text-muted">Migliore finora {progress.bestScorePercent}%</span>
          ) : null}
        </div>
        <h1 className="text-[1.75rem] leading-tight font-bold mt-2 text-balance">{topic.name}</h1>
        <p className="mt-2 leading-relaxed">{topic.summary}</p>

        {topic.examples?.length > 0 && (
          <ul className="mt-4 space-y-1.5 border-l-[3px] border-primary/40 pl-4">
            {topic.examples.map((example, i) => (
              <li key={i} className="font-word text-lg leading-snug" lang={targetLang}>
                {example}
              </li>
            ))}
          </ul>
        )}

        {pending && !theory && (
          <div className="flex items-center gap-3.5 mt-8">
            <Mascot pose="thinking" size={72} disableEntrance />
            <p className="leading-snug">Scrivo la spiegazione…</p>
          </div>
        )}

        {theory && (
          <section className="bento-card mt-6" aria-label="Spiegazione">
            <Markdown text={theory} />
          </section>
        )}

        {generic && !loading && (
          <p className="mt-4 rounded-2xl bg-reward-soft p-3.5 text-sm leading-snug">
            Non sono riuscito a scrivere esercizi su questo argomento: quelli pronti sono generici e non contano per superarlo. Riprova tra poco.
          </p>
        )}

        {loadFailed && !loading && (
          <p role="alert" className="mt-6 rounded-2xl bg-bad-soft text-bad-ink p-3.5 text-sm font-medium leading-snug">
            Non sono riuscito a preparare gli esercizi. Controlla la connessione e riprova.
          </p>
        )}

        <div className="fixed bottom-16 inset-x-0 z-30 pb-[env(safe-area-inset-bottom)] pointer-events-none">
          <div className="max-w-xl mx-auto px-5 pb-3 pt-6 bg-gradient-to-t from-ground via-ground to-transparent pointer-events-auto">
            {loadFailed && !loading ? (
              <button type="button" onClick={() => loadLesson(topic)} className="btn-zucca w-full text-base">
                Riprova
              </button>
            ) : (
              <button type="button" onClick={startPractice} disabled={loading || !plays.length} className="btn-zucca w-full text-base">
                {loading ? 'Preparo gli esercizi…' : pending ? 'Fai gli esercizi' : `Fai gli esercizi, ${plays.length}`}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  /* ---------- Lists ---------- */

  const topicRow = (tp: GrammarTopic) => {
    const progress = grammarProgress[tp.id];
    return (
      <li key={tp.id}>
        <button
          type="button"
          onClick={() => openTopic(tp)}
          className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left cursor-pointer active:bg-ground transition-colors"
        >
          <span
            className={`shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold tabular-nums ${
              progress?.passed
                ? 'bg-ok text-white'
                : progress?.attemptsCount
                ? 'bg-reward-soft text-reward-ink'
                : 'border-[1.5px] border-line/40 text-muted'
            }`}
            aria-hidden="true"
          >
            {progress?.passed ? <Check className="w-5 h-5" /> : progress?.attemptsCount ? `${progress.bestScorePercent}%` : tp.level}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block font-bold leading-tight">{tp.name}</span>
            <span className="text-sm text-muted leading-snug mt-0.5 line-clamp-2">{tp.summary}</span>
            {lastActiveTopicId === tp.id && !progress?.passed && (
              <span className="inline-block text-xs font-bold text-primary mt-1">Ultimo aperto</span>
            )}
          </span>
          <ChevronRight className="w-5 h-5 text-muted shrink-0" />
        </button>
      </li>
    );
  };

  const topicGroup = (title: string, note: string, topics: GrammarTopic[]) =>
    topics.length > 0 && (
      <section key={title}>
        <div className="flex items-baseline justify-between gap-3 mb-2">
          <h2 className="text-lg font-bold">{title}</h2>
          <span className="text-sm text-muted tabular-nums">
            {topics.filter((tp) => grammarProgress[tp.id]?.passed).length} di {topics.length} superati
          </span>
        </div>
        {note && <p className="text-sm text-muted -mt-1 mb-2.5">{note}</p>}
        <ul className="bg-surface rounded-[20px] border border-edge divide-y divide-edge overflow-hidden shadow-card">{topics.map(topicRow)}</ul>
      </section>
    );

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'topics', label: 'Argomenti' },
    ...(specialSections.length ? [{ id: 'special' as Tab, label: 'Approfondimenti' }] : []),
    ...(showIrregular ? [{ id: 'irregular' as Tab, label: 'Verbi irregolari' }] : []),
  ];

  const section = specialSections[specialIndex] || specialSections[0];
  const entries = (section?.voci || []).filter(
    (v) =>
      v.voce.toLowerCase().includes(specialQuery.toLowerCase()) || v.significato.toLowerCase().includes(specialQuery.toLowerCase())
  );
  const verbs = irregularVerbs.filter((v) =>
    [v.base, v.translation, v.pastSimple, v.pastParticiple].some((f) => f.toLowerCase().includes(verbQuery.toLowerCase()))
  );

  return (
    <div className="max-w-xl mx-auto px-5 pt-[max(env(safe-area-inset-top),1.25rem)] pb-28">
      <h1 className="text-2xl font-bold">Grammatica</h1>

      {tabs.length > 1 && (
        <div
          className="grid gap-1 p-1 rounded-2xl bg-ink/6 mt-4"
          style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
          role="tablist"
        >
          {tabs.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`h-10 rounded-xl text-sm font-bold cursor-pointer transition-colors ${
                tab === id ? 'bg-surface shadow-card text-ink' : 'text-muted'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {tab === 'topics' && (
        <>
          <div className="flex gap-1.5 overflow-x-auto -mx-5 px-5 mt-4 pb-1" role="group" aria-label="Livello">
            {['TUTTI', ...LEVELS].map((lvl) => (
              <button
                key={lvl}
                type="button"
                aria-pressed={levelFilter === lvl}
                onClick={() => setLevelFilter(lvl)}
                className={`shrink-0 h-9 px-3.5 rounded-full text-sm font-bold cursor-pointer border-[1.5px] transition-colors ${
                  levelFilter === lvl ? 'bg-primary border-primary text-on-primary' : 'bg-surface border-edge text-ink'
                }`}
              >
                {lvl === 'TUTTI' ? 'Tutti' : lvl}
                {lvl === activeLevel ? ' (il tuo)' : ''}
              </button>
            ))}
          </div>

          <div className="space-y-7 mt-5">
            {levelFilter === 'TUTTI'
              ? LEVELS.map((lvl) => topicGroup(`Livello ${lvl}`, '', allTopics.filter((tp) => tp.level === lvl)))
              : levelFilter === activeLevel
              ? [
                  topicGroup(`Il tuo livello, ${activeLevel}`, '', allTopics.filter((tp) => tp.level === activeLevel)),
                  nextLevel &&
                    topicGroup(
                      `Un passo avanti, ${nextLevel}`,
                      'Qualche argomento del livello successivo, per non restare fermo.',
                      allTopics
                        .filter((tp) => tp.level === nextLevel)
                        .slice(0, Math.max(1, Math.round(allTopics.filter((tp) => tp.level === activeLevel).length * 0.3)))
                    ),
                ]
              : topicGroup(`Livello ${levelFilter}`, '', allTopics.filter((tp) => tp.level === levelFilter))}
            {allTopics.filter((tp) => levelFilter === 'TUTTI' || tp.level === levelFilter).length === 0 && (
              <p className="text-muted">Non ci sono ancora argomenti per questo livello.</p>
            )}
          </div>
        </>
      )}

      {tab === 'special' && section && (
        <>
          <div className="flex gap-1.5 overflow-x-auto -mx-5 px-5 mt-4 pb-1">
            {specialSections.map((sec, i) => (
              <button
                key={sec.id || i}
                type="button"
                aria-pressed={specialIndex === i}
                onClick={() => {
                  setSpecialIndex(i);
                  setSpecialQuery('');
                }}
                className={`shrink-0 h-9 px-3.5 rounded-full text-sm font-bold cursor-pointer border-[1.5px] transition-colors ${
                  specialIndex === i ? 'bg-primary border-primary text-on-primary' : 'bg-surface border-edge text-ink'
                }`}
              >
                {sec.nome}
              </button>
            ))}
          </div>
          <label className="relative block mt-4">
            <Search className="w-5 h-5 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={specialQuery}
              onChange={(e) => setSpecialQuery(e.target.value)}
              placeholder={`Cerca in ${section.nome}`}
              className="input-tana pl-11"
            />
          </label>
          <ul className="bg-surface rounded-[20px] border border-edge divide-y divide-edge overflow-hidden shadow-card mt-4">
            {entries.map((entry, i) => {
              const entryKey = `${section.id}_${entry.voce}`;
              const saved = savedEntries.has(entryKey);
              return (
                <li key={`${entry.voce}_${i}`} className="flex items-start gap-3 px-4 py-3">
                  <span className="flex-1 min-w-0">
                    <span className="block font-word text-lg font-semibold leading-tight" lang={targetLang}>
                      {entry.voce}
                    </span>
                    <span className="block leading-snug mt-0.5">{entry.significato}</span>
                    {entry.esempio && (
                      <span className="block text-sm text-muted font-word italic leading-snug mt-1" lang={targetLang}>
                        {entry.esempio}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    disabled={saved}
                    onClick={() => {
                      onSaveErrorVocab({
                        id: randomId('special'),
                        term: entry.voce,
                        translation: entry.significato,
                        sourceLang: targetLang as 'it' | 'en',
                        targetLang: nativeLang as 'it' | 'en',
                        synonyms: [],
                        exampleSource: entry.esempio || '',
                        exampleTranslation: '',
                        origin: 'special_section',
                        originDetail: section.nome,
                        createdAt: Date.now(),
                        lastReviewedAt: null,
                        box: 1,
                        nextReviewAt: Date.now(),
                        correctStreak: 0,
                        wrongCount: 0,
                      });
                      setSavedEntries((prev) => new Set(prev).add(entryKey));
                    }}
                    className={`shrink-0 h-10 px-3 rounded-full text-sm font-bold flex items-center gap-1 cursor-pointer ${
                      saved ? 'text-ok-ink' : 'bg-primary/10 text-primary'
                    }`}
                    aria-label={saved ? `${entry.voce} salvata nella tana` : `Salva ${entry.voce} nella tana`}
                  >
                    {saved ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                    {saved ? 'In tana' : 'Tana'}
                  </button>
                </li>
              );
            })}
            {entries.length === 0 && <li className="px-4 py-4 text-muted">Nessuna voce trovata.</li>}
          </ul>
        </>
      )}

      {tab === 'irregular' && (
        <>
          <label className="relative block mt-4">
            <Search className="w-5 h-5 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={verbQuery}
              onChange={(e) => setVerbQuery(e.target.value)}
              placeholder="Cerca un verbo (write, pensare…)"
              className="input-tana pl-11"
            />
          </label>
          <ul className="bg-surface rounded-[20px] border border-edge divide-y divide-edge overflow-hidden shadow-card mt-4">
            {verbs.map((v, i) => (
              <li key={`${v.base}_${i}`} className="flex items-center gap-3 px-4 py-3">
                <span className="flex-1 min-w-0">
                  <span className="block font-word text-lg font-semibold leading-tight" lang={targetLang}>
                    {v.base}, {v.pastSimple}, {v.pastParticiple}
                  </span>
                  <span className="block text-sm text-muted mt-0.5">{v.translation}</span>
                </span>
                {speechOk && (
                  <button
                    type="button"
                    onClick={() => speak(`${v.base}, ${v.pastSimple}, ${v.pastParticiple}`, targetLang, { rate: 0.85 })}
                    className="shrink-0 w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center cursor-pointer"
                    aria-label={`Ascolta ${v.base}`}
                  >
                    <Volume2 className="w-5 h-5" />
                  </button>
                )}
              </li>
            ))}
            {verbs.length === 0 && <li className="px-4 py-4 text-muted">Nessun verbo trovato.</li>}
          </ul>
        </>
      )}
    </div>
  );
};
