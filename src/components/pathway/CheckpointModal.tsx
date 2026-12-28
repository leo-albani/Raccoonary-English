import React, { useState, useEffect } from 'react';
import { X, Check, ArrowRight, RotateCcw, Trophy, Sparkles, Volume2 } from 'lucide-react';
import { Mascot } from '../../mascot/Mascot';
import { UserProfile, CheckpointQuestion, CEFRLevel, ExerciseError } from '../../types';
import { TARGET_LANGUAGES, NATIVE_LANGUAGES } from '../../data/languages';
import { generateCheckpointQuestions } from '../../services/gemini';
import { playSound } from '../../services/sound';

interface CheckpointModalProps {
  level: string;
  topicsSummary: string[];
  user: UserProfile;
  onComplete: (passed: boolean, score: number) => void;
  onClose: () => void;
  onStartMiniTest: () => void;
  onReinforce: () => void;
  onSaveExerciseError?: (item: ExerciseError) => void;
}

export const CheckpointModal: React.FC<CheckpointModalProps> = ({
  level,
  topicsSummary,
  user,
  onComplete,
  onClose,
  onStartMiniTest,
  onReinforce,
  onSaveExerciseError,
}) => {
  const targetLang = user.activeProfileId || 'en';
  const nativeLang = user.nativeLanguage || 'it';
  const targetName = TARGET_LANGUAGES.find((l) => l.code === targetLang)?.name || targetLang.toUpperCase();
  const nativeName = NATIVE_LANGUAGES.find((l) => l.code === nativeLang)?.name || nativeLang.toUpperCase();

  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState<CheckpointQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [isChecked, setIsChecked] = useState(false);
  const [score, setScore] = useState(0);
  const [isFinished, setIsFinished] = useState(false);

  useEffect(() => {
    let isMounted = true;
    async function loadQuestions() {
      setLoading(true);
      try {
        const list = await generateCheckpointQuestions(
          level,
          topicsSummary,
          targetLang,
          nativeLang,
          targetName,
          nativeName
        );
        if (isMounted) {
          setQuestions(list.slice(0, 10));
        }
      } catch (e) {
        console.error('Error fetching checkpoint:', e);
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    loadQuestions();
    return () => {
      isMounted = false;
    };
  }, [level, targetLang, nativeLang]);

  const currentQ = questions[currentIdx];
  const totalQ = questions.length || 10;

  const handleSelectOption = (opt: string) => {
    if (isChecked) return;
    setSelectedOption(opt);
  };

  const handleVerify = () => {
    if (!selectedOption || !currentQ || isChecked) return;
    const isCorrect = selectedOption.trim().toLowerCase() === currentQ.rispostaCorretta.trim().toLowerCase();
    if (isCorrect) {
      playSound('correct');
      setScore((prev) => prev + 1);
    } else {
      playSound('review');
      if (onSaveExerciseError) {
        onSaveExerciseError({
          id: `checkpoint_err_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          domanda: currentQ.domanda,
          rispostaCorretta: currentQ.rispostaCorretta,
          tipo: 'grammatica',
          argomentoRiferimento: `Checkpoint: ${currentQ.argomento || level}`,
          createdAt: Date.now(),
          box: 1,
          nextReviewAt: Date.now(),
          wrongCount: 1,
          lastReviewedAt: null,
          correctStreak: 0,
          spiegazione: currentQ.spiegazione,
          opzioni: currentQ.opzioni,
        });
      }
    }
    setIsChecked(true);
  };

  const handleNext = () => {
    setIsChecked(false);
    setSelectedOption(null);
    if (currentIdx + 1 < questions.length) {
      setCurrentIdx((prev) => prev + 1);
    } else {
      const finalScore = score + (selectedOption?.trim().toLowerCase() === currentQ?.rispostaCorretta.trim().toLowerCase() && isChecked ? 0 : 0);
      const passed = finalScore >= 6; // 60% threshold
      if (passed) {
        playSound('levelAchieved');
      } else {
        playSound('sessionComplete');
      }
      setIsFinished(true);
      onComplete(passed, finalScore);
    }
  };

  const isPassed = score >= 6;

  return (
    <div className="fixed inset-0 z-60 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 animate-fade-in">
      <div className="bg-surface text-ink border-2 border-primary/40 rounded-3xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl relative">
        {/* Header */}
        <div className="px-5 py-4 border-b border-line/25 flex items-center justify-between bg-ground/60 shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-primary text-on-primary flex items-center justify-center font-black font-display text-sm">
              🏁
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-primary font-display">
                  Checkpoint di Valutazione
                </span>
                <span className="px-1.5 py-0.5 rounded-md bg-moss/30 text-moss-ink text-[10px] font-black">
                  {level}
                </span>
              </div>
              <h3 className="text-sm sm:text-base font-extrabold font-display text-ink">
                Verifica delle 8 lezioni
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-ground border border-line/30 text-ink/70 hover:text-ink hover:border-primary flex items-center justify-center transition-all cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto flex-1 space-y-5">
          {loading ? (
            <div className="py-12 text-center space-y-4">
              <Mascot pose="thinking" size={120} speechBubble="Preparo le 10 domande riassuntive del percorso..." />
              <p className="text-sm font-extrabold font-display text-ink">Creazione Checkpoint in corso...</p>
            </div>
          ) : isFinished ? (
            /* Result Screen */
            <div className="py-6 text-center space-y-6 animate-fade-in">
              <Mascot
                pose={isPassed ? 'happy' : 'digging'}
                size={140}
                speechBubble={
                  isPassed
                    ? 'Incredibile! Hai superato il Checkpoint con successo! 🎉'
                    : 'Ottimo sforzo! Ti consiglio di fare un altro giro per consolidare le basi.'
                }
              />

              <div className="space-y-1">
                <span className="text-xs font-extrabold uppercase tracking-wider text-moss-ink font-display">
                  Risultato Checkpoint
                </span>
                <h2 className="text-2xl sm:text-3xl font-black font-display text-ink">
                  {score} / {totalQ} Corrette ({Math.round((score / totalQ) * 100)}%)
                </h2>
                <p className="text-xs sm:text-sm font-medium text-ink/75 max-w-sm mx-auto">
                  {isPassed
                    ? 'Sembri pronto per un salto di livello — vuoi provare un mini-test di 10 domande?'
                    : 'La soglia di superamento è del 60% (6/10). Rinforza le tue competenze con un percorso fresco allo stesso livello!'}
                </p>
              </div>

              {isPassed ? (
                <div className="space-y-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onStartMiniTest();
                    }}
                    className="btn-zucca w-full py-4 text-sm font-black shadow-lg cursor-pointer flex items-center justify-center gap-2"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Avvia Mini-Test Salto Livello (10 domande) 🚀</span>
                  </button>

                  <button
                    type="button"
                    onClick={onClose}
                    className="btn-secondary w-full py-3 text-xs font-bold"
                  >
                    Torna al Sentiero
                  </button>
                </div>
              ) : (
                <div className="space-y-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onReinforce();
                    }}
                    className="btn-zucca w-full py-4 text-sm font-black shadow-lg cursor-pointer flex items-center justify-center gap-2"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Rinforza (Nuovo Percorso Livello {level}) 🔄</span>
                  </button>

                  <button
                    type="button"
                    onClick={onClose}
                    className="btn-secondary w-full py-3 text-xs font-bold"
                  >
                    Chiudi
                  </button>
                </div>
              )}
            </div>
          ) : currentQ ? (
            /* Quiz Questions */
            <div className="space-y-5 animate-fade-in">
              {/* Progress */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-bold text-moss-ink font-display">
                  <span>Domanda {currentIdx + 1} di {totalQ}</span>
                  <span className="capitalize">{currentQ.tipo || 'Esercizio'}</span>
                </div>
                <div className="progress-track h-2 bg-ground border border-line/25">
                  <div
                    className="progress-fill progress-fill-zucca"
                    style={{ width: `${((currentIdx + 1) / totalQ) * 100}%` }}
                  />
                </div>
              </div>

              {/* Question Card */}
              <div className="bg-ground p-5 rounded-3xl border border-line/30 space-y-2 shadow-md">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-moss-ink font-display">
                  Argomento: {currentQ.argomento || 'Checkpoint'}
                </span>
                <h3 className="text-base sm:text-lg font-bold font-display text-ink leading-relaxed">
                  {currentQ.domanda}
                </h3>
              </div>

              {/* Options */}
              <div className="grid grid-cols-1 gap-2.5">
                {currentQ.opzioni.map((opt, i) => {
                  const isSelected = selectedOption === opt;
                  const isCorrectOpt = opt.trim().toLowerCase() === currentQ.rispostaCorretta.trim().toLowerCase();
                  return (
                    <button
                      key={i}
                      type="button"
                      disabled={isChecked}
                      onClick={() => handleSelectOption(opt)}
                      className={`p-4 rounded-2xl border-2 font-display text-sm font-bold text-left transition-all cursor-pointer ${
                        isChecked
                          ? isCorrectOpt
                            ? 'bg-moss/30 border-line text-moss-ink'
                            : isSelected
                            ? 'bg-bad-soft/40 border-bad text-bad-ink'
                            : 'bg-ground border-white/5 opacity-40'
                          : isSelected
                          ? 'bg-primary/20 border-primary text-primary'
                          : 'bg-ground border-line/20 hover:border-line text-ink'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>

              {/* Action / Feedback */}
              {!isChecked ? (
                <button
                  type="button"
                  disabled={!selectedOption}
                  onClick={handleVerify}
                  className="btn-zucca w-full py-3.5 text-xs font-black shadow-lg cursor-pointer disabled:opacity-40"
                >
                  Verifica risposta
                </button>
              ) : (
                <div className="p-4 rounded-2xl bg-ground border border-line/30 space-y-2 animate-fade-in">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-ink">
                      {selectedOption?.trim().toLowerCase() === currentQ.rispostaCorretta.trim().toLowerCase()
                        ? '✅ Risposta Esatta!'
                        : '💡 Spiegazione:'}
                    </span>
                    <button
                      type="button"
                      onClick={handleNext}
                      className="btn-zucca py-1.5 px-4 text-xs font-black"
                    >
                      {currentIdx + 1 < totalQ ? 'Prossima →' : 'Vedi Risultato 🏁'}
                    </button>
                  </div>
                  <p className="text-xs text-ink/70 font-medium">
                    {currentQ.spiegazione || `La risposta corretta è "${currentQ.rispostaCorretta}".`}
                  </p>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
