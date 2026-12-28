import React, { useState, useEffect, useRef } from 'react';
import { BookOpenText, Check, Flag, Flame, GraduationCap, Nut, RotateCcw, Trophy } from 'lucide-react';
import { Mascot } from '../mascot/Mascot';
import { UserProfile, CEFRLevel, GrammarTopicProgress, VocabItem, LessonPath, LessonItem, GrammarTopic, ExerciseError } from '../types';
import { GRAMMAR_SYLLABUS } from '../data/grammarSyllabus';
import type { NavTab } from '../components/BottomNav';
import { LessonRunner } from '../components/pathway/LessonRunner';
import { prepareOnPath } from '../services/ahead';
import { CheckpointModal } from '../components/pathway/CheckpointModal';
import { MiniTestModal } from '../components/pathway/MiniTestModal';
import { createDefaultLessonPath } from '../services/lessonPathGenerator';
import { fetchLessonPath, saveLessonPath, resetLessonPath } from '../services/firebase';
import { playSound } from '../services/sound';

const CEFR_LEVELS: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

const CEFR_LEVEL_DETAILS: Record<CEFRLevel, { title: string; desc: string }> = {
  A1: { title: 'Principiante', desc: 'Frasi base quotidiane e presentazioni' },
  A2: { title: 'Elementare', desc: 'Conversazioni semplici e routine' },
  B1: { title: 'Intermedio', desc: 'Autonomia su viaggi, lavoro e opinioni' },
  B2: { title: 'Intermedio Superiore', desc: 'Fluidità spontanea e testi complessi' },
  C1: { title: 'Avanzato', desc: 'Espressione flessibile e sfumature' },
  C2: { title: 'Padronanza', desc: 'Comprensione e precisione da madrelingua' },
};

interface PathwayScreenProps {
  user: UserProfile;
  vocabItems?: VocabItem[];
  grammarProgress?: Record<string, GrammarTopicProgress>;
  readingProgress?: Record<string, { textsCompleted: number; lastReadAt?: number }>;
  onClose: () => void;
  onNavigate: (tab: NavTab) => void;
  onOpenLevelTest: () => void;
  onSaveVocabItem?: (item: VocabItem) => void;
  onDeleteVocabItem?: (id: string) => void;
  onSaveExerciseError?: (item: ExerciseError) => void;
  onUpdateGrammarProgress?: (progress: GrammarTopicProgress) => void;
  onCompleteReading?: (level: CEFRLevel) => void;
  onEarnAcorns?: (acorns: number) => void;
}

