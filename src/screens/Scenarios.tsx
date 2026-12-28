import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Briefcase,
  ChevronRight,
  Coffee,
  Ear,
  Home as HomeIcon,
  MessageCircle,
  Pause,
  Play,
  Plane,
  Send,
  ShoppingCart,
  Siren,
  Star,
  Stethoscope,
  Turtle,
  Utensils,
  Volume2,
  X,
} from 'lucide-react';
import { Mascot } from '../mascot/Mascot';
import { CEFRLevel, Exercise, ScenarioContent, ScenarioRecord, UserProfile, VocabItem } from '../types';
import { PREDEFINED_SCENARIOS, SEED_SCENARIOS } from '../data/scenarioSeeds';
import { openContent, scenarioContent } from '../services/content';
import { Live, useLive } from '../services/live';
import { NextIsComing, WaitScreen } from '../ui/Waiting';
import { useGrowing } from '../ui/useGrowing';
import { Rate } from '../ui/Rate';
import { fetchScenarios, saveScenarioRecord } from '../services/firebase';
import { fetchConfusables } from '../services/reviewApi';
import { TARGET_LANGUAGES, NATIVE_LANGUAGES } from '../data/languages';
import { playSound } from '../services/sound';
import { haptic } from '../services/haptics';
import { canSpeak, speak, stopSpeaking } from '../services/speech';
import { normalizeLoose, shuffle } from '../engine/text';
import { viewOf } from '../engine/distractors';
import { buildVocabExercise, Card, ExerciseKind, findCloze } from '../engine/session';
import { ExercisePlayer, fromLegacyExercise, fromReviewExercise, PlayExercise, PlayOutcome } from '../ui/ExercisePlayer';
import { TailProgress } from '../ui/TailRings';
import { TapText, useWordLookup } from '../ui/WordLookup';
import { Confetti, CountUp } from '../ui/Confetti';

/**
 * A real-life situation in four moves: the words you will need, exercises on those words,
 * a dialogue to listen to and read, and a few questions about it.
 */

interface ScenariosProps {
  userProfile?: UserProfile;
  vocabItems: VocabItem[];
  onSaveVocabItem: (item: VocabItem) => void;
  onBackToHome: () => void;
  t?: (key: string, params?: Record<string, string | number>) => string;
}

type Stage = 'select' | 'loading' | 'words' | 'practice' | 'dialogue' | 'questions' | 'result';

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  travel: Plane,
  work: Briefcase,
  restaurant: Utensils,
  shopping: ShoppingCart,
  doctor: Stethoscope,
  daily_life: HomeIcon,
  socializing: Coffee,
  emergencies: Siren,
};

interface Line {
  speaker: string;
  text: string;
  /** Position of the speaker among the characters, in order of appearance. */
  part: number;
}

/** "Waiter: "Good evening!"" on each line becomes who says what. */
function parseDialogue(text: string): Line[] {
  const order: string[] = [];
  return text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((raw) => {
      const m = raw.match(/^\**([^:*]{1,28}?)\**\s*:\s*(.+)$/);
      if (!m) return { speaker: '', text: raw, part: 0 };
      const speaker = m[1].trim();
      if (!order.includes(speaker)) order.push(speaker);
      return { speaker, text: m[2].trim().replace(/^["“«]\s*|\s*["”»]$/g, ''), part: order.indexOf(speaker) };
    });
}

/** Whole sentences are built by tapping words, never typed: fair to grade and quick on a phone. */
function scenarioPlay(ex: Exercise, index: number): PlayExercise | null {
  const type = ex.tipo || ex.type;
  const answer = (ex.rispostaCorretta || ex.correctAnswer || '').trim();
  const words = answer.split(/\s+/).filter(Boolean).length;
  if ((type === 'translation' || type === 'sentence_transformation') && words >= 3 && words <= 12) {
    return fromLegacyExercise({ ...ex, tipo: 'sentence_reorder', type: 'sentence_reorder', correctSentence: answer, scrambledWords: undefined } as Exercise, index);
  }
  const play = fromLegacyExercise(ex, index);
  if (play.kind === 'write' && words > 2) return null;
  return play;
}

