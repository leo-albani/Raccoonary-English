import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Star, Volume2, X } from 'lucide-react';
import { Mascot } from '../../mascot/Mascot';
import {
  CEFRLevel,
  Exercise,
  ExerciseError,
  GrammarTopic,
  GrammarTopicProgress,
  LessonItem,
  ReadingText,
  UserProfile,
  VocabItem,
} from '../../types';
import { GRAMMAR_SYLLABUS } from '../../data/grammarSyllabus';
import { NATIVE_LANGUAGES, TARGET_LANGUAGES } from '../../data/languages';
import { generateGrammarLesson, generateReadingText, generateSuggestedVocab } from '../../services/gemini';
import { fetchConfusables } from '../../services/reviewApi';
import { playSound } from '../../services/sound';
import { haptic } from '../../services/haptics';
import { canSpeak, speak, stopSpeaking } from '../../services/speech';
import { viewOf } from '../../engine/distractors';
import { buildVocabExercise, Card, ExerciseKind, findCloze } from '../../engine/session';
import { normalizeLoose, shuffle } from '../../engine/text';
import { ExercisePlayer, fromLegacyExercise, fromReviewExercise, PlayExercise, PlayOutcome } from '../../ui/ExercisePlayer';
import { Markdown } from '../../ui/Markdown';
import { TailProgress } from '../../ui/TailRings';
import { Confetti, CountUp } from '../../ui/Confetti';
import { ReadingPlayer } from '../reading/ReadingPlayer';
import { GrammarLesson } from '../../services/gemini';
import { grammarContent, openContent, readingContent, wordsContent } from '../../services/content';
import { Live, stock, useLive } from '../../services/live';
import { LESSON_WORDS, lessonContent, lessonTopic, weakestWords } from '../../services/ahead';
import { NextIsComing, WaitScreen } from '../../ui/Waiting';
import { useGrowing } from '../../ui/useGrowing';

/**
 * One lesson of the path, full screen: new words are shown first and then asked,
 * grammar gives the rule and then the exercises, reading gives the text and its questions.
 */

interface LessonRunnerProps {
  lesson: LessonItem;
  user: UserProfile;
  vocabItems: VocabItem[];
  allGrammarTopics?: GrammarTopic[];
  grammarProgress?: Record<string, GrammarTopicProgress>;
  onComplete: (lessonId: string) => void;
  onClose: () => void;
  onSaveVocabItem: (item: VocabItem) => void;
  onDeleteVocabItem?: (id: string) => void;
  onSaveExerciseError?: (item: ExerciseError) => void;
  onUpdateGrammarProgress?: (progress: GrammarTopicProgress) => void;
  onCompleteReading?: (level: CEFRLevel) => void;
  onEarnAcorns?: (acorns: number) => void;
}

type Step = 'loading' | 'intro' | 'theory' | 'practice' | 'reading' | 'result' | 'error';