export const PathwayScreen: React.FC<PathwayScreenProps> = ({
  user,
  vocabItems = [],
  grammarProgress = {},
  readingProgress = {},
  onClose,
  onNavigate,
  onOpenLevelTest,
  onSaveVocabItem = () => {},
  onDeleteVocabItem,
  onSaveExerciseError,
  onUpdateGrammarProgress,
  onCompleteReading,
  onEarnAcorns,
}) => {
  const currentStudyLevel = (user.livelloStudioAttivo || user.currentLevel || 'A1') as CEFRLevel;
  const currentLevelIndex = Math.max(0, CEFR_LEVELS.indexOf(currentStudyLevel));
  const isMaxLevel = currentStudyLevel === 'C2' || currentLevelIndex === CEFR_LEVELS.length - 1;
  const nextLevel = !isMaxLevel ? CEFR_LEVELS[currentLevelIndex + 1] : null;
  const targetLanguage = user.activeProfileId || 'en';

  // Guided Path State
  const [lessonPath, setLessonPath] = useState<LessonPath | null>(null);
  const [loadingPath, setLoadingPath] = useState<boolean>(true);

  // Modals
  const [activeLesson, setActiveLesson] = useState<LessonItem | null>(null);
  const [showCheckpointModal, setShowCheckpointModal] = useState<boolean>(false);
  const [showMiniTestModal, setShowMiniTestModal] = useState<boolean>(false);
  const [selected, setSelected] = useState<string | null>(null);
  const currentRef = useRef<HTMLButtonElement>(null);

  // Open on the lesson you are at, not at the top of the path
  useEffect(() => {
    if (!loadingPath) currentRef.current?.scrollIntoView({ block: 'center' });
  }, [loadingPath]);

  // The next stop is written ahead: when the path opens, and again each time a lesson is completed.
  useEffect(() => {
    if (lessonPath) prepareOnPath(lessonPath, user, vocabItems);
  }, [lessonPath]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load or Initialize Path
  useEffect(() => {
    let isMounted = true;

    async function loadOrCreatePath() {
      setLoadingPath(true);
      try {
        const existing = await fetchLessonPath(user.userId, targetLanguage);
        if (existing && existing.livelloTarget === currentStudyLevel && existing.lezioni && existing.lezioni.length === 8) {
          if (isMounted) {
            setLessonPath(existing);
          }
        } else {
          // Generate fresh path for this level
          const newPath = createDefaultLessonPath(
            currentStudyLevel,
            GRAMMAR_SYLLABUS,
            grammarProgress,
            vocabItems
          );
          await saveLessonPath(user.userId, targetLanguage, newPath);
          if (isMounted) {
            setLessonPath(newPath);
          }
        }
      } catch (err) {
        console.error('Error loading lesson path:', err);
        const fallback = createDefaultLessonPath(
          currentStudyLevel,
          GRAMMAR_SYLLABUS,
          grammarProgress,
          vocabItems
        );
        if (isMounted) {
          setLessonPath(fallback);
        }
      } finally {
        if (isMounted) setLoadingPath(false);
      }
    }

    loadOrCreatePath();
    return () => {
      isMounted = false;
    };
  }, [user.userId, targetLanguage, currentStudyLevel]);

  // "Rinforza" action: Generate fresh 8-lesson sequence at same level
  const handleReinforcePath = async () => {
    playSound('acorn');
    setLoadingPath(true);
    try {
      const freshPath = createDefaultLessonPath(
        currentStudyLevel,
        GRAMMAR_SYLLABUS,
        grammarProgress,
        vocabItems
      );
      await saveLessonPath(user.userId, targetLanguage, freshPath);
      setLessonPath(freshPath);
      setShowCheckpointModal(false);
      setShowMiniTestModal(false);
    } catch (e) {
      console.error('Error reinforcing path:', e);
    } finally {
      setLoadingPath(false);
    }
  };

  // Lesson Completion Handler
  const handleLessonComplete = async (lessonId: string) => {
    if (!lessonPath) return;

    const updatedLezioni = lessonPath.lezioni.map((l) =>
      l.id === lessonId ? { ...l, stato: 'completata' as const } : l
    );

    const updatedPath: LessonPath = {
      ...lessonPath,
      lezioni: updatedLezioni,
    };

    setLessonPath(updatedPath);
    setActiveLesson(null);
    await saveLessonPath(user.userId, targetLanguage, updatedPath);
  };

  // Checkpoint Completion Handler
  const handleCheckpointComplete = async (passed: boolean, score: number) => {
    if (!lessonPath) return;
    const updated: LessonPath = {
      ...lessonPath,
      checkpointSuperato: passed,
    };
    setLessonPath(updated);
    await saveLessonPath(user.userId, targetLanguage, updated);
  };

  // Mini-Test Completion Handler
  const handleMiniTestComplete = async (passed: boolean, score: number) => {
    if (!lessonPath) return;
    const updated: LessonPath = {
      ...lessonPath,
      miniTestSuperato: passed,
    };
    setLessonPath(updated);
    await saveLessonPath(user.userId, targetLanguage, updated);
  };

  // Calculations
  const lezioni = lessonPath?.lezioni || [];
  const completedCount = lezioni.filter((l) => l.stato === 'completata').length;
  const progressPercent = Math.min(100, Math.round((completedCount / 8) * 100));
  const allLessonsCompleted = completedCount >= 8;

  // Topics summary for checkpoint generator
  const topicsSummary = lezioni.map((l) => `${l.tipo}: ${l.title || l.argomentoRiferimento}`);

  // What sits on the path: the eight lessons, then the checkpoint, then the test for the next level.
  type Stop =
    | { kind: 'lesson'; lesson: LessonItem; state: 'done' | 'current' | 'locked' }
    | { kind: 'checkpoint'; state: 'done' | 'current' | 'locked' }
    | { kind: 'test'; state: 'current' | 'locked' };

  const stops: Stop[] = [
    ...lezioni.map((lesson, i): Stop => {
      const unlocked = i === 0 || lezioni[i - 1].stato === 'completata';
      return { kind: 'lesson', lesson, state: lesson.stato === 'completata' ? 'done' : unlocked ? 'current' : 'locked' };
    }),
    { kind: 'checkpoint', state: lessonPath?.checkpointSuperato === true ? 'done' : allLessonsCompleted ? 'current' : 'locked' },
    ...(nextLevel ? [{ kind: 'test', state: lessonPath?.checkpointSuperato === true ? 'current' : 'locked' } as Stop] : []),
  ];
  const currentIndex = stops.findIndex((s) => s.state === 'current');

  // The path snakes left and right like a trail.
  const OFFSETS = [0, -48, -76, -48, 0, 48, 76, 48];
  const stopKey = (s: Stop) => (s.kind === 'lesson' ? s.lesson.id : s.kind);

  const describe = (s: Stop): { title: string; note: string; action: string; Icon: typeof Nut } => {
    if (s.kind === 'lesson') {
      const Icon = s.lesson.tipo === 'vocabolario' ? Nut : s.lesson.tipo === 'lettura' ? BookOpenText : GraduationCap;
      const type = s.lesson.tipo === 'vocabolario' ? 'Vocaboli' : s.lesson.tipo === 'lettura' ? 'Lettura' : 'Grammatica';
      return {
        title: s.lesson.title || s.lesson.argomentoRiferimento,
        note: `Lezione ${s.lesson.ordine} di ${lezioni.length}, ${type.toLowerCase()}`,
        action: s.state === 'done' ? 'Rifai la lezione' : 'Inizia la lezione',
        Icon,
      };
    }
    if (s.kind === 'checkpoint') {
      return {
        title: 'Checkpoint',
        note: '10 domande su tutto quello che hai fatto nel percorso',
        action: s.state === 'done' ? 'Rifai il checkpoint' : 'Affronta il checkpoint',
        Icon: Trophy,
      };
    }
    return { title: `Test per il livello ${nextLevel}`, note: 'Se lo superi, il percorso riparte dal livello successivo', action: 'Fai il test', Icon: Flag };
  };

  const open = (s: Stop) => {
    setSelected(null);
    if (s.kind === 'lesson') setActiveLesson(s.lesson);
    else if (s.kind === 'checkpoint') setShowCheckpointModal(true);
    else onOpenLevelTest();
  };

  return (
    <div className="max-w-xl mx-auto pb-32 select-none" onClick={() => setSelected(null)}>
      {/* Numbers that matter, always in view */}
      <div className="sticky top-0 z-20 bg-ground/95 backdrop-blur px-5 pt-[max(env(safe-area-inset-top),0.75rem)] pb-3">
        <div className="flex items-center justify-between gap-2 text-sm font-bold tabular-nums">
          <span className="flex items-center gap-1.5 h-9 px-3 rounded-full bg-surface border border-edge">
            <span className="font-word">{currentStudyLevel}</span>
            <span className="text-muted font-medium">{CEFR_LEVEL_DETAILS[currentStudyLevel].title}</span>
          </span>
          <span className="flex items-center gap-2">
            <span className="flex items-center gap-1 h-9 px-2.5 rounded-full bg-surface border border-edge" title="Giorni di fila">
              <Flame className="w-4 h-4 text-bad" />
              {user.streakCount || 0}
            </span>
            <span className="flex items-center gap-1 h-9 px-2.5 rounded-full bg-surface border border-edge" title="Ghiande">
              <Nut className="w-4 h-4 text-reward-ink" />
              {user.totalAcorns || 0}
            </span>
          </span>
        </div>

        {/* Unit banner */}
        <div className="mt-3 rounded-2xl bg-primary text-on-primary pl-4 pr-2 py-3 flex items-center gap-3 shadow-[0_4px_0_var(--primary-deep)]">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold opacity-80">
              {isMaxLevel ? 'Livello C2' : `Da ${currentStudyLevel} verso ${nextLevel}`}
            </p>
            <h1 className="text-xl font-bold leading-tight">
              {completedCount} di {lezioni.length || 8} lezioni fatte
            </h1>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleReinforcePath();
            }}
            className="shrink-0 h-11 px-3.5 rounded-xl border-2 border-white/30 flex items-center gap-1.5 text-sm font-bold cursor-pointer active:scale-95 transition-transform"
            title="Genera un nuovo percorso di 8 lezioni a questo livello"
          >
            <RotateCcw className="w-4 h-4" />
            Nuovo
          </button>
        </div>
      </div>

      {loadingPath ? (
        <div className="flex flex-col items-center gap-3 pt-20 text-center">
          <Mascot pose="digging" size={110} />
          <p className="font-bold">Traccio il percorso…</p>
        </div>
      ) : (
        <ol className="relative pt-8">
          {stops.map((stop, i) => {
            const info = describe(stop);
            const offset = OFFSETS[i % OFFSETS.length];
            const isCurrent = i === currentIndex;
            const isSelected = selected === stopKey(stop);
            const big = stop.kind !== 'lesson';
            const look =
              stop.state === 'done'
                ? 'bg-reward text-on-reward shadow-[0_7px_0_#b8770e]'
                : stop.state === 'current'
                ? 'bg-primary text-on-primary shadow-[0_7px_0_var(--primary-deep)]'
                : 'bg-edge text-muted shadow-[0_7px_0_color-mix(in_oklab,var(--ink)_18%,var(--edge))]';
            return (
              <li key={stopKey(stop)} className={`relative flex justify-center ${big ? 'h-[128px]' : 'h-[108px]'}`}>
                {/* The raccoon keeps you company next to the lesson you are on */}
                {isCurrent && (
                  <div
                    className="absolute top-0 pointer-events-none"
                    style={{ left: offset > 0 ? '6%' : undefined, right: offset <= 0 ? '6%' : undefined }}
                  >
                    <Mascot pose={stop.kind === 'lesson' ? 'greeting' : 'happy'} size={104} disableEntrance />
                  </div>
                )}

                <div className="relative" style={{ transform: `translateX(${offset}px)` }}>
                  {isCurrent && !isSelected && (
                    <span className="absolute -top-9 left-1/2 -translate-x-1/2 z-10 whitespace-nowrap rounded-xl bg-surface border-2 border-edge px-3 py-1.5 text-sm font-bold text-primary animate-bob shadow-card">
                      Inizia
                      <span className="absolute left-1/2 -translate-x-1/2 -bottom-[7px] w-3 h-3 rotate-45 bg-surface border-r-2 border-b-2 border-edge" />
                    </span>
                  )}
                  <button
                    ref={isCurrent ? currentRef : undefined}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      playSound('acorn');
                      setSelected(isSelected ? null : stopKey(stop));
                    }}
                    aria-label={`${info.title}. ${stop.state === 'done' ? 'Completata' : stop.state === 'current' ? 'Da fare' : 'Bloccata'}`}
                    className={`relative flex items-center justify-center rounded-full cursor-pointer transition-transform active:translate-y-[5px] active:shadow-none ${
                      big ? 'w-[84px] h-[76px]' : 'w-[72px] h-[64px]'
                    } ${look} ${isCurrent ? 'ring-[6px] ring-primary/25' : ''}`}
                  >
                    {stop.state === 'done' ? (
                      <Check className="w-8 h-8" strokeWidth={3.5} />
                    ) : (
                      <info.Icon className={big ? 'w-9 h-9' : 'w-8 h-8'} strokeWidth={2.4} />
                    )}
                  </button>
                </div>

                {/* What the stop is, shown when tapped */}
                {isSelected && (
                  <div
                    className={`absolute z-30 left-4 right-4 ${big ? 'top-[92px]' : 'top-[80px]'} rounded-2xl p-4 animate-pop ${
                      stop.state === 'locked' ? 'bg-edge text-ink' : stop.state === 'done' ? 'bg-reward text-on-reward' : 'bg-primary text-on-primary'
                    } shadow-float`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <h2 className="text-lg font-bold leading-tight">{info.title}</h2>
                    <p className="text-sm opacity-85 mt-0.5">
                      {stop.state === 'locked'
                        ? stop.kind === 'lesson'
                          ? 'Finisci la lezione prima di questa per sbloccarla.'
                          : stop.kind === 'checkpoint'
                          ? `Si sblocca dopo le ${lezioni.length} lezioni. Te ne mancano ${lezioni.length - completedCount}.`
                          : 'Si sblocca dopo aver superato il checkpoint.'
                        : info.note}
                    </p>
                    {stop.state !== 'locked' && (
                      <button
                        type="button"
                        onClick={() => open(stop)}
                        className="mt-3 w-full h-12 rounded-xl bg-white text-[#1c2740] font-bold text-base cursor-pointer shadow-[0_3px_0_rgba(0,0,0,0.18)] active:translate-y-[3px] active:shadow-none transition-transform"
                      >
                        {info.action}
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {/* Guided Lesson Interactive Modal */}
      {activeLesson && (
        <LessonRunner
          lesson={activeLesson}
          user={user}
          vocabItems={vocabItems}
          allGrammarTopics={GRAMMAR_SYLLABUS}
          grammarProgress={grammarProgress}
          onComplete={handleLessonComplete}
          onClose={() => setActiveLesson(null)}
          onSaveVocabItem={onSaveVocabItem}
          onDeleteVocabItem={onDeleteVocabItem}
          onSaveExerciseError={onSaveExerciseError}
          onUpdateGrammarProgress={onUpdateGrammarProgress}
          onCompleteReading={onCompleteReading}
          onEarnAcorns={onEarnAcorns}
        />
      )}

      {/* Checkpoint Modal */}
      {showCheckpointModal && (
        <CheckpointModal
          level={currentStudyLevel}
          topicsSummary={topicsSummary}
          user={user}
          onComplete={handleCheckpointComplete}
          onClose={() => setShowCheckpointModal(false)}
          onStartMiniTest={() => {
            setShowCheckpointModal(false);
            setShowMiniTestModal(true);
          }}
          onReinforce={handleReinforcePath}
          onSaveExerciseError={onSaveExerciseError}
        />
      )}

      {/* Mini-Test Modal */}
      {showMiniTestModal && (
        <MiniTestModal
          currentLevel={currentStudyLevel}
          nextLevel={nextLevel || 'C2'}
          user={user}
          onComplete={handleMiniTestComplete}
          onClose={() => setShowMiniTestModal(false)}
          onOpenRealLevelTest={() => {
            setShowMiniTestModal(false);
            onOpenLevelTest();
          }}
          onReinforce={handleReinforcePath}
          onSaveExerciseError={onSaveExerciseError}
        />
      )}
    </div>
  );
};

export default PathwayScreen;