export const Scenarios: React.FC<ScenariosProps> = ({ userProfile, vocabItems, onSaveVocabItem, onBackToHome }) => {
  const userId = userProfile?.id || 'local_user';
  const profileId = userProfile?.activeProfileId || 'en';
  const activeLevel = (userProfile?.livelloStudioAttivo || userProfile?.currentLevel || 'A2') as CEFRLevel;
  const targetLang = userProfile?.activeProfileId || 'en';
  const nativeLang = userProfile?.nativeLanguage || 'it';
  const targetName = TARGET_LANGUAGES.find((l) => l.code === targetLang)?.name || 'Inglese';
  const nativeName = NATIVE_LANGUAGES.find((l) => l.code === nativeLang)?.name || 'Italiano';
  const speechOk = useMemo(() => canSpeak(), []);

  const [records, setRecords] = useState<Record<string, ScenarioRecord>>({});
  const [custom, setCustom] = useState('');
  const [stage, setStage] = useState<Stage>('select');
  const [scenarioId, setScenarioId] = useState('travel');
  const [contextName, setContextName] = useState('');
  const [live, setLive] = useState<Live<ScenarioContent> | null>(null);
  useLive(live);
  // The scenario is used while it is still being written: first the words, then the exercises, then the dialogue.
  const data = live?.value && live.value.vocabulary.length > 0 ? live.value : null;
  const pending = Boolean(live && !live.done);
  const [failed, setFailed] = useState(false);
  const [savedTerms, setSavedTerms] = useState<Set<string>>(new Set());

  const [warmUp, setWarmUp] = useState<PlayExercise[]>([]);
  const [session, setSession] = useState(0);
  const [index, setIndex] = useState(0);
  const [outcomes, setOutcomes] = useState<Record<string, PlayOutcome>>({});

  const [playing, setPlaying] = useState<number | null>(null);
  const [slow, setSlow] = useState(false);
  const [listenOnly, setListenOnly] = useState(false);
  const [revealed, setRevealed] = useState<Set<number>>(new Set());
  const [peek, setPeek] = useState(false);
  const runRef = useRef(0);
  const lineRefs = useRef<Array<HTMLLIElement | null>>([]);
  const trapsRef = useRef<Record<string, Array<{ term: string; translation: string }>>>({});

  useEffect(() => {
    let alive = true;
    fetchScenarios(userId, profileId).then((r) => alive && r && setRecords(r));
    return () => {
      alive = false;
    };
  }, [userId, profileId]);

  useEffect(() => () => stopSpeaking(), []);

  const title = data?.scenarioTitle || contextName;
  const lines = useMemo(() => parseDialogue(data?.dialogue?.text || ''), [data]);
  const { plays: questions } = useGrowing<ScenarioContent['dialogue']['questions'][number]>(
    data?.dialogue?.questions || [],
    (q, i) => q.id || `dq_${i}`,
    (q, i) =>
      fromLegacyExercise(
        { id: q.id || `dq_${i}`, tipo: 'multiple_choice', domanda: q.domanda, opzioni: q.opzioni, rispostaCorretta: q.rispostaCorretta, spiegazione: q.spiegazione || '' } as Exercise,
        i
      ),
    session
  );
  const { plays: inContext } = useGrowing<Exercise>(data?.exercises || [], (ex, i) => ex.id || `ex_${i}`, scenarioPlay, session);
  const plays = [...warmUp, ...inContext];
  /** No more exercises can arrive: the dialogue comes after them, so its arrival closes the list. */
  const exercisesComplete = !pending || lines.length > 0;

  const lookup = useWordLookup({
    targetLang,
    nativeLang,
    targetName,
    nativeName,
    known: (data?.vocabulary || []).map((v) => ({ word: v.termine, translation: v.traduzione, example: v.esempio })),
    origin: 'context_practice',
    originDetail: title,
    onSaveVocabItem,
  });

  /** The scenario's words as tana entries, so the review engine can build questions on them. */
  const scenarioWords: VocabItem[] = useMemo(
    () =>
      (data?.vocabulary || [])
        .filter((v) => v.termine && v.traduzione)
        .map((v, i) => ({
          id: `scen_${i}`,
          term: v.termine.trim(),
          translation: v.traduzione.trim(),
          sourceLang: targetLang as 'it' | 'en',
          targetLang: nativeLang as 'it' | 'en',
          synonyms: [],
          exampleSource: v.esempio || '',
          exampleTranslation: '',
          origin: 'context_practice' as const,
          originDetail: title,
          createdAt: Date.now(),
          lastReviewedAt: null,
          box: 1,
          nextReviewAt: Date.now(),
          correctStreak: 0,
          wrongCount: 0,
        })),
    [data] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const inTana = (term: string) => {
    const key = normalizeLoose(term);
    return savedTerms.has(key) || vocabItems.some((v) => normalizeLoose(viewOf(v, nativeLang).foreign) === key);
  };

  const saveWord = (word: VocabItem) => {
    onSaveVocabItem({ ...word, id: `vocab_scen_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`, usageNote: `Scenario: ${title}`, createdAt: Date.now(), nextReviewAt: Date.now() });
    playSound('acorn');
    setSavedTerms((prev) => new Set(prev).add(normalizeLoose(word.term)));
  };

  const start = (id: string, name: string) => {
    setStage('loading');
    setFailed(false);
    setScenarioId(id);
    setContextName(name);
    setIndex(0);
    setOutcomes({});
    setWarmUp([]);
    setSession((n) => n + 1);
    setSavedTerms(new Set());
    setRevealed(new Set());
    setListenOnly(false);
    trapsRef.current = {};
    trapsAsked.current = false;
    saveScenarioRecord(userId, id, { nome: name, status: 'in_corso', ultimaPraticaIl: Date.now() }, profileId).then(setRecords);
    setLive(openContent(scenarioContent(id, name, activeLevel, { targetLang, nativeLang, targetName, nativeName })));
  };

  // The word list opens as soon as the first word is written.
  useEffect(() => {
    if (stage !== 'loading') return;
    if (data) {
      setStage('words');
      window.scrollTo(0, 0);
    } else if (live?.done) {
      setFailed(true);
      setStage('select');
    }
  }, [stage, data, live?.done]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tailor-made wrong answers, fetched while the learner reads the word list (once all the words are there).
  const trapsAsked = useRef(false);
  const wordsComplete = Boolean(data) && (!pending || (data?.exercises.length || 0) > 0 || lines.length > 0);
  useEffect(() => {
    if (!wordsComplete || trapsAsked.current || !data) return;
    trapsAsked.current = true;
    fetchConfusables(
      data.vocabulary.filter((v) => v.termine && v.traduzione).map((v, i) => ({ id: `scen_${i}`, term: v.termine, translation: v.traduzione })),
      targetName.toLowerCase(),
      nativeName.toLowerCase()
    )
      .then((result) => {
        trapsRef.current = result;
      })
      .catch(() => {});
  }, [wordsComplete]); // eslint-disable-line react-hooks/exhaustive-deps

  const beginPractice = () => {
    stopSpeaking();
    // Wrong answers come from the same situation ("conto" next to "mancia"), which is where the doubt is.
    const pool = (scenarioWords.length >= 4 ? scenarioWords : [...scenarioWords, ...vocabItems]).map((v) => viewOf(v, nativeLang));
    const ctx = {
      nativeLang,
      tana: pool,
      rng: Math.random,
      usedCounts: new Map<string, number>(),
      canSpeak: false,
      useBank: false,
      nativeName: nativeName.toLowerCase(),
      foreignName: targetName.toLowerCase(),
    };
    const ask = (word: VocabItem, kind: ExerciseKind): PlayExercise | null => {
      const traps = trapsRef.current[word.id];
      const item = traps?.length ? { ...word, confusables: traps } : word;
      const card: Card = { key: `${word.id}_${kind}`, source: 'vocab', itemId: word.id, kind, attempt: 0, practice: true };
      return fromReviewExercise(buildVocabExercise(card, item, ctx), card.key, `${word.term} = ${word.translation}`);
    };
    // Warm up on the words themselves, then use them in sentences.
    const picked = shuffle(scenarioWords).slice(0, 4);
    const first = picked.map((w, i) => {
      if (i < 2) return ask(w, 'choose_meaning');
      const cloze = findCloze(w.term, w.exampleSource);
      return ask(w, cloze && normalizeLoose(cloze.gap) === normalizeLoose(w.term) ? 'cloze_choice' : 'choose_word');
    });
    // These need no AI: the learner is answering while the rest of the scenario is still being written.
    setWarmUp(first.filter(Boolean) as PlayExercise[]);
    setIndex(0);
    setStage('practice');
    window.scrollTo(0, 0);
  };

  // Past the last exercise or question: on to the next part, unless more are still on their way.
  useEffect(() => {
    if (stage === 'practice' && index >= plays.length && exercisesComplete) openDialogue();
    if (stage === 'questions' && index >= questions.length) finish();
  }, [stage, index, plays.length, questions.length, exercisesComplete]); // eslint-disable-line react-hooks/exhaustive-deps

  const openDialogue = () => {
    setIndex(0);
    if (lines.length) setStage('dialogue');
    else finish();
  };

  const finish = async () => {
    stopSpeaking();
    playSound('sessionComplete');
    haptic.win();
    setStage('result');
    window.scrollTo(0, 0);
    setRecords(await saveScenarioRecord(userId, scenarioId, { nome: title, status: 'completato', ultimaPraticaIl: Date.now() }, profileId));
  };

  const leave = () => {
    runRef.current++;
    stopSpeaking();
    setPlaying(null);
    setPeek(false);
    lookup.close();
    setStage('select');
    window.scrollTo(0, 0);
  };

  // ---- Dialogue read aloud, one line after the other, each character with a voice of its own.
  const stopAudio = () => {
    runRef.current++;
    setPlaying(null);
    stopSpeaking();
  };
  const playFrom = (i: number, rate: number, only = false, run = ++runRef.current) => {
    if (run !== runRef.current) return;
    if (i >= lines.length) {
      stopAudio();
      return;
    }
    setPlaying(i);
    lineRefs.current[i]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    speak(lines[i].text, targetLang, {
      rate,
      part: lines[i].part,
      onEnd: () => {
        if (run !== runRef.current) return;
        if (only) stopAudio();
        else playFrom(i + 1, rate, false, run);
      },
    });
  };
  const rate = slow ? 0.65 : 0.95;

  const closeButton = (
    <button type="button" onClick={leave} className="shrink-0 w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-muted hover:text-ink cursor-pointer" aria-label="Esci dallo scenario">
      <X className="w-6 h-6" />
    </button>
  );
  const shell = (children: React.ReactNode) => (
    <div className="fixed inset-0 z-[60] bg-ground text-ink overflow-y-auto">
      <div className="stage">{children}</div>
    </div>
  );
  const bottomBar = (children: React.ReactNode) => (
    <div className="fixed bottom-0 inset-x-0 z-[65] pointer-events-none">
      <div className="page px-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] pt-8 bg-gradient-to-t from-ground via-ground to-transparent pointer-events-auto">{children}</div>
    </div>
  );

  // ------------------------------------------------------------------ loading
  if (stage === 'loading') {
    return <WaitScreen title="Preparo la scena…" detail={contextName} onCancel={leave} />;
  }

  // ------------------------------------------------------------------ the words
  if (stage === 'words' && data) {
    return shell(
      <>
        <div className="flex items-center gap-3 h-12">
          {closeButton}
          <p className="flex-1 text-sm font-bold text-muted truncate">Scenario, livello {activeLevel}</p>
        </div>
        <div className="flex-1 pt-3 pb-32 animate-screen">
          <h1 className="text-[1.75rem] leading-tight font-bold text-balance">{title}</h1>
          <p className="text-muted mt-1">
            {wordsComplete ? `${scenarioWords.length} parole` : 'Le parole'} che ti serviranno. Ascoltale, tieni quelle che vuoi, poi si comincia.
          </p>
          <ul className="mt-5 space-y-2.5">
            {scenarioWords.map((w) => {
              const kept = inTana(w.term);
              return (
                <li key={w.id} className="bg-surface rounded-[20px] border border-edge shadow-card p-4 flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-word text-[1.35rem] font-semibold leading-tight" lang={targetLang}>
                      {w.term}
                    </p>
                    <p className="font-bold mt-0.5">{w.translation}</p>
                    {w.exampleSource && (
                      <p className="font-word italic text-muted text-[0.95rem] leading-snug mt-1.5" lang={targetLang}>
                        {w.exampleSource}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 flex flex-col gap-2">
                    {speechOk && (
                      <button
                        type="button"
                        onClick={() => speak(w.exampleSource ? `${w.term}. ${w.exampleSource}` : w.term, targetLang)}
                        className="w-11 h-11 rounded-full bg-primary/10 text-primary flex items-center justify-center cursor-pointer"
                        aria-label={`Ascolta ${w.term}`}
                      >
                        <Volume2 className="w-5 h-5" />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={kept}
                      onClick={() => saveWord(w)}
                      className={`w-11 h-11 rounded-full flex items-center justify-center cursor-pointer ${kept ? 'bg-reward text-on-reward' : 'bg-ink/6 text-ink'}`}
                      aria-label={kept ? `${w.term} è nella tana` : `Salva ${w.term} nella tana`}
                    >
                      <Star className="w-5 h-5" fill={kept ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          {!wordsComplete && (
            <p className="mt-4 flex items-center gap-2 text-sm font-bold text-muted" role="status">
              <span className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              Sto scrivendo le altre parole…
            </p>
          )}
        </div>
        {bottomBar(
          <button type="button" onClick={beginPractice} disabled={scenarioWords.length < 4 && pending} className="btn-zucca w-full text-base">
            Inizia gli esercizi
          </button>
        )}
      </>
    );
  }

  // ------------------------------------------------------------------ exercises and questions
  if ((stage === 'practice' || stage === 'questions') && data) {
    const list = stage === 'practice' ? plays : questions;
    const current = list[index];
    const key = `${stage}_${index}`;
    const complete = stage === 'practice' ? exercisesComplete : true;
    const last = index + 1 >= list.length && complete;
    const total = stage === 'practice' && !complete ? Math.max(list.length, warmUp.length + 6) : list.length;
    if (!current) {
      return shell(
        <>
          <div className="flex items-center gap-3 h-12">{closeButton}</div>
          <NextIsComing label={stage === 'practice' && plays.length > 0 && index >= plays.length ? 'Sto scrivendo il dialogo…' : undefined} />
        </>
      );
    }
    if (current) {
      return shell(
        <>
          <div className="flex items-center gap-3 h-12">
            {closeButton}
            <TailProgress value={index / total} className="flex-1" label="Avanzamento" />
            {stage === 'questions' && (
              <button type="button" onClick={() => setPeek(true)} className="shrink-0 h-9 px-3 rounded-full border border-edge bg-surface flex items-center gap-1.5 text-sm font-bold cursor-pointer">
                <MessageCircle className="w-4 h-4" />
                Dialogo
              </button>
            )}
          </div>
          <ExercisePlayer
            key={`${key}_${current.id}`}
            exercise={current}
            lang={stage === 'practice' ? targetLang : nativeLang}
            onResult={(outcome) => {
              setOutcomes((prev) => ({ ...prev, [key]: outcome }));
              playSound(outcome === 'wrong' ? 'review' : 'correct');
            }}
            onOverride={() => setOutcomes((prev) => ({ ...prev, [key]: 'right' }))}
            onNext={() => setIndex(index + 1)}
            nextLabel={!last ? 'Continua' : stage === 'practice' && lines.length ? 'Vai al dialogo' : 'Vedi il risultato'}
          />
          {peek && (
            <div className="fixed inset-0 z-[70] bg-black/50 flex items-end" onClick={() => setPeek(false)}>
              <div className="w-full max-h-[82dvh] overflow-y-auto bg-surface rounded-t-[24px] px-5 pt-4 pb-[max(env(safe-area-inset-bottom),1.25rem)] animate-rise" onClick={(e) => e.stopPropagation()}>
                <div className="page">
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <h2 className="text-xl font-bold">{data.dialogue.title}</h2>
                    <button type="button" onClick={() => setPeek(false)} className="shrink-0 w-10 h-10 rounded-full bg-ink/6 flex items-center justify-center cursor-pointer" aria-label="Chiudi il dialogo">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="space-y-3">
                    {lines.map((l, i) => (
                      <p key={i} className="font-word text-[1.1rem] leading-snug" lang={targetLang}>
                        {l.speaker && <span className="font-sans text-sm font-bold text-muted">{l.speaker} </span>}
                        {l.text}
                      </p>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      );
    }
  }

  // ------------------------------------------------------------------ the dialogue
  if (stage === 'dialogue' && data) {
    return shell(
      <>
        <div className="flex items-center gap-3 h-12">
          {closeButton}
          <p className="flex-1 text-sm font-bold text-muted truncate max-[359px]:opacity-0">Dialogo</p>
          {speechOk && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-pressed={slow}
                onClick={() => {
                  setSlow(!slow);
                  if (playing !== null) playFrom(playing, !slow ? 0.65 : 0.95);
                }}
                className={`h-9 px-3 rounded-full flex items-center gap-1.5 text-sm font-bold cursor-pointer border ${slow ? 'bg-primary text-on-primary border-primary' : 'bg-surface border-edge'}`}
              >
                <Turtle className="w-4 h-4" />
                Lento
              </button>
              <button
                type="button"
                onClick={() => (playing === null ? playFrom(0, rate) : stopAudio())}
                className="h-9 px-3 rounded-full bg-primary text-on-primary flex items-center gap-1.5 text-sm font-bold cursor-pointer"
              >
                {playing === null ? <Play className="w-4 h-4" fill="currentColor" /> : <Pause className="w-4 h-4" fill="currentColor" />}
                {playing === null ? 'Ascolta' : 'Ferma'}
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 pt-3 pb-40 animate-screen">
          <h1 className="text-[1.6rem] leading-tight font-bold text-balance">{data.dialogue.title}</h1>
          {data.dialogue.context && <p className="text-muted mt-1">{data.dialogue.context}</p>}

          {speechOk && (
            <button
              type="button"
              aria-pressed={listenOnly}
              onClick={() => {
                setListenOnly(!listenOnly);
                setRevealed(new Set());
              }}
              className={`mt-4 w-full rounded-2xl border-[1.5px] p-3.5 flex items-center gap-3 text-left cursor-pointer ${
                listenOnly ? 'bg-primary/10 border-primary' : 'bg-surface border-edge'
              }`}
            >
              <Ear className={`w-6 h-6 shrink-0 ${listenOnly ? 'text-primary' : 'text-muted'}`} />
              <span className="flex-1">
                <span className="block font-bold leading-tight">Prima solo ascolto</span>
                <span className="block text-sm text-muted">Nasconde le battute: tocca una battuta per leggerla.</span>
              </span>
              <span className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors ${listenOnly ? 'bg-primary' : 'bg-ink/20'}`}>
                <span className={`block w-5 h-5 rounded-full bg-white transition-transform ${listenOnly ? 'translate-x-5' : ''}`} />
              </span>
            </button>
          )}

          <ol className="mt-5 space-y-3.5">
            {lines.map((line, i) => {
              const right = line.part % 2 === 1;
              const hidden = listenOnly && !revealed.has(i);
              if (!line.speaker) {
                return (
                  <li key={i} ref={(el) => { lineRefs.current[i] = el; }} className="text-center text-sm italic text-muted px-4" lang={targetLang}>
                    {line.text}
                  </li>
                );
              }
              return (
                <li key={i} ref={(el) => { lineRefs.current[i] = el; }} className={`flex items-end gap-2 ${right ? 'flex-row-reverse' : ''}`}>
                  <div className="min-w-0 max-w-[82%]">
                    <p className={`text-xs font-bold text-muted mb-1 px-1 ${right ? 'text-right' : ''}`}>{line.speaker}</p>
                    <div
                      onClick={hidden ? () => setRevealed((prev) => new Set(prev).add(i)) : undefined}
                      className={`rounded-[20px] px-4 py-3 font-word text-[1.15rem] leading-snug border-[1.5px] transition-shadow ${
                        right ? 'bg-primary/10 border-primary/25 rounded-br-md' : 'bg-surface border-edge rounded-bl-md'
                      } ${playing === i ? 'shadow-[0_0_0_3px_var(--primary)]' : ''} ${hidden ? 'cursor-pointer' : ''}`}
                      lang={targetLang}
                    >
                      {hidden ? (
                        <span className="blur-[7px] select-none" aria-label="Battuta nascosta: tocca per leggerla">
                          {line.text}
                        </span>
                      ) : (
                        <TapText text={line.text} active={lookup.card?.word} onWord={lookup.open} />
                      )}
                    </div>
                  </div>
                  {speechOk && (
                    <button
                      type="button"
                      onClick={() => (playing === i ? stopAudio() : playFrom(i, rate, true))}
                      className="shrink-0 w-10 h-10 rounded-full bg-ink/6 text-ink flex items-center justify-center cursor-pointer"
                      aria-label={`Ascolta la battuta di ${line.speaker}`}
                    >
                      {playing === i ? <Pause className="w-4 h-4" fill="currentColor" /> : <Volume2 className="w-[1.1rem] h-[1.1rem]" />}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </div>

        {bottomBar(
          lookup.panel || (
            <button
              type="button"
              onClick={() => {
                stopAudio();
                setIndex(0);
                window.scrollTo(0, 0);
                if (questions.length) setStage('questions');
                else finish();
              }}
              className="btn-zucca w-full text-base"
            >
              {questions.length ? `Vai alle domande, ${questions.length}` : 'Ho finito'}
            </button>
          )
        )}
      </>
    );
  }

  // ------------------------------------------------------------------ result
  if (stage === 'result' && data) {
    const total = plays.length + questions.length;
    const right = Object.values(outcomes).filter((o) => o !== 'wrong').length;
    const good = total === 0 || right / total >= 0.7;
    const toKeep = scenarioWords.filter((w) => !vocabItems.some((v) => normalizeLoose(viewOf(v, nativeLang).foreign) === normalizeLoose(w.term)) || savedTerms.has(normalizeLoose(w.term)));
    return (
      <div className="page pb-28 animate-screen">
        {good && total > 0 && <Confetti />}
        <header className="bg-tela text-[#1c2740] rounded-b-[28px] px-5 pb-6 pt-[max(env(safe-area-inset-top),1.25rem)] text-center md:rounded-[28px] md:mt-5 md:pt-6">
          <Mascot pose={good ? 'happy' : 'thinking'} size={150} variant="blend" mood={good ? 'cheer' : 'idle'} className="mx-auto" />
          <p className="text-sm font-bold opacity-70 mt-1">{title}</p>
          <h1 className="text-[2rem] leading-tight font-bold">
            {total > 0 ? (
              <>
                <CountUp to={right} /> su {total}
              </>
            ) : (
              'Scenario finito'
            )}
          </h1>
          <p className="opacity-75 mt-1">{good ? 'In questa situazione te la cavi.' : 'Ancora un giro e ci sei: rifallo quando vuoi.'}</p>
        </header>
        <div className="px-5 mt-6 space-y-6">
          {toKeep.length > 0 && (
            <section>
              <h2 className="text-lg font-bold mb-2">Tieni le parole che ti servono</h2>
              <ul className="bg-surface rounded-[20px] border border-edge divide-y divide-edge overflow-hidden shadow-card">
                {toKeep.map((w) => {
                  const kept = savedTerms.has(normalizeLoose(w.term));
                  return (
                    <li key={w.id} className="flex items-center gap-3 px-4 py-3">
                      <span className="flex-1 min-w-0">
                        <span className="block font-word text-lg font-semibold leading-tight" lang={targetLang}>
                          {w.term}
                        </span>
                        <span className="block text-sm text-muted">{w.translation}</span>
                      </span>
                      <button
                        type="button"
                        disabled={kept}
                        onClick={() => saveWord(w)}
                        className={`shrink-0 w-11 h-11 rounded-full flex items-center justify-center cursor-pointer ${kept ? 'bg-reward text-on-reward' : 'bg-primary/10 text-primary'}`}
                        aria-label={kept ? `${w.term} è nella tana` : `Salva ${w.term} nella tana`}
                      >
                        <Star className="w-5 h-5" fill={kept ? 'currentColor' : 'none'} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <Rate id={(data as ScenarioContent & { id?: string }).id || ''} question="Com’era questo scenario?" />
          <div className="space-y-2.5">
            <button type="button" onClick={() => start(scenarioId, contextName)} className="btn-zucca w-full text-base">
              Rifai con parole nuove
            </button>
            <button type="button" onClick={leave} className="btn-secondary w-full text-base">
              Scegli un altro scenario
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------ choice
  const mine = (Object.values(records) as ScenarioRecord[])
    .filter((r) => r.scenarioId?.startsWith('custom_') && r.nome)
    .sort((a, b) => (b.ultimaPraticaIl || 0) - (a.ultimaPraticaIl || 0))
    .slice(0, 4);
  const statusOf = (id: string) => {
    const rec = records[id];
    if (!rec) return null;
    if (rec.status === 'completato') return { done: true, label: rec.volteCompletato > 1 ? `Fatto ${rec.volteCompletato} volte` : 'Fatto' };
    return { done: false, label: 'Iniziato' };
  };
  const row = (id: string, name: string, description: string | null, Icon: React.ComponentType<{ className?: string }>) => {
    const status = statusOf(id);
    return (
      <li key={id}>
        <button
          type="button"
          onClick={() => start(id, name)}
          className="w-full min-h-[4.75rem] px-4 py-3 rounded-2xl border-[1.5px] border-edge bg-surface shadow-[0_3px_0_var(--edge)] flex items-center gap-3.5 text-left cursor-pointer transition-[transform,box-shadow] active:translate-y-[3px] active:shadow-none"
        >
          <span className={`shrink-0 w-12 h-12 rounded-full flex items-center justify-center ${status?.done ? 'bg-ok-soft text-ok-ink' : 'bg-primary/10 text-primary'}`}>
            <Icon className="w-6 h-6" />
          </span>
          <span className="flex-1 min-w-0">
            <span className="block font-bold leading-tight">{name}</span>
            {description && <span className="block text-sm text-muted leading-snug mt-0.5">{description}</span>}
            {status && <span className={`block text-xs font-bold mt-1 ${status.done ? 'text-ok-ink' : 'text-reward-ink'}`}>{status.label}</span>}
          </span>
          <ChevronRight className="w-5 h-5 shrink-0 text-muted" />
        </button>
      </li>
    );
  };

  return (
    <div className="page lg:max-w-5xl px-5 lg:px-8 pt-[max(env(safe-area-inset-top),1rem)] pb-28">
      <button type="button" onClick={onBackToHome} className="h-10 -ml-2 px-2 rounded-full flex items-center gap-1.5 text-sm font-bold text-muted cursor-pointer">
        <ArrowLeft className="w-5 h-5" />
        Oggi
      </button>
      <h1 className="text-2xl font-bold mt-1">Scenari</h1>
      <p className="text-muted mt-1">Una situazione vera: le parole che servono, gli esercizi e un dialogo da ascoltare.</p>

      {failed && (
        <p role="alert" className="mt-4 rounded-2xl bg-bad-soft text-bad-ink p-3.5 text-sm font-medium leading-snug">
          Non sono riuscito a preparare lo scenario. Controlla la connessione e riprova.
        </p>
      )}

      <form
        className="mt-5 lg:max-w-xl"
        onSubmit={(e) => {
          e.preventDefault();
          if (custom.trim()) start(`custom_${Date.now()}`, custom.trim());
        }}
      >
        <label htmlFor="scenario-custom" className="block text-sm font-bold text-muted mb-2">
          Descrivi tu la situazione
        </label>
        <div className="flex items-center gap-2">
          <input
            id="scenario-custom"
            type="text"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            placeholder="Noleggiare un'auto a Dublino"
            className="input-tana flex-1 min-w-0 h-14 text-base"
            maxLength={120}
            enterKeyHint="go"
          />
          <button type="submit" disabled={!custom.trim()} className="shrink-0 w-14 h-14 rounded-2xl bg-primary text-on-primary flex items-center justify-center cursor-pointer disabled:opacity-40" aria-label="Crea lo scenario">
            <Send className="w-5 h-5" />
          </button>
        </div>
      </form>

      {mine.length > 0 && (
        <>
          <h2 className="text-sm font-bold text-muted mt-6 mb-2">Le tue situazioni</h2>
          <ul className="space-y-2.5 lg:grid lg:grid-cols-2 lg:gap-2.5 lg:space-y-0">{mine.map((r) => row(r.scenarioId, r.nome, null, MessageCircle))}</ul>
        </>
      )}

      <h2 className="text-sm font-bold text-muted mt-6 mb-2">Situazioni pronte</h2>
      <ul className="space-y-2.5 lg:grid lg:grid-cols-2 lg:gap-2.5 lg:space-y-0">{PREDEFINED_SCENARIOS.map((s) => row(s.id, s.name, s.description, ICONS[s.id] || MessageCircle))}</ul>
    </div>
  );
};