const PASS_SHARE = 0.5;
const LESSON_ACORNS = 10;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const randomId = (prefix: string) => `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

export const LessonRunner: React.FC<LessonRunnerProps> = ({
  lesson,
  user,
  vocabItems,
  allGrammarTopics = GRAMMAR_SYLLABUS,
  grammarProgress = {},
  onComplete,
  onClose,
  onSaveVocabItem,
  onSaveExerciseError,
  onUpdateGrammarProgress,
  onCompleteReading,
  onEarnAcorns,
}) => {
  const level = (user.livelloStudioAttivo || user.currentLevel || 'A1') as CEFRLevel;
  const targetLang = user.activeProfileId || 'en';
  const nativeLang = user.nativeLanguage || 'it';
  const targetName = TARGET_LANGUAGES.find((l) => l.code === targetLang)?.name || targetLang.toUpperCase();
  const nativeName = NATIVE_LANGUAGES.find((l) => l.code === nativeLang)?.name || nativeLang.toUpperCase();
  const speechOk = useMemo(() => canSpeak(), []);

  const [step, setStep] = useState<Step>('loading');
  const [attempt, setAttempt] = useState(0);

  // vocabulary
  const [newWords, setNewWords] = useState<VocabItem[]>([]);
  const [introIndex, setIntroIndex] = useState(0);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  // grammar
  const [topic, setTopic] = useState<GrammarTopic | null>(null);
  // grammar and reading are used while they are still being written
  const [liveGrammar, setLiveGrammar] = useState<Live<GrammarLesson> | null>(null);
  const [liveReading, setLiveReading] = useState<Live<ReadingText> | null>(null);
  useLive(liveGrammar);
  useLive(liveReading);
  const langs = { targetLang, nativeLang, targetName, nativeName };
  const theory = liveGrammar?.value?.theory || '';
  const generic = Boolean(liveGrammar?.done && liveGrammar.value?.fallback);
  const grammar = useGrowing<Exercise>(liveGrammar?.value?.exercises || [], (ex, i) => ex.id || `ex_${i}`, (ex, i) => fromLegacyExercise(ex, i), attempt);
  const rawExercises = grammar.raws;
  const pending = lesson.tipo === 'grammatica' && Boolean(liveGrammar && !liveGrammar.done);
  const reading = liveReading?.value && (liveReading.value.paragraphs || []).some(Boolean) ? liveReading.value : null;
  // practice
  const [vocabPlays, setVocabPlays] = useState<PlayExercise[]>([]);
  const plays = lesson.tipo === 'grammatica' ? grammar.plays : vocabPlays;
  const roundsRef = useRef<(() => PlayExercise[]) | null>(null);
  const wordsKeyRef = useRef('');
  const [index, setIndex] = useState(0);
  const [outcomes, setOutcomes] = useState<Record<number, PlayOutcome>>({});
  const [score, setScore] = useState({ right: 0, total: 1 });
  const vocabRef = useRef(vocabItems);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      setStep('loading');
      setIndex(0);
      setOutcomes({});
      setIntroIndex(0);
      try {
        if (lesson.tipo === 'vocabolario') {
          const tana = vocabRef.current;
          // A few of the learner's weakest words, and the rest new ones on the lesson's theme.
          const known = weakestWords(tana);
          const wanted = LESSON_WORDS - known.length;
          // Prepared ahead when the path knew this lesson was next; kept until the lesson is passed.
          const content = lessonContent(lesson, user, tana, allGrammarTopics);
          wordsKeyRef.current = content.key;
          const suggested = await openContent(content, true).promise.catch(() => []);
          if (!alive) return;
          const knownKeys = new Set(tana.map((v) => normalizeLoose(viewOf(v, nativeLang).foreign)));
          const fresh: VocabItem[] = suggested
            .filter((s) => s.termine && s.traduzione && !knownKeys.has(normalizeLoose(s.termine)))
            .slice(0, wanted)
            .map((s, i) => ({
              id: `lesson_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 6)}`,
              term: s.termine.trim(),
              translation: s.traduzione.trim(),
              sourceLang: targetLang as 'it' | 'en',
              targetLang: nativeLang as 'it' | 'en',
              synonyms: [],
              exampleSource: s.esempio || '',
              exampleTranslation: s.esempioTraduzione || '',
              origin: 'ai_suggested',
              originDetail: lesson.title || 'Percorso',
              createdAt: Date.now(),
              lastReviewedAt: null,
              box: 1,
              nextReviewAt: Date.now(),
              correctStreak: 0,
              wrongCount: 0,
            }));
          let words = [...fresh, ...known];
          if (words.length < 3) words = [...fresh, ...tana.slice(0, LESSON_WORDS)].slice(0, LESSON_WORDS);
          if (words.length < 2) throw new Error('no words');

          // Tailor-made wrong answers arrive while the new words are being presented: nothing waits for them.
          const traps: Record<string, Array<{ term: string; translation: string }>> = {};
          const needTraps = words.filter((w) => !w.confusables?.length);
          if (needTraps.length) {
            fetchConfusables(
              needTraps.map((w) => ({ id: w.id, term: viewOf(w, nativeLang).foreign, translation: viewOf(w, nativeLang).native })),
              targetName.toLowerCase(),
              nativeName.toLowerCase()
            )
              .then((result) => Object.assign(traps, result))
              .catch(() => {});
          }

          const pool = [...tana, ...fresh].map((v) => viewOf(v, nativeLang));
          const ctx = {
            nativeLang,
            tana: pool,
            rng: Math.random,
            usedCounts: new Map<string, number>(),
            canSpeak: false,
            useBank: targetLang === 'en' && nativeLang === 'it',
            nativeName: nativeName.toLowerCase(),
            foreignName: targetName.toLowerCase(),
          };
          const freshIds = new Set(fresh.map((w) => w.id));
          const ask = (word: VocabItem, kind: ExerciseKind, round: number): PlayExercise | null => {
            const item = word.confusables?.length || !traps[word.id] ? word : { ...word, confusables: traps[word.id] };
            const card: Card = { key: `${word.id}_${round}`, source: 'vocab', itemId: word.id, kind, attempt: 0, practice: true };
            const view = viewOf(item, nativeLang);
            return fromReviewExercise(buildVocabExercise(card, item, ctx), card.key, `${view.foreign} = ${view.native}`);
          };
          const buildRounds = (): PlayExercise[] => {
          // First recognise every word, then use it.
          const first = shuffle(words).map((w) => ask(w, 'choose_meaning', 1));
          const second = shuffle(words).map((w) => {
            const view = viewOf(w, nativeLang);
            const cloze = findCloze(view.foreign, view.exampleForeign);
            const baseForm = cloze && normalizeLoose(cloze.gap) === normalizeLoose(view.foreign);
            if (freshIds.has(w.id)) return ask(w, baseForm ? 'cloze_choice' : 'choose_word', 2);
            return ask(w, w.box >= 3 ? (cloze ? 'cloze_type' : 'type_word') : baseForm ? 'cloze_choice' : 'choose_word', 2);
          });
          return [...first, ...second].filter((p): p is PlayExercise => Boolean(p));
          };
          roundsRef.current = buildRounds;
          setNewWords(fresh);
          if (fresh.length) setStep('intro');
          else {
            setVocabPlays(buildRounds());
            setStep('practice');
          }
        } else if (lesson.tipo === 'grammatica') {
          const found = lessonTopic(lesson, level, allGrammarTopics);
          setTopic(found);
          setLiveGrammar(openContent(lessonContent(lesson, user, vocabRef.current, allGrammarTopics)));
          setStep('theory');
        } else {
          setLiveReading(openContent(lessonContent(lesson, user, vocabRef.current, allGrammarTopics)));
          setStep('reading');
        }
      } catch {
        if (alive) setStep('error');
      }
    };
    load();
    return () => {
      alive = false;
      stopSpeaking();
    };
  }, [lesson.id, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const finishPractice = (final: Record<number, PlayOutcome>) => {
    const right = plays.filter((_, i) => final[i] && final[i] !== 'wrong').length;
    const passed = right / Math.max(1, plays.length) >= PASS_SHARE;
    if (lesson.tipo === 'grammatica' && topic && !generic && onUpdateGrammarProgress) {
      const percent = Math.round((right / Math.max(1, plays.length)) * 100);
      const previous = grammarProgress[topic.id];
      onUpdateGrammarProgress({
        topicId: topic.id,
        topicName: topic.name,
        exercisesCompleted: (previous?.exercisesCompleted || 0) + plays.length,
        lastGeneratedAt: Date.now(),
        currentExerciseSet: rawExercises,
        passed: Boolean(previous?.passed) || percent >= 70,
        bestScorePercent: Math.max(previous?.bestScorePercent || 0, percent),
        lastScorePercent: percent,
        attemptsCount: (previous?.attemptsCount || 0) + 1,
      });
    }
    setScore({ right, total: plays.length });
    playSound(passed ? 'levelAchieved' : 'sessionComplete');
    haptic.win();
    setStep('result');
  };

  const next = () => {
    if (lesson.tipo === 'grammatica' && outcomes[index] === 'wrong' && rawExercises[index] && topic && onSaveExerciseError) {
      const ex = rawExercises[index];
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
    setIndex(index + 1);
  };

  // Past the last exercise: the result, unless more exercises are still being written.
  useEffect(() => {
    if (step === 'practice' && !pending && plays.length > 0 && index >= plays.length) finishPractice(outcomes);
  }, [step, pending, index, plays.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Content that never arrived.
  useEffect(() => {
    if (step === 'theory' && liveGrammar?.done && !plays.length) setStep('error');
    if (step === 'reading' && liveReading?.done && !reading) setStep('error');
  }, [step, liveGrammar?.done, liveReading?.done, plays.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // A passed vocabulary lesson gives its words back: next time the theme gets new ones.
  useEffect(() => {
    if (step === 'result' && wordsKeyRef.current && score.right / Math.max(1, score.total) >= PASS_SHARE) stock.drop(wordsKeyRef.current);
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleSave = (word: VocabItem) => {
    if (savedIds.has(word.id)) return;
    onSaveVocabItem(word);
    playSound('acorn');
    setSavedIds((prev) => new Set(prev).add(word.id));
  };

  const closeButton = (
    <button
      type="button"
      onClick={onClose}
      className="shrink-0 w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-muted hover:text-ink cursor-pointer"
      aria-label="Esci dalla lezione"
    >
      <X className="w-6 h-6" />
    </button>
  );

  const saveButton = (word: VocabItem) => {
    const saved = savedIds.has(word.id);
    return (
      <button
        type="button"
        onClick={() => toggleSave(word)}
        disabled={saved}
        className={`h-11 px-4 rounded-full flex items-center gap-2 text-sm font-bold cursor-pointer ${
          saved ? 'bg-reward text-on-reward' : 'bg-surface border-[1.5px] border-edge text-ink'
        }`}
      >
        <Star className="w-4 h-4" fill={saved ? 'currentColor' : 'none'} />
        {saved ? 'Nella tana' : 'Salva nella tana'}
      </button>
    );
  };

  const passed = score.right / Math.max(1, score.total) >= PASS_SHARE;
  const title = lesson.title || lesson.argomentoRiferimento;

  return (
    <div className="fixed inset-0 z-[60] bg-ground text-ink overflow-y-auto">
      <div className="max-w-xl mx-auto min-h-dvh flex flex-col px-5 pt-[max(env(safe-area-inset-top),0.75rem)]">
        {(step === 'loading' || (step === 'theory' && !theory && !plays.length) || (step === 'reading' && !reading)) && (
          <WaitScreen title="Preparo la lezione…" detail={title} pose="digging" onCancel={onClose} />
        )}

        {step === 'error' && (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center pb-10">
            <Mascot pose="thinking" size={130} />
            <p className="font-bold text-lg">Non sono riuscito a preparare la lezione.</p>
            <p className="text-muted">Controlla la connessione e riprova.</p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="btn-zucca">
              Riprova
            </button>
            <button type="button" onClick={onClose} className="text-sm font-bold text-muted h-11 px-4 cursor-pointer">
              Torna al percorso
            </button>
          </div>
        )}

        {/* New words, one at a time, before being asked about them */}
        {step === 'intro' && newWords[introIndex] && (
          <>
            <div className="flex items-center gap-3 h-12">
              {closeButton}
              <TailProgress value={introIndex / newWords.length} className="flex-1" label="Parole nuove" />
              <span className="shrink-0 text-sm font-bold tabular-nums text-muted">
                {introIndex + 1}/{newWords.length}
              </span>
            </div>
            <div key={newWords[introIndex].id} className="flex-1 flex flex-col pt-6 pb-[max(env(safe-area-inset-bottom),1.25rem)] animate-screen">
              <p className="text-sm font-bold text-muted">Parola nuova</p>
              <div className="flex items-start gap-3 mt-3">
                <p className="flex-1 min-w-0 font-word font-semibold text-[2.5rem] leading-[1.12] break-words" lang={targetLang}>
                  {newWords[introIndex].term}
                </p>
                {speechOk && (
                  <button
                    type="button"
                    onClick={() => speak(newWords[introIndex].term, targetLang)}
                    className="shrink-0 w-12 h-12 rounded-full bg-primary text-on-primary flex items-center justify-center cursor-pointer shadow-[0_3px_0_var(--primary-deep)] active:translate-y-[3px] active:shadow-none transition-transform mt-1"
                    aria-label="Ascolta la parola"
                  >
                    <Volume2 className="w-6 h-6" />
                  </button>
                )}
              </div>
              <p className="text-2xl font-bold mt-3">{newWords[introIndex].translation}</p>
              {newWords[introIndex].exampleSource && (
                <div className="mt-6 border-l-[3px] border-primary/40 pl-4">
                  <p className="font-word text-xl leading-snug" lang={targetLang}>
                    {newWords[introIndex].exampleSource}
                  </p>
                  {newWords[introIndex].exampleTranslation && <p className="text-muted mt-1">{newWords[introIndex].exampleTranslation}</p>}
                </div>
              )}
              <div className="mt-6">{saveButton(newWords[introIndex])}</div>
              <div className="mt-auto pt-6">
                <button
                  type="button"
                  onClick={() => {
                    haptic.tap();
                    if (introIndex + 1 < newWords.length) setIntroIndex(introIndex + 1);
                    else {
                      setVocabPlays(roundsRef.current ? roundsRef.current() : []);
                      setStep('practice');
                    }
                  }}
                  className="btn-zucca w-full text-base"
                >
                  {introIndex + 1 < newWords.length ? 'Avanti' : 'Mettimi alla prova'}
                </button>
              </div>
            </div>
          </>
        )}

        {/* The rule before the exercises */}
        {step === 'theory' && topic && (theory || plays.length > 0) && (
          <>
            <div className="flex items-center gap-3 h-12">
              {closeButton}
              <p className="flex-1 text-sm font-bold text-muted truncate">Grammatica, livello {topic.level}</p>
            </div>
            <div className="flex-1 flex flex-col pt-3 pb-[max(env(safe-area-inset-bottom),1.25rem)] animate-screen">
              <h1 className="text-[1.75rem] leading-tight font-bold text-balance">{topic.name}</h1>
              <p className="mt-2 leading-relaxed">{topic.summary}</p>
              {theory && (
                <section className="bento-card mt-5" aria-label="Spiegazione">
                  <Markdown text={theory} />
                </section>
              )}
              {generic && (
                <p className="mt-4 rounded-2xl bg-reward-soft p-3.5 text-sm leading-snug">
                  Non sono riuscito a scrivere esercizi su questo argomento: quelli pronti sono generici.
                </p>
              )}
              <div className="sticky bottom-0 mt-auto pt-6 pb-1 bg-gradient-to-t from-ground via-ground to-transparent">
                <button type="button" onClick={() => setStep('practice')} disabled={!plays.length || (pending && plays.length < 3)} className="btn-zucca w-full text-base">
                  {!plays.length || (pending && plays.length < 3) ? 'Preparo gli esercizi…' : pending ? 'Fai gli esercizi' : `Fai gli esercizi, ${plays.length}`}
                </button>
              </div>
            </div>
          </>
        )}

        {step === 'practice' && !plays[index] && (
          <>
            <div className="flex items-center gap-3 h-12">{closeButton}</div>
            <NextIsComing />
          </>
        )}

        {step === 'practice' && plays[index] && (
          <>
            <div className="flex items-center gap-3 h-12">
              {closeButton}
              <TailProgress value={index / (pending ? Math.max(plays.length, 10) : plays.length)} className="flex-1" label="Avanzamento della lezione" />
              <span className="shrink-0 text-sm font-bold tabular-nums text-muted">
                {index + 1}/{pending ? Math.max(plays.length, 10) : plays.length}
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
          </>
        )}

        {step === 'reading' && reading && (
          <ReadingPlayer
            key={attempt}
            pending={!liveReading?.done}
            reading={reading}
            targetLang={targetLang}
            nativeLang={nativeLang}
            targetName={targetName}
            nativeName={nativeName}
            label={`Lettura, livello ${level}`}
            onSaveVocabItem={onSaveVocabItem}
            onSaveExerciseError={onSaveExerciseError}
            onDone={(right, total) => {
              onCompleteReading?.(level);
              // A text with no questions counts as read.
              setScore(total > 0 ? { right, total } : { right: 1, total: 1 });
              playSound('sessionComplete');
              haptic.win();
              setStep('result');
            }}
            onClose={onClose}
          />
        )}

        {step === 'result' && (
          <div className="flex-1 flex flex-col pb-[max(env(safe-area-inset-bottom),1.25rem)] animate-screen">
            {passed && <Confetti />}
            <div className="flex flex-col items-center text-center pt-8">
              <Mascot pose={passed ? 'happy' : 'thinking'} size={160} mood={passed ? 'cheer' : 'idle'} />
              <p className="text-sm font-bold text-muted mt-4">{title}</p>
              <h1 className="text-[2rem] font-bold leading-tight">{passed ? 'Lezione fatta' : 'Non ancora'}</h1>
              <div className="grid grid-cols-2 gap-3 mt-5 w-full text-left">
                <div className="rounded-2xl bg-surface border border-edge px-4 py-3">
                  <p className="text-3xl font-bold tabular-nums leading-none">
                    <CountUp to={score.right} />
                    <span className="text-lg text-muted"> / {score.total}</span>
                  </p>
                  <p className="text-sm text-muted mt-1">risposte giuste</p>
                </div>
                <div className={`rounded-2xl px-4 py-3 ${passed ? 'bg-reward text-on-reward' : 'bg-surface border border-edge'}`}>
                  <p className="text-3xl font-bold tabular-nums leading-none">{passed ? <>+<CountUp to={LESSON_ACORNS} /></> : '0'}</p>
                  <p className="text-sm opacity-80 mt-1">ghiande</p>
                </div>
              </div>
              {!passed && <p className="mt-4 leading-relaxed">Serve almeno la metà delle risposte giuste per passare alla lezione dopo.</p>}
            </div>

            {newWords.length > 0 && (
              <section className="mt-7">
                <h2 className="text-lg font-bold mb-2">Le parole di questa lezione</h2>
                <ul className="bg-surface rounded-[20px] border border-edge divide-y divide-edge overflow-hidden shadow-card">
                  {newWords.map((word) => (
                    <li key={word.id} className="flex items-center gap-3 px-4 py-3">
                      <span className="flex-1 min-w-0">
                        <span className="block font-word text-lg font-semibold leading-tight" lang={targetLang}>
                          {word.term}
                        </span>
                        <span className="block text-sm text-muted">{word.translation}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleSave(word)}
                        disabled={savedIds.has(word.id)}
                        className={`shrink-0 w-11 h-11 rounded-full flex items-center justify-center cursor-pointer ${
                          savedIds.has(word.id) ? 'bg-reward text-on-reward' : 'bg-primary/10 text-primary'
                        }`}
                        aria-label={savedIds.has(word.id) ? `${word.term} è nella tana` : `Salva ${word.term} nella tana`}
                      >
                        <Star className="w-5 h-5" fill={savedIds.has(word.id) ? 'currentColor' : 'none'} />
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="text-sm text-muted mt-2">Quelle che salvi entrano nel Ripasso da oggi.</p>
              </section>
            )}

            <div className="space-y-2.5 mt-auto pt-7">
              {passed ? (
                <button
                  type="button"
                  onClick={() => {
                    onEarnAcorns?.(LESSON_ACORNS);
                    onComplete(lesson.id);
                  }}
                  className="btn-zucca w-full text-base"
                >
                  Continua il percorso
                </button>
              ) : (
                <button type="button" onClick={() => setAttempt((n) => n + 1)} className="btn-zucca w-full text-base">
                  Rifai la lezione
                </button>
              )}
              {!passed && (
                <button type="button" onClick={onClose} className="btn-secondary w-full text-base">
                  Torna al percorso
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
