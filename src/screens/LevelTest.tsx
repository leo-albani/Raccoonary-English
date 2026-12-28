import React, { useState, useEffect } from 'react';
import { Mascot } from '../mascot/Mascot';
import { CEFRLevel, LevelTestQuestion, LevelTestResult, UserProfile, VocabItem, ExerciseError } from '../types';
import { generateLevelTest } from '../services/gemini';
import { fetchLevelTests, saveLevelTestResult, resetLessonPath } from '../services/firebase';
import { NATIVE_LANGUAGES, TARGET_LANGUAGES } from '../data/languages';
import { playSound } from '../services/sound';
import { Check, X } from 'lucide-react';
import { TailProgress } from '../ui/TailRings';
import { Confetti } from '../ui/Confetti';
import { WaitScreen } from '../ui/Waiting';

interface LevelTestProps {
  userProfile: UserProfile;
  onUpdateProfile: (updated: Partial<UserProfile>) => void;
  onSaveErrorVocab?: (item: VocabItem) => void;
  onSaveExerciseError?: (item: ExerciseError) => void;
  onBack: () => void;
  t?: (key: string, params?: Record<string, string | number>) => string;
}

const CEFR_LEVELS: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export const LevelTest: React.FC<LevelTestProps> = ({
  userProfile,
  onUpdateProfile,
  onSaveErrorVocab,
  onSaveExerciseError,
  onBack,
}) => {
  const [questionsByLevel, setQuestionsByLevel] = useState<Record<CEFRLevel, LevelTestQuestion[]>>({
    A1: [],
    A2: [],
    B1: [],
    B2: [],
    C1: [],
    C2: [],
  });
  const [currentLevelIndex, setCurrentLevelIndex] = useState(0);
  const [currentQuestionInLevel, setCurrentQuestionInLevel] = useState(0);
  const [userAnswers, setUserAnswers] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const targetLang = userProfile.activeProfileId || 'en';
  const nativeLang = userProfile.nativeLanguage || 'it';
  const targetInfo = TARGET_LANGUAGES.find((l) => l.code === targetLang);
  const nativeInfo = NATIVE_LANGUAGES.find((l) => l.code === nativeLang);
  const targetName = targetInfo ? targetInfo.name : targetLang.toUpperCase();
  const nativeName = nativeInfo ? nativeInfo.name : nativeLang.toUpperCase();

  // Results state
  const [testResult, setTestResult] = useState<LevelTestResult | null>(null);
  const [testHistory, setTestHistory] = useState<LevelTestResult[]>(() => {
    try {
      const saved = localStorage.getItem(`raccoonary_level_test_history_${targetLang}`);
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });

  const loadNewTest = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    setTestResult(null);
    setUserAnswers({});
    setCurrentLevelIndex(0);
    setCurrentQuestionInLevel(0);

    try {
      const generated = await generateLevelTest(targetLang, nativeLang, targetName, nativeName);
      if (!generated || generated.length === 0) {
        throw new Error('Nessuna domanda ricevuta');
      }

      const grouped: Record<CEFRLevel, LevelTestQuestion[]> = {
        A1: [],
        A2: [],
        B1: [],
        B2: [],
        C1: [],
        C2: [],
      };

      generated.forEach((q) => {
        const lvl = (q.level || 'A1') as CEFRLevel;
        if (grouped[lvl]) {
          grouped[lvl].push(q);
        }
      });

      setQuestionsByLevel(grouped);
    } catch (err: any) {
      console.error('Error starting level test:', err);
      setErrorMsg('Impossibile caricare le domande del test al momento. Riprova più tardi.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadNewTest();
    if (userProfile.userId) {
      fetchLevelTests(userProfile.userId, userProfile.activeProfileId).then((history) => {
        if (history && history.length > 0) {
          setTestHistory(history);
        }
      });
    }
  }, [userProfile.userId, userProfile.activeProfileId]);

  const finishTest = (lastLevelIndex: number, lastLevelPassed: boolean, latestAnswers: Record<string, string>) => {
    const breakdown: Record<CEFRLevel, { correct: number; total: number; percent: number; passed: boolean }> = {
      A1: { correct: 0, total: 0, percent: 0, passed: false },
      A2: { correct: 0, total: 0, percent: 0, passed: false },
      B1: { correct: 0, total: 0, percent: 0, passed: false },
      B2: { correct: 0, total: 0, percent: 0, passed: false },
      C1: { correct: 0, total: 0, percent: 0, passed: false },
      C2: { correct: 0, total: 0, percent: 0, passed: false },
    };

    let totalCorrect = 0;
    let totalAdministered = 0;

    for (let i = 0; i <= lastLevelIndex; i++) {
      const lvl = CEFR_LEVELS[i];
      const lvlQuestions = questionsByLevel[lvl] || [];
      let lvlCorrect = 0;

      lvlQuestions.forEach((q, idx) => {
        const userAns = (latestAnswers[q.id] || '').trim().toLowerCase();
        const correctAns = (q.rispostaCorretta || '').trim().toLowerCase();
        const isCorrect = userAns === correctAns;

        totalAdministered += 1;
        if (isCorrect) {
          lvlCorrect += 1;
          totalCorrect += 1;
        } else {
          if (onSaveExerciseError) {
            const errorItem: ExerciseError = {
              id: `level_test_${Date.now()}_${lvl}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
              domanda: q.domanda,
              rispostaCorretta: q.rispostaCorretta,
              tipo: 'test_livello',
              argomentoRiferimento: `Test di Livello (${q.level})`,
              createdAt: Date.now(),
              box: 1,
              nextReviewAt: Date.now(),
              wrongCount: 1,
              lastReviewedAt: null,
              correctStreak: 0,
              spiegazione: q.testo_contesto ? `Contesto: ${q.testo_contesto}` : undefined,
              opzioni: q.opzioni,
            };
            onSaveExerciseError(errorItem);
          } else if (onSaveErrorVocab) {
            const errorVocab: VocabItem = {
              id: `level_test_${Date.now()}_${lvl}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
              term: q.domanda,
              translation: q.rispostaCorretta,
              sourceLang: targetLang,
              targetLang: nativeLang,
              synonyms: [],
              exampleSource: q.testo_contesto || q.domanda,
              exampleTranslation: `Risposta corretta del test: ${q.rispostaCorretta}`,
              origin: 'level_test_error',
              originDetail: `Livello ${q.level}`,
              createdAt: Date.now(),
              lastReviewedAt: null,
              box: 1,
              nextReviewAt: Date.now(),
              correctStreak: 0,
              wrongCount: 1,
            };
            onSaveErrorVocab(errorVocab);
          }
        }
      });

      const isPassed = i < lastLevelIndex ? true : lastLevelPassed;
      breakdown[lvl] = {
        correct: lvlCorrect,
        total: lvlQuestions.length,
        percent: lvlQuestions.length > 0 ? Math.round((lvlCorrect / lvlQuestions.length) * 100) : 0,
        passed: isPassed,
      };
    }

    let estimatedLevel: CEFRLevel | 'Sotto A1' = 'Sotto A1';
    for (const lvl of CEFR_LEVELS) {
      if (breakdown[lvl]?.passed) {
        estimatedLevel = lvl;
      } else {
        break;
      }
    }

    const newResult: LevelTestResult = {
      id: `test_${Date.now()}`,
      takenAt: Date.now(),
      resultLevel: estimatedLevel,
      totalCorrect,
      totalQuestions: totalAdministered,
      levelBreakdown: breakdown,
    };

    setTestResult(newResult);
    playSound('levelAchieved');

    const updatedHistory = [newResult, ...testHistory];
    setTestHistory(updatedHistory);
    if (userProfile.userId) {
      saveLevelTestResult(userProfile.userId, newResult, userProfile.activeProfileId);
      resetLessonPath(userProfile.userId, userProfile.activeProfileId || targetLang).catch(console.warn);
    } else {
      try {
        localStorage.setItem(`raccoonary_level_test_history_${targetLang}`, JSON.stringify(updatedHistory));
        resetLessonPath('local_user_test', targetLang).catch(console.warn);
      } catch (e) {
        console.error(e);
      }
    }

    onUpdateProfile({
      currentLevel: estimatedLevel,
      lastTestDate: Date.now(),
    });
  };

  const handleNextQuestion = () => {
    const currentLevel = CEFR_LEVELS[currentLevelIndex];
    const currentLevelQuestions = questionsByLevel[currentLevel] || [];

    if (currentQuestionInLevel < currentLevelQuestions.length - 1) {
      setCurrentQuestionInLevel((prev) => prev + 1);
    } else {
      let blockCorrect = 0;
      currentLevelQuestions.forEach((q) => {
        const userAns = (userAnswers[q.id] || '').trim().toLowerCase();
        const correctAns = (q.rispostaCorretta || '').trim().toLowerCase();
        if (userAns === correctAns) {
          blockCorrect += 1;
        }
      });

      const totalInBlock = currentLevelQuestions.length;
      const blockPercent = totalInBlock > 0 ? (blockCorrect / totalInBlock) * 100 : 0;

      // 1. Solid pass (>= 70%) to proceed to the next difficulty level
      const canProceedToNext = blockPercent >= 70;

      // 2. Pass/credit current level (>= 50%) as achieved outcome
      const isCurrentLevelPassed = blockPercent >= 50;

      if (canProceedToNext && currentLevelIndex < CEFR_LEVELS.length - 1) {
        playSound('correct');
        setCurrentLevelIndex((prev) => prev + 1);
        setCurrentQuestionInLevel(0);
      } else {
        finishTest(currentLevelIndex, isCurrentLevelPassed, userAnswers);
      }
    }
  };

  const currentLevel = CEFR_LEVELS[currentLevelIndex];
  const currentLevelQuestions = questionsByLevel[currentLevel] || [];
  const currentQ = currentLevelQuestions[currentQuestionInLevel];
  const currentAnswer = currentQ ? (userAnswers[currentQ.id] || '') : '';

  const closeButton = (
    <button type="button" onClick={onBack} className="shrink-0 w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-muted hover:text-ink cursor-pointer" aria-label="Chiudi il test">
      <X className="w-6 h-6" />
    </button>
  );
  const frame = (children: React.ReactNode) => (
    <div className="fixed inset-0 z-[60] bg-ground text-ink overflow-y-auto">
      <div className="max-w-xl mx-auto min-h-dvh flex flex-col px-5 pt-[max(env(safe-area-inset-top),0.75rem)] pb-[max(env(safe-area-inset-bottom),1.25rem)]">{children}</div>
    </div>
  );

  if (isLoading) {
    return <WaitScreen title="Preparo il test di livello…" detail="Da A1 a C2, a difficoltà crescente" onCancel={onBack} />;
  }

  if (errorMsg) {
    return frame(
      <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center">
        <Mascot pose="thinking" size={130} />
        <p className="font-bold text-lg">Non sono riuscito a preparare il test.</p>
        <p className="text-muted">Controlla la connessione e riprova.</p>
        <button type="button" onClick={loadNewTest} className="btn-zucca">
          Riprova
        </button>
        <button type="button" onClick={onBack} className="text-sm font-bold text-muted h-11 px-4 cursor-pointer">
          Chiudi
        </button>
      </div>
    );
  }

  if (testResult) {
    const below = testResult.resultLevel === 'Sotto A1';
    const studyLevel: CEFRLevel = below ? 'A1' : (testResult.resultLevel as CEFRLevel);
    const reached = CEFR_LEVELS.filter((lvl) => testResult.levelBreakdown[lvl]?.total > 0);
    return (
      <div className="fixed inset-0 z-[60] bg-ground text-ink overflow-y-auto">
        {!below && <Confetti />}
        <div className="max-w-xl mx-auto pb-[max(env(safe-area-inset-bottom),1.25rem)]">
          <header className="bg-tela text-[#1c2740] rounded-b-[28px] px-5 pb-6 pt-[max(env(safe-area-inset-top),1.25rem)] text-center">
            <Mascot pose={below ? 'greeting' : 'happy'} size={140} variant="blend" mood={below ? 'idle' : 'cheer'} className="mx-auto" />
            <p className="text-sm font-bold opacity-70 mt-1">Il tuo livello</p>
            <h1 className="text-[3.25rem] leading-none font-bold">{below ? 'Si parte da A1' : testResult.resultLevel}</h1>
            <p className="opacity-75 mt-2">
              {testResult.totalCorrect} risposte giuste su {testResult.totalQuestions}.{below ? ' Nessun problema: si comincia dalle basi.' : ''}
            </p>
          </header>
          <div className="px-5 mt-6 space-y-6">
            <section>
              <h2 className="text-lg font-bold mb-2">Com'è andata, livello per livello</h2>
              <ul className="bg-surface rounded-[20px] border border-edge shadow-card divide-y divide-edge overflow-hidden">
                {reached.map((lvl) => {
                  const b = testResult.levelBreakdown[lvl];
                  return (
                    <li key={lvl} className="flex items-center gap-3 px-4 py-3">
                      <span className={`shrink-0 w-11 h-11 rounded-full flex items-center justify-center font-bold ${b.passed ? 'bg-ok-soft text-ok-ink' : 'bg-ink/6 text-muted'}`}>{lvl}</span>
                      <div className="flex-1 min-w-0">
                        <div className="h-2.5 rounded-full bg-ink/10 overflow-hidden">
                          <div className={`h-full rounded-full ${b.passed ? 'bg-ok' : 'bg-reward'}`} style={{ width: `${b.percent}%` }} />
                        </div>
                        <p className="text-sm text-muted mt-1">
                          {b.correct} su {b.total}, {b.passed ? 'superato' : 'non ancora'}
                        </p>
                      </div>
                      {b.passed && <Check className="w-5 h-5 shrink-0 text-ok-ink" />}
                    </li>
                  );
                })}
              </ul>
              <p className="text-sm text-muted mt-2">Gli errori sono nel Ripasso.</p>
            </section>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  onUpdateProfile({ livelloStudioAttivo: studyLevel, currentLevel: testResult.resultLevel, lastTestDate: testResult.takenAt });
                  onBack();
                }}
                className="btn-zucca w-full text-base"
              >
                Studia al livello {studyLevel}
              </button>
              <button type="button" onClick={loadNewTest} className="btn-secondary w-full text-base">
                Rifai il test
              </button>
            </div>
            {testHistory.length > 1 && (
              <section>
                <h2 className="text-lg font-bold mb-2">I test di prima</h2>
                <ul className="bg-surface rounded-[20px] border border-edge shadow-card divide-y divide-edge overflow-hidden">
                  {testHistory.slice(1).map((item, idx) => (
                    <li key={item.id || idx} className="flex items-center justify-between gap-3 px-4 py-3">
                      <span className="font-bold">{item.resultLevel}</span>
                      <span className="text-sm text-muted">
                        {item.totalCorrect} su {item.totalQuestions}, {new Date(item.takenAt).toLocaleDateString('it-IT')}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!currentQ) {
    return frame(
      <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center">
        <Mascot pose="thinking" size={130} />
        <p className="font-bold text-lg">Non ci sono domande per questo livello.</p>
        <button type="button" onClick={loadNewTest} className="btn-zucca">
          Riprova
        </button>
        <button type="button" onClick={onBack} className="text-sm font-bold text-muted h-11 px-4 cursor-pointer">
          Chiudi
        </button>
      </div>
    );
  }

  const blockSize = currentLevelQuestions.length || 6;
  const withOptions = (currentQ.tipo === 'multiple_choice' || currentQ.tipo === 'reading_comprehension') && (currentQ.opzioni || []).length >= 2;
  return frame(
    <>
      <div className="flex items-center gap-3 h-12">
        {closeButton}
        <TailProgress value={currentQuestionInLevel / blockSize} className="flex-1" label={`Avanzamento nel livello ${currentLevel}`} />
        <span className="shrink-0 text-sm font-bold tabular-nums text-muted">
          {currentQuestionInLevel + 1}/{blockSize}
        </span>
      </div>
      <ol className="flex items-center gap-1.5 mt-2" aria-label="Livelli del test">
        {CEFR_LEVELS.map((lvl, i) => (
          <li
            key={lvl}
            aria-current={i === currentLevelIndex ? 'step' : undefined}
            className={`flex-1 h-8 rounded-full flex items-center justify-center text-xs font-bold ${
              i < currentLevelIndex ? 'bg-ok-soft text-ok-ink' : i === currentLevelIndex ? 'bg-primary text-on-primary' : 'bg-ink/6 text-muted'
            }`}
          >
            {lvl}
          </li>
        ))}
      </ol>

      <div key={currentQ.id} className="flex-1 flex flex-col pt-5 animate-screen">
        {currentQ.testo_contesto && (
          <p className="font-word text-lg leading-relaxed bg-surface border border-edge rounded-2xl p-4 mb-4" lang={targetLang}>
            {currentQ.testo_contesto}
          </p>
        )}
        <h1 className="text-[1.4rem] leading-snug font-bold text-balance">{currentQ.domanda}</h1>

        {withOptions ? (
          <div className="mt-auto pt-6 space-y-2.5" role="radiogroup" aria-label="Risposte">
            {(currentQ.opzioni || []).map((opt, i) => {
              const on = currentAnswer === opt;
              return (
                <button
                  key={i}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setUserAnswers((prev) => ({ ...prev, [currentQ.id]: opt }))}
                  lang={targetLang}
                  className={`w-full min-h-[3.5rem] px-4 py-3 rounded-2xl border-[1.5px] text-left font-word text-lg font-semibold leading-snug cursor-pointer transition-[transform,box-shadow] active:translate-y-[3px] active:shadow-none ${
                    on ? 'bg-primary border-primary text-on-primary shadow-[0_3px_0_var(--primary-deep)]' : 'bg-surface border-edge shadow-[0_3px_0_var(--edge)]'
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        ) : (
          <input
            type="text"
            value={currentAnswer}
            onChange={(e) => setUserAnswers((prev) => ({ ...prev, [currentQ.id]: e.target.value }))}
            onKeyDown={(e) => e.key === 'Enter' && currentAnswer.trim() && handleNextQuestion()}
            placeholder="Scrivi la risposta"
            aria-label="La tua risposta"
            lang={targetLang}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="input-tana w-full h-14 font-word text-xl font-semibold mt-5"
          />
        )}

        <div className={withOptions ? 'pt-4' : 'mt-auto pt-6'}>
          <button type="button" onClick={handleNextQuestion} disabled={!currentAnswer.trim()} className="btn-zucca w-full text-base">
            Avanti
          </button>
          <p className="text-sm text-muted text-center mt-3">È un test: le correzioni arrivano alla fine.</p>
        </div>
      </div>
    </>
  );
};
