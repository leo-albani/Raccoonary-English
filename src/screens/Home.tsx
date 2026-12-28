import React, { useMemo, useState } from 'react';
import { Sheet } from '../ui/Sheet';
import {
  BookOpenText,
  Check,
  ChevronDown,
  ChevronRight,
  FileUp,
  Flame,
  GraduationCap,
  MessagesSquare,
  Mic,
  Nut,
  Plus,
} from 'lucide-react';
import { Mascot } from '../mascot/Mascot';
import { UserProfile, VocabItem, SharedLanguagePairContent, CEFRLevel, GrammarTopicProgress, ExerciseError } from '../types';
import { TARGET_LANGUAGES } from '../data/languages';
import { GRAMMAR_SYLLABUS } from '../data/grammarSyllabus';
import type { NavTab } from '../components/BottomNav';
import { TanaManager } from '../components/TanaManager';
import { TailBoxes } from '../ui/TailRings';
import { useStats } from '../services/stats';
import { freshMilestone, ladders, markMilestoneSeen } from '../services/milestones';
import { GoalRing, WeekStrip } from './Progress';
import { Trophy } from 'lucide-react';
import { playSound } from '../services/sound';

const CEFR_LEVELS: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

const CEFR_LEVEL_DETAILS: { level: CEFRLevel; title: string; desc: string }[] = [
  { level: 'A1', title: 'Principiante', desc: 'Frasi base quotidiane e presentazioni' },
  { level: 'A2', title: 'Elementare', desc: 'Conversazioni semplici e routine' },
  { level: 'B1', title: 'Intermedio', desc: 'Autonomia su viaggi, lavoro e opinioni' },
  { level: 'B2', title: 'Intermedio Superiore', desc: 'Fluidità spontanea e testi complessi' },
  { level: 'C1', title: 'Avanzato', desc: 'Espressione flessibile e sfumature' },
  { level: 'C2', title: 'Padronanza', desc: 'Comprensione e precisione da madrelingua' },
];

const ACTIVITIES: Array<{ tab: NavTab; title: string; note: string; icon: React.ComponentType<{ className?: string }> }> = [
  { tab: 'grammar', title: 'Grammatica', note: 'Regole spiegate ed esercizi sul tuo livello', icon: GraduationCap },
  { tab: 'reading', title: 'Letture', note: 'Testi brevi con domande di comprensione', icon: BookOpenText },
  { tab: 'pronunciation', title: 'Pronuncia', note: 'Ti registri e senti dove sbagli', icon: Mic },
  { tab: 'scenarios', title: 'Scenari', note: 'Dialoghi per situazioni reali', icon: MessagesSquare },
  { tab: 'import', title: 'Aggiungi parole', note: 'Da un file o da una lista incollata', icon: FileUp },
];

interface HomeProps {
  onOpenProgress?: () => void;
  user: UserProfile;
  vocabItems: VocabItem[];
  exerciseErrors?: ExerciseError[];
  userProfiles?: string[];
  sharedContent?: SharedLanguagePairContent | null;
  grammarProgress?: Record<string, GrammarTopicProgress>;
  readingProgress?: Record<string, { textsCompleted: number; lastReadAt?: number }>;
  onSwitchProfile?: (targetLanguage: string) => void;
  onAddNewLanguage?: (targetLanguage: string) => void;
  onStartReview: () => void;
  onNavigate: (tab: NavTab) => void;
  onSelectGrammarTopic?: (topicId: string) => void;
  onAddVocabItem?: (item: VocabItem) => void;
  onSaveExerciseError?: (item: ExerciseError) => void;
  onDeleteItem?: (itemId: string) => void;
  onDeleteExerciseError?: (errorId: string) => void;
  onOpenLevelTest: () => void;
  onUpdateProfile?: (updated: Partial<UserProfile>) => void;
  onUpdateGrammarProgress?: (progress: GrammarTopicProgress) => void;
  onCompleteReading?: (level: CEFRLevel) => void;
  t?: (key: string, params?: Record<string, string | number>) => string;
}

