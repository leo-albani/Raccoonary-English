import React, { useEffect, useState } from 'react';
import {
  ChefHat,
  Clapperboard,
  Cpu,
  Dices,
  FlaskConical,
  Landmark,
  Leaf,
  Music,
  Newspaper,
  Plane,
  Star,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { Mascot } from '../mascot/Mascot';
import { CEFRLevel, ExerciseError, ReadingText, UserProfile, VocabItem } from '../types';
import { openContent, prepareContent, readingContent } from '../services/content';
import { Live, useLive } from '../services/live';
import { WaitScreen } from '../ui/Waiting';
import { Rate } from '../ui/Rate';
import { NATIVE_LANGUAGES, TARGET_LANGUAGES } from '../data/languages';
import { INTEREST_OPTIONS } from '../data/interests';
import { playSound } from '../services/sound';
import { haptic } from '../services/haptics';
import { ReadingPlayer } from '../components/reading/ReadingPlayer';
import { Confetti, CountUp } from '../ui/Confetti';

interface ReadingProps {
  onSaveVocabItem: (item: VocabItem) => void;
  onSaveExerciseError?: (item: ExerciseError) => void;
  onCompleteReading?: (level: CEFRLevel) => void;
  userProfile?: UserProfile;
  t?: (key: string, params?: Record<string, string | number>) => string;
}

const CEFR_LEVELS: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const SURPRISE = 'Sorprendimi';

const TOPIC_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  [SURPRISE]: Dices,
  Sport: Trophy,
  Musica: Music,
  'Cinema e TV': Clapperboard,
  Tecnologia: Cpu,
  Viaggi: Plane,
  Cucina: ChefHat,
  Finanza: TrendingUp,
  Scienza: FlaskConical,
  'Storia e cultura': Landmark,
  Attualità: Newspaper,
  Natura: Leaf,
};

type View = 'setup' | 'reading' | 'result';