export const Home: React.FC<HomeProps> = ({
  user,
  vocabItems,
  exerciseErrors = [],
  userProfiles = ['en'],
  grammarProgress = {},
  readingProgress = {},
  onSwitchProfile,
  onAddNewLanguage,
  onStartReview,
  onNavigate,
  onSelectGrammarTopic,
  onAddVocabItem,
  onSaveExerciseError,
  onDeleteItem,
  onDeleteExerciseError,
  onOpenLevelTest,
  onOpenProgress,
  onUpdateProfile,
  onUpdateGrammarProgress,
  onCompleteReading,
}) => {
  const stats = useStats();
  const [milestoneTick, setMilestoneTick] = useState(0);
  const milestone = useMemo(
    () => freshMilestone(ladders({ user, vocab: vocabItems, grammar: grammarProgress || {}, stats })),
    [vocabItems.length, user.streakCount, user.totalAcorns, stats.totals.right, stats.totals.goalDays, milestoneTick] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showLevelModal, setShowLevelModal] = useState(false);
  const [showTanaManagerModal, setShowTanaManagerModal] = useState(false);

  const activeLang = TARGET_LANGUAGES.find((l) => l.code === (user.activeProfileId || 'en')) || {
    code: 'en',
    name: 'Inglese',
    flag: '🇬🇧',
  };
  const availableLanguages = TARGET_LANGUAGES.filter((l) => !userProfiles.includes(l.code));

  const now = Date.now();
  const dueItems = vocabItems.filter((i) => i.nextReviewAt <= now);
  const totalCount = vocabItems.length;
  const passedGrammarCount = (Object.values(grammarProgress || {}) as GrammarTopicProgress[]).filter((p) => p?.passed).length;
  
  // Active study level & objectives calculations
  const currentStudyLevel = (user.livelloStudioAttivo || user.currentLevel || 'A1') as CEFRLevel;
  const levelDetail = CEFR_LEVEL_DETAILS.find((d) => d.level === currentStudyLevel) || CEFR_LEVEL_DETAILS[0];
  const currentLevelIndex = Math.max(0, CEFR_LEVELS.indexOf(currentStudyLevel));
  const isMaxLevel = currentStudyLevel === 'C2' || currentLevelIndex === CEFR_LEVELS.length - 1;
  const nextLevel = !isMaxLevel ? CEFR_LEVELS[currentLevelIndex + 1] : null;

  // 1. Objective 1: Consolidate active level (at least 5 passed grammar topics of active level, or all if total < 5)
  const activeLevelTopics = GRAMMAR_SYLLABUS.filter((topic) => topic.level === currentStudyLevel);
  const totalTopicsInActiveLevel = activeLevelTopics.length;
  const targetTopicsCount = totalTopicsInActiveLevel > 0 && totalTopicsInActiveLevel < 5 ? totalTopicsInActiveLevel : 5;
  
  const passedActiveLevelTopics = activeLevelTopics.filter((topic) => grammarProgress[topic.id]?.passed).length;
  const obj1Current = Math.min(passedActiveLevelTopics, targetTopicsCount);
  const obj1Percent = Math.min(100, Math.round((obj1Current / targetTopicsCount) * 100));
  const isObj1Complete = obj1Current >= targetTopicsCount;

  // 2. Objective 2: Read at active level (at least 5 completed readings of active level)
  const completedActiveReadings = readingProgress[currentStudyLevel]?.textsCompleted || 0;
  const obj2Target = 5;
  const obj2Current = Math.min(completedActiveReadings, obj2Target);
  const obj2Percent = Math.min(100, Math.round((obj2Current / obj2Target) * 100));
  const isObj2Complete = obj2Current >= obj2Target;

  // 3. Objective 3: Face next level (at least 3 between grammar topics or readings of next level, any combo)
  let obj3Current = 0;
  const obj3Target = 3;
  let isObj3Complete = false;
  let obj3Percent = 0;

  if (nextLevel) {
    const nextLevelTopics = GRAMMAR_SYLLABUS.filter((topic) => topic.level === nextLevel);
    const passedOrAttemptedNextTopics = nextLevelTopics.filter((topic) => {
      const prog = grammarProgress[topic.id];
      return prog && (prog.passed || prog.attemptsCount > 0 || prog.exercisesCompleted > 0);
    }).length;

    const completedNextReadings = readingProgress[nextLevel]?.textsCompleted || 0;
    const combinedNextActivity = passedOrAttemptedNextTopics + completedNextReadings;

    obj3Current = Math.min(combinedNextActivity, obj3Target);
    obj3Percent = Math.min(100, Math.round((obj3Current / obj3Target) * 100));
    isObj3Complete = obj3Current >= obj3Target;
  } else {
    isObj3Complete = true;
    obj3Percent = 100;
  }

  // All objectives complete condition
  const allObjectivesComplete = isMaxLevel
    ? isObj1Complete && isObj2Complete
    : isObj1Complete && isObj2Complete && isObj3Complete;

  const formattedLastTestDate = (() => {
    if (!user.lastTestDate) return null;
    const diffDays = Math.floor((Date.now() - user.lastTestDate) / (1000 * 60 * 60 * 24));
    if (diffDays <= 0) return 'oggi';
    if (diffDays === 1) return 'ieri';
    return `${diffDays} giorni fa`;
  })();

  const dueErrors = exerciseErrors.filter((e) => e.nextReviewAt <= now);
  const dueTotal = dueItems.length + dueErrors.length;
  const minutes = Math.max(1, Math.round((Math.min(dueTotal, 20) * 20) / 60));
  const boxCounts = [1, 2, 3, 4, 5].map((b) => vocabItems.filter((v) => Math.min(5, Math.max(1, v.box || 1)) === b).length);

  const objectives = isMaxLevel ? [isObj1Complete, isObj2Complete] : [isObj1Complete, isObj2Complete, isObj3Complete];
  const objectivesDone = objectives.filter(Boolean).length;
  const pathPercent = Math.round(
    (isMaxLevel ? obj1Percent + obj2Percent : obj1Percent + obj2Percent + obj3Percent) / objectives.length
  );

  const hour = new Date().getHours();
  const timeGreeting = hour >= 18 || hour < 5 ? 'Buonasera' : hour >= 12 ? 'Buon pomeriggio' : 'Buongiorno';
  const name = user.firstName || user.username || '';

  let headline = 'Sei in pari per oggi';
  let subline = 'Nessuna parola in scadenza. Puoi allenarti lo stesso sulle più deboli.';
  let cta = 'Allenamento libero';
  let ctaAction = onStartReview;
  let pose: 'reading' | 'happy' | 'digging' = 'happy';
  if (totalCount === 0) {
    headline = 'La tana è vuota';
    subline = 'Aggiungi le prime parole: da una lista, da un file o cercandole nel traduttore.';
    cta = 'Aggiungi parole';
    ctaAction = () => onNavigate('import');
    pose = 'digging';
  } else if (dueTotal > 0) {
    headline = dueTotal === 1 ? '1 parola da ripassare' : `${dueTotal} parole da ripassare`;
    subline = dueTotal > 20 ? `Sessioni da 20, circa ${minutes} minuti l'una` : `Circa ${minutes} ${minutes === 1 ? 'minuto' : 'minuti'}`;
    cta = 'Inizia il ripasso';
    pose = 'reading';
  }

  return (
    <div className="page lg:max-w-5xl pb-28 lg:px-8 lg:pt-8 lg:grid lg:grid-cols-2 lg:gap-8 lg:items-start">
      <div>
      {/* Today: the one thing to do, on the raccoon's canvas */}
      <header className="bg-tela text-[#1c2740] rounded-b-[28px] px-5 pb-5 pt-[max(env(safe-area-inset-top),1rem)] md:rounded-[28px] md:mx-5 md:mt-5 md:pt-5 lg:m-0">
        <div className="flex items-center justify-between gap-3">
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowProfileMenu((prev) => !prev)}
              className="flex items-center gap-1.5 h-9 pl-2.5 pr-2 rounded-full bg-white/60 text-sm font-bold cursor-pointer"
              aria-haspopup="menu"
              aria-expanded={showProfileMenu}
            >
              <span aria-hidden="true">{activeLang.flag}</span>
              <span>{activeLang.name}</span>
              <ChevronDown className="w-4 h-4 opacity-60" />
            </button>

            {showProfileMenu && (
              <>
                <div className="fixed inset-0 z-30" aria-hidden="true" onClick={() => setShowProfileMenu(false)} />
                <div role="menu" className="absolute top-full left-0 mt-2 w-[min(16rem,calc(100vw-2.5rem))] bg-surface rounded-2xl border border-edge shadow-float p-1.5 z-40 text-ink animate-fade-in">
                  {userProfiles.map((code) => {
                    const lang = TARGET_LANGUAGES.find((l) => l.code === code) || { code, name: code, flag: '🌐' };
                    const isActive = code === (user.activeProfileId || 'en');
                    return (
                      <button
                        key={code}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isActive}
                        onClick={() => {
                          setShowProfileMenu(false);
                          if (!isActive && onSwitchProfile) onSwitchProfile(code);
                        }}
                        className={`w-full min-h-11 px-3 rounded-xl flex items-center gap-3 text-left font-bold cursor-pointer ${isActive ? 'bg-primary/10 text-primary' : 'hover:bg-ground'}`}
                      >
                        <span className="text-xl shrink-0" aria-hidden="true">
                          {lang.flag}
                        </span>
                        <span className="flex-1 min-w-0 truncate">{lang.name}</span>
                        {isActive && <Check className="w-5 h-5 shrink-0" strokeWidth={3} />}
                      </button>
                    );
                  })}
                  {availableLanguages.length > 0 && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowProfileMenu(false);
                        setShowAddModal(true);
                      }}
                      className="w-full min-h-11 px-3 mt-1 rounded-xl flex items-center gap-3 text-left font-bold text-primary cursor-pointer hover:bg-ground border-t border-edge rounded-t-none"
                    >
                      <Plus className="w-5 h-5 shrink-0" />
                      Aggiungi una lingua
                    </button>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 text-sm font-bold tabular-nums">
            <span className="flex items-center gap-1 h-9 px-2.5 rounded-full bg-white/60" title="Giorni di fila">
              <Flame className="w-4 h-4 text-[#c8463b]" />
              {user.streakCount || 0}
            </span>
            <span className="flex items-center gap-1 h-9 px-2.5 rounded-full bg-white/60" title="Ghiande">
              <Nut className="w-4 h-4 text-[#8a5a00]" />
              {user.totalAcorns || 0}
            </span>
          </div>
        </div>

        <div className="flex items-end gap-1 mt-2">
          <div className="flex-1 min-w-0 pb-3">
            <p className="text-sm opacity-70">
              {timeGreeting}
              {name ? `, ${name}` : ''}
            </p>
            <h1 className="text-[1.75rem] leading-[1.15] font-bold mt-1 text-balance">{headline}</h1>
            <p className="text-sm opacity-75 mt-1.5">{subline}</p>
          </div>
          <Mascot pose={pose} size={136} variant="blend" mood="wave" disableEntrance className="-mr-3 -mb-1" />
        </div>

        <button type="button" onClick={ctaAction} className="btn-zucca w-full text-base mt-1">
          {cta}
        </button>
      </header>

      <div className="px-5 lg:px-0 space-y-8 mt-7">
        {/* Today's goal and the week */}
        <section>
          <button
            type="button"
            onClick={onOpenProgress}
            className="w-full bg-surface rounded-[20px] border border-edge shadow-card p-4 flex items-center gap-4 text-left cursor-pointer active:bg-ink/5"
          >
            <GoalRing value={stats.today.a} goal={stats.goal} size={68} />
            <span className="flex-1 min-w-0">
              <span className="block font-bold leading-tight">
                {stats.today.a >= stats.goal ? 'Obiettivo di oggi raggiunto' : `Obiettivo di oggi: ancora ${stats.goal - stats.today.a} ${stats.goal - stats.today.a === 1 ? 'risposta' : 'risposte'}`}
              </span>
              <WeekStrip className="mt-2.5" />
            </span>
          </button>
          {milestone && (
            <button
              type="button"
              onClick={() => {
                markMilestoneSeen(milestone.ladder.id, milestone.step);
                setMilestoneTick((n) => n + 1);
                onOpenProgress?.();
              }}
              className="w-full mt-2.5 rounded-2xl bg-reward text-on-reward px-4 py-3 flex items-center gap-3 text-left cursor-pointer animate-pop"
            >
              <Trophy className="w-6 h-6 shrink-0" />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold opacity-80 leading-tight">Nuovo traguardo</span>
                <span className="block font-bold leading-tight">
                  {milestone.ladder.title}: {milestone.ladder.unit(milestone.step)}
                </span>
              </span>
            </button>
          )}
        </section>

        {/* The den: how well the saved words are known */}
        {totalCount > 0 && (
          <section aria-labelledby="tana-title">
            <div className="flex items-baseline justify-between mb-3">
              <h2 id="tana-title" className="text-lg font-bold">
                La tua tana
              </h2>
              <button
                type="button"
                onClick={() => setShowTanaManagerModal(true)}
                className="text-sm font-bold text-primary cursor-pointer py-2.5 -my-1.5"
              >
                Vedi le {totalCount} parole
              </button>
            </div>
            <TailBoxes counts={boxCounts} onSelect={() => setShowTanaManagerModal(true)} />
          </section>
        )}

      </div>
      </div>

      <div className="px-5 lg:px-0 space-y-8 mt-8 lg:mt-0">
        {/* Level and guided path */}
        <section aria-labelledby="path-title" className="bento-card">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setShowLevelModal(true)}
              className="shrink-0 w-16 h-16 rounded-2xl bg-primary text-on-primary font-word text-2xl font-bold flex items-center justify-center cursor-pointer"
              aria-label={`Livello ${currentStudyLevel}, cambia livello`}
            >
              {currentStudyLevel}
            </button>
            <div className="min-w-0 flex-1">
              <h2 id="path-title" className="text-lg font-bold leading-tight">
                {levelDetail.title}
                {nextLevel ? `, verso ${nextLevel}` : ''}
              </h2>
              <p className="text-sm text-muted mt-0.5">
                {allObjectivesComplete
                  ? 'Obiettivi completati: puoi fare il test di livello'
                  : `${objectivesDone} di ${objectives.length} obiettivi completati`}
              </p>
            </div>
          </div>

          <div className="progress-track mt-4">
            <div className="progress-fill progress-fill-zucca" style={{ width: `${Math.max(pathPercent, 3)}%` }} />
          </div>

          <div className="flex gap-2.5 mt-4 max-[359px]:flex-col">
            <button type="button" onClick={() => onNavigate('pathway')} className="btn-secondary flex-1 text-sm">
              Vai al percorso
            </button>
            <button
              type="button"
              onClick={() => {
                playSound('levelAchieved');
                onOpenLevelTest();
              }}
              className="btn-secondary text-sm"
            >
              Test di livello
            </button>
          </div>
          {formattedLastTestDate && (
            <p className="text-xs text-muted mt-3">
              Ultimo test: {formattedLastTestDate}
              {user.currentLevel ? `, risultato ${user.currentLevel}` : ''}
            </p>
          )}
        </section>

        {/* Everything else */}
        <section aria-labelledby="train-title">
          <h2 id="train-title" className="text-lg font-bold mb-2">
            Allenati
          </h2>
          <ul className="bg-surface rounded-[20px] border border-edge divide-y divide-edge overflow-hidden shadow-card">
            {ACTIVITIES.map(({ tab, title, note, icon: Icon }) => (
              <li key={tab}>
                <button
                  type="button"
                  onClick={() => onNavigate(tab)}
                  className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left cursor-pointer active:bg-ground transition-colors"
                >
                  <span className="shrink-0 w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold leading-tight">{title}</span>
                    <span className="block text-sm text-muted leading-snug mt-0.5">{note}</span>
                  </span>
                  <ChevronRight className="w-5 h-5 text-muted shrink-0" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Another language to study */}
      {showAddModal && (
        <Sheet title="Aggiungi una lingua" onClose={() => setShowAddModal(false)}>
          <p className="text-muted leading-snug">Ogni lingua ha la sua tana, il suo livello e il suo percorso.</p>
          <ul className="mt-4 mb-2 rounded-[20px] border border-edge bg-surface divide-y divide-edge overflow-hidden">
            {availableLanguages.map((lang) => (
              <li key={lang.code}>
                <button
                  type="button"
                  onClick={() => {
                    if (onAddNewLanguage) onAddNewLanguage(lang.code);
                    setShowAddModal(false);
                  }}
                  className="w-full min-h-14 px-4 py-2.5 flex items-center gap-3.5 text-left cursor-pointer active:bg-ground hover:bg-ground"
                >
                  <span className="text-2xl shrink-0" aria-hidden="true">
                    {lang.flag}
                  </span>
                  <span className="flex-1 min-w-0 font-bold break-words">{lang.name}</span>
                  <ChevronRight className="w-5 h-5 text-muted shrink-0" />
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {/* The level grammar and readings are pitched at */}
      {showLevelModal && (
        <Sheet title="A che livello studi" onClose={() => setShowLevelModal(false)}>
          <p className="text-muted leading-snug">
            Grammatica, letture e percorso seguono questo livello. Lo cambi quando vuoi.
            {user.currentLevel ? ` L'ultimo test ti ha dato ${user.currentLevel}.` : ''}
          </p>
          <ul className="mt-4 rounded-[20px] border border-edge bg-surface divide-y divide-edge overflow-hidden" role="radiogroup" aria-label="Livello di studio">
            {CEFR_LEVEL_DETAILS.map((item) => {
              const isSelected = (user.livelloStudioAttivo || user.currentLevel) === item.level;
              const isMeasured = user.currentLevel === item.level;
              return (
                <li key={item.level}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => {
                      playSound('correct');
                      if (onUpdateProfile) onUpdateProfile({ livelloStudioAttivo: item.level });
                      setShowLevelModal(false);
                    }}
                    className={`w-full px-4 py-3 flex items-center gap-3.5 text-left cursor-pointer hover:bg-ground ${isSelected ? 'bg-primary/8' : ''}`}
                  >
                    <span
                      className={`shrink-0 w-11 h-11 rounded-xl flex items-center justify-center font-word text-lg font-bold ${
                        isSelected ? 'bg-primary text-on-primary' : 'bg-ink/8 text-ink'
                      }`}
                    >
                      {item.level}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-bold leading-tight">
                        {item.title}
                        {isMeasured && <span className="font-medium text-muted">, dal test</span>}
                      </span>
                      <span className="block text-sm text-muted leading-snug mt-0.5">{item.desc}</span>
                    </span>
                    {isSelected && <Check className="w-5 h-5 text-primary shrink-0" strokeWidth={3} />}
                  </button>
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            onClick={() => {
              setShowLevelModal(false);
              onOpenLevelTest();
            }}
            className="btn-secondary w-full text-base mt-4 mb-2"
          >
            Fai il test di livello
          </button>
        </Sheet>
      )}

      {/* Tana Manager Modal */}
      {showTanaManagerModal && (
        <Sheet title="Le tue parole" full onClose={() => setShowTanaManagerModal(false)}>
          <TanaManager
              vocabItems={vocabItems}
              exerciseErrors={exerciseErrors}
              onDeleteItem={(id) => {
                if (onDeleteItem) onDeleteItem(id);
              }}
              onDeleteExerciseError={(id) => {
                if (onDeleteExerciseError) onDeleteExerciseError(id);
              }}
            />
        </Sheet>
      )}
    </div>
  );
};