export const Reading: React.FC<ReadingProps> = ({ onSaveVocabItem, onSaveExerciseError, onCompleteReading, userProfile }) => {
  const activeLevel = (userProfile?.livelloStudioAttivo || userProfile?.currentLevel || 'A1') as CEFRLevel;
  const interests = userProfile?.interessi || [];
  const targetLang = userProfile?.activeProfileId || 'en';
  const nativeLang = userProfile?.nativeLanguage || 'it';
  const targetName = TARGET_LANGUAGES.find((l) => l.code === targetLang)?.name || targetLang.toUpperCase();
  const nativeName = NATIVE_LANGUAGES.find((l) => l.code === nativeLang)?.name || nativeLang.toUpperCase();

  const [view, setView] = useState<View>('setup');
  const [level, setLevel] = useState<CEFRLevel>(activeLevel);
  const [topic, setTopic] = useState<string>(SURPRISE);
  const [live, setLive] = useState<Live<ReadingText> | null>(null);
  useLive(live);
  const [session, setSession] = useState(0);
  const text = live?.value && (live.value.paragraphs || []).some(Boolean) ? live.value : null;
  const langs = { targetLang, nativeLang, targetName, nativeName };
  const [failed, setFailed] = useState(false);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const [savedWords, setSavedWords] = useState<Set<string>>(new Set());

  // The learner's own interests come first.
  const topics = [SURPRISE, ...interests.filter((i) => TOPIC_ICONS[i]), ...INTEREST_OPTIONS.filter((i) => !interests.includes(i))];

  const generate = () => {
    setFailed(false);
    setSavedWords(new Set());
    // From the shelf if one is ready, otherwise written now and shown as it comes.
    setLive(openContent(readingContent(level, topic, langs)));
    setSession((n) => n + 1);
    setView('reading');
  };

  // The text most likely to be asked next is written ahead: the one for the current choice…
  useEffect(() => {
    if (view !== 'setup') return;
    const timer = setTimeout(() => prepareContent(readingContent(level, topic, langs)), 900);
    return () => clearTimeout(timer);
  }, [view, level, topic]); // eslint-disable-line react-hooks/exhaustive-deps
  // …and, once a text is complete, another one like it.
  useEffect(() => {
    if (live?.done && !live.failed && view !== 'setup') prepareContent(readingContent(level, topic, langs));
  }, [live?.done]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (view === 'reading' && live?.failed && !text) {
      setFailed(true);
      setView('setup');
    }
  }, [live?.failed, view]); // eslint-disable-line react-hooks/exhaustive-deps

  if (view === 'reading' && !text) {
    return (
      <WaitScreen
        title="Scrivo il testo…"
        detail={`${topic === SURPRISE ? 'Argomento a sorpresa' : topic}, livello ${level}`}
        pose="reading"
        onCancel={() => setView('setup')}
      />
    );
  }

  if (view === 'reading' && text) {
    return (
      <div className="fixed inset-0 z-[60] bg-ground text-ink overflow-y-auto">
        <div className="max-w-xl mx-auto min-h-dvh flex flex-col px-5 pt-[max(env(safe-area-inset-top),0.75rem)]">
          <ReadingPlayer
            key={session}
            reading={text}
            targetLang={targetLang}
            nativeLang={nativeLang}
            targetName={targetName}
            nativeName={nativeName}
            label={`${text.genre && text.genre !== SURPRISE ? text.genre : 'Lettura'} ${text.level || level}`}
            pending={!live?.done}
            onSaveVocabItem={onSaveVocabItem}
            onSaveExerciseError={onSaveExerciseError}
            onDone={(right, total) => {
              onCompleteReading?.(text.level || level);
              setScore({ right, total });
              playSound('sessionComplete');
              haptic.win();
              setView('result');
            }}
            onClose={() => setView('setup')}
          />
        </div>
      </div>
    );
  }

  if (view === 'result' && text) {
    const good = score.total === 0 || score.right / score.total >= 0.7;
    const words = text.vocabulary || [];
    return (
      <div className="max-w-xl mx-auto pb-28 animate-screen">
        {good && score.total > 0 && <Confetti />}
        <header className="bg-tela text-[#1c2740] rounded-b-[28px] px-5 pb-6 pt-[max(env(safe-area-inset-top),1.25rem)] text-center">
          <Mascot pose={good ? 'happy' : 'thinking'} size={150} variant="blend" mood={good ? 'cheer' : 'idle'} className="mx-auto" />
          <p className="text-sm font-bold opacity-70 mt-1">{text.title}</p>
          <h1 className="text-[2rem] leading-tight font-bold">
            {score.total > 0 ? (
              <>
                <CountUp to={score.right} /> su {score.total}
              </>
            ) : (
              'Lettura finita'
            )}
          </h1>
          <p className="opacity-75 mt-1">
            {score.total === 0
              ? 'Questa volta non c\u2019erano domande.'
              : good
              ? 'Hai capito bene il testo.'
              : 'Qualche passaggio ti è sfuggito: gli errori sono nel Ripasso.'}
          </p>
        </header>

        <div className="px-5 mt-6 space-y-6">
          {words.length > 0 && (
            <section>
              <h2 className="text-lg font-bold mb-2">Parole chiave del testo</h2>
              <ul className="bg-surface rounded-[20px] border border-edge divide-y divide-edge overflow-hidden shadow-card">
                {words.map((w, i) => {
                  const isSaved = savedWords.has(w.word);
                  return (
                    <li key={`${w.word}_${i}`} className="flex items-center gap-3 px-4 py-3">
                      <span className="flex-1 min-w-0">
                        <span className="block font-word text-lg font-semibold leading-tight" lang={targetLang}>
                          {w.word}
                          {w.ipa && <span className="font-sans text-sm font-normal text-muted"> {w.ipa}</span>}
                        </span>
                        <span className="block text-sm text-muted">{w.translation}</span>
                      </span>
                      <button
                        type="button"
                        disabled={isSaved}
                        onClick={() => {
                          onSaveVocabItem({
                            id: `vocab_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
                            term: w.word,
                            translation: w.translation,
                            sourceLang: targetLang as 'it' | 'en',
                            targetLang: nativeLang as 'it' | 'en',
                            synonyms: [],
                            exampleSource: w.context || '',
                            exampleTranslation: '',
                            ...(w.ipa ? { ipa: w.ipa } : {}),
                            origin: 'reading_word',
                            originDetail: `Lettura: ${text.title}`,
                            createdAt: Date.now(),
                            lastReviewedAt: null,
                            box: 1,
                            nextReviewAt: Date.now(),
                            correctStreak: 0,
                            wrongCount: 0,
                          });
                          playSound('acorn');
                          setSavedWords((prev) => new Set(prev).add(w.word));
                        }}
                        className={`shrink-0 w-11 h-11 rounded-full flex items-center justify-center cursor-pointer ${
                          isSaved ? 'bg-reward text-on-reward' : 'bg-primary/10 text-primary'
                        }`}
                        aria-label={isSaved ? `${w.word} è nella tana` : `Salva ${w.word} nella tana`}
                      >
                        <Star className="w-5 h-5" fill={isSaved ? 'currentColor' : 'none'} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <Rate id={text.id} question="Com’era questa lettura?" />
          <div className="space-y-2.5">
            <button type="button" onClick={generate} className="btn-zucca w-full text-base">
              Un'altra lettura così
            </button>
            <button type="button" onClick={() => setView('setup')} className="btn-secondary w-full text-base">
              Cambia argomento o livello
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto px-5 pt-[max(env(safe-area-inset-top),1.25rem)] pb-44">
      <h1 className="text-2xl font-bold">Letture</h1>
      <p className="text-muted mt-1">Un testo scritto per te, poi qualche domanda per vedere se l'hai capito.</p>

      {failed && (
        <p role="alert" className="mt-4 rounded-2xl bg-bad-soft text-bad-ink p-3.5 text-sm font-medium leading-snug">
          Non sono riuscito a scrivere il testo. Controlla la connessione e riprova.
        </p>
      )}

      <h2 className="text-sm font-bold text-muted mt-6 mb-2">Livello</h2>
      <div className="grid grid-cols-6 gap-1 p-1 rounded-2xl bg-ink/6" role="group" aria-label="Livello">
        {CEFR_LEVELS.map((lvl) => (
          <button
            key={lvl}
            type="button"
            aria-pressed={level === lvl}
            onClick={() => setLevel(lvl)}
            className={`relative h-11 rounded-xl font-bold cursor-pointer transition-colors ${
              level === lvl ? 'bg-surface shadow-card text-ink' : 'text-muted'
            }`}
          >
            {lvl}
            {lvl === activeLevel && <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-primary" />}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted mt-1.5">Il pallino indica il tuo livello di studio.</p>

      <h2 className="text-sm font-bold text-muted mt-6 mb-2">Argomento</h2>
      <div className="grid grid-cols-2 gap-2.5">
        {topics.map((name) => {
          const Icon = TOPIC_ICONS[name] || Dices;
          const active = topic === name;
          return (
            <button
              key={name}
              type="button"
              aria-pressed={active}
              onClick={() => setTopic(name)}
              className={`h-[4.5rem] px-3.5 rounded-2xl border-[1.5px] flex items-center gap-3 text-left font-bold leading-tight cursor-pointer transition-[transform,box-shadow] active:translate-y-[3px] active:shadow-none ${
                active
                  ? 'bg-primary border-primary text-on-primary shadow-[0_3px_0_var(--primary-deep)]'
                  : 'bg-surface border-edge text-ink shadow-[0_3px_0_var(--edge)]'
              }`}
            >
              <Icon className="w-6 h-6 shrink-0" />
              <span className="min-w-0">{name}</span>
            </button>
          );
        })}
      </div>

      <div className="fixed bottom-16 inset-x-0 z-30 pb-[env(safe-area-inset-bottom)] pointer-events-none">
        <div className="max-w-xl mx-auto px-5 pb-3 pt-6 bg-gradient-to-t from-ground via-ground to-transparent pointer-events-auto">
          <button type="button" onClick={generate} className="btn-zucca w-full text-base">
            Scrivimi il testo
          </button>
        </div>
      </div>
    </div>
  );
};
