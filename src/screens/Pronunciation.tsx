import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MinimalPairs } from './MinimalPairs';
import { Lightbulb, Mic, Play, RotateCcw, Square, Turtle, Volume2, X } from 'lucide-react';
import { Mascot } from '../mascot/Mascot';
import { UserProfile, VocabItem } from '../types';
import { NATIVE_LANGUAGES, TARGET_LANGUAGES } from '../data/languages';
import { playSound, setAudioSession } from '../services/sound';
import { assessPronunciation, fetchPronunciationPack, PronunciationAssessment, PronunciationInfo } from '../services/reviewApi';
import { canRecord, canSpeak, prepareRecording, speak, stopSpeaking } from '../services/speech';
import { viewOf } from '../engine/distractors';
import { shuffle } from '../engine/text';
import { TailProgress } from '../ui/TailRings';

interface PronunciationProps {
  userProfile: UserProfile;
  vocabItems: VocabItem[];
  onSessionComplete: (acornsEarned: number) => void;
  onBack: () => void;
  /** Lets the screen keep the phonetics it fetched on the word, so they are asked for only once. */
  onSaveVocabItem?: (item: VocabItem) => void;
  t?: (key: string, params?: Record<string, string | number>) => string;
}

// Default fallback items per target language if user's tana is sparse
const FALLBACK_VOCAB: Record<string, { term: string; translation: string; example: string }[]> = {
  en: [
    { term: 'Acknowledge', translation: 'Riconoscere / Confermare', example: 'She acknowledged her mistake gracefully.' },
    { term: 'Atmosphere', translation: 'Atmosfera', example: 'The cozy cafe had a warm atmosphere.' },
    { term: 'Pronunciation', translation: 'Pronuncia', example: 'Clear pronunciation helps in conversation.' },
    { term: 'Perseverance', translation: 'Perseveranza', example: 'Perseverance is key to learning a new language.' },
    { term: 'Curiosity', translation: 'Curiosità', example: 'His curiosity led him to explore the forest.' },
    { term: 'Opportunity', translation: 'Opportunità', example: 'Every challenge is an opportunity to grow.' },
    { term: 'Fluency', translation: 'Fluidità', example: 'Daily practice builds natural fluency.' },
    { term: 'Vocabulary', translation: 'Vocabolario', example: 'Building vocabulary enriches your expression.' },
    { term: 'Adventure', translation: 'Avventura', example: 'Learning a language is an exciting adventure.' },
    { term: 'Raccoon', translation: 'Procione', example: 'The clever raccoon opened the satchel.' },
  ],
  es: [
    { term: 'Agradecimiento', translation: 'Ringraziamento / Riconoscenza', example: 'Expresó su agradecimiento a todos.' },
    { term: 'Pronunciación', translation: 'Pronuncia', example: 'La buena pronunciación requiere práctica.' },
    { term: 'Perseverancia', translation: 'Perseveranza', example: 'La perseverancia trae buenos resultados.' },
    { term: 'Curiosidad', translation: 'Curiosità', example: 'La curiosidad es el motor del aprendizaje.' },
    { term: 'Oportunidad', translation: 'Opportunità', example: 'Aprovecha cada oportunidad para hablar.' },
    { term: 'Fluidez', translation: 'Fluidità', example: 'Poco a poco ganarás fluidez.' },
    { term: 'Vocabulario', translation: 'Vocabolario', example: 'Su vocabulario se amplía cada día.' },
    { term: 'Aventura', translation: 'Avventura', example: 'Un nuevo idioma es una gran aventura.' },
    { term: 'Naturaleza', translation: 'Natura', example: 'Caminar por la naturaleza relaja la mente.' },
    { term: 'Mariposa', translation: 'Farfalla', example: 'La mariposa vuela entre las flores.' },
  ],
  fr: [
    { term: 'Reconnaissance', translation: 'Riconoscimento', example: 'Il a exprimé sa reconnaissance.' },
    { term: 'Prononciation', translation: 'Pronuncia', example: 'Une bonne prononciation s’acquiert avec le temps.' },
    { term: 'Persevérance', translation: 'Perseveranza', example: 'La persévérance porte ses fruits.' },
    { term: 'Curiosité', translation: 'Curiosità', example: 'La curiosité pousse à découvrir de nouveaux mots.' },
    { term: 'Opportunité', translation: 'Opportunità', example: 'Chaque conversation est une opportunité.' },
    { term: 'Fluidité', translation: 'Fluidità', example: 'Vous gagnerez en fluidité progressivement.' },
    { term: 'Vocabulaire', translation: 'Vocabolario', example: 'Enrichissez votre vocabulaire au quotidien.' },
    { term: 'Aventure', translation: 'Avventura', example: 'Apprendre une langue est une belle aventure.' },
    { term: 'Mélodie', translation: 'Melodia', example: 'La mélodie de la langue française est douce.' },
    { term: 'Papillon', translation: 'Farfalla', example: 'Le papillon se pose doucement sur la feuille.' },
  ],
  de: [
    { term: 'Aussprache', translation: 'Pronuncia', example: 'Eine deutliche Aussprache hilft beim Verstehen.' },
    { term: 'Neugierde', translation: 'Curiosità', example: 'Neugierde treibt das Sprachenlernen an.' },
    { term: 'Gelegenheit', translation: 'Opportunità', example: 'Nutze jede Gelegenheit zum Sprechen.' },
    { term: 'Wortschatz', translation: 'Vocabolario', example: 'Ein großer Wortschatz ist sehr nützlich.' },
    { term: 'Abenteuer', translation: 'Avventura', example: 'Ein neues Sprachabenteuer beginnt heute.' },
    { term: 'Durchhaltevermögen', translation: 'Perseveranza', example: 'Durchhaltevermögen führt zum Ziel.' },
    { term: 'Natur', translation: 'Natura', example: 'Der Wald ist voller Leben im Frühling.' },
    { term: 'Erfahrung', translation: 'Esperienza', example: 'Jede Übung bringt wertvolle Erfahrung.' },
    { term: 'Zusammenarbeit', translation: 'Collaborazione', example: 'Gute Zusammenarbeit bringt Erfolg.' },
    { term: 'Schmetterling', translation: 'Farfalla', example: 'Der Schmetterling fliegt über die Wiese.' },
  ],
};

interface PracticeItem {
  id: string;
  term: string;
  translation: string;
  example: string;
  /** Present when the word comes from the learner's den (and can be updated). */
  source?: VocabItem;
}

type Step = 'ready' | 'recording' | 'analysing' | 'result' | 'silent' | 'manual';

const SESSION_SIZE = 10;
const PASS_SCORE = 75;
const ACORNS_PER_PASS = 4;

function scoreLabel(score: number): string {
  if (score >= 90) return 'Quasi da madrelingua';
  if (score >= PASS_SCORE) return 'Chiaro, con un po\u2019 di accento';
  if (score >= 50) return 'Si capisce, ma alcuni suoni sono sbagliati';
  return 'Difficile da capire: riproviamo';
}

function scoreTone(score: number): { panel: string; number: string } {
  if (score >= PASS_SCORE) return { panel: 'bg-ok-soft', number: 'text-ok-ink' };
  if (score >= 50) return { panel: 'bg-reward-soft', number: 'text-reward-ink' };
  return { panel: 'bg-bad-soft', number: 'text-bad-ink' };
}

export const Pronunciation: React.FC<PronunciationProps> = ({
  userProfile,
  vocabItems,
  onSessionComplete,
  onBack,
  onSaveVocabItem,
}) => {
  const targetLang = userProfile.activeProfileId || 'en';
  const nativeLang = userProfile.nativeLanguage || 'it';
  const foreignName = (TARGET_LANGUAGES.find((l) => l.code === targetLang)?.name || 'inglese').toLowerCase();
  const nativeName = (NATIVE_LANGUAGES.find((l) => l.code === nativeLang)?.name || 'italiano').toLowerCase();
  const micOk = useMemo(() => canRecord(), []);
  const speechOk = useMemo(() => canSpeak(), []);

  // Ten words: the learner's own first (weakest boxes first), topped up with a starter list.
  const [pool] = useState<PracticeItem[]>(() => {
    const own = shuffle<VocabItem>(vocabItems)
      .sort((a, b) => a.box - b.box)
      .slice(0, SESSION_SIZE)
      .map((item) => {
        const view = viewOf(item, nativeLang);
        return { id: item.id, term: view.foreign, translation: view.native, example: view.exampleForeign, source: item };
      });
    const extra = shuffle(FALLBACK_VOCAB[targetLang] || FALLBACK_VOCAB.en)
      .slice(0, Math.max(0, SESSION_SIZE - own.length))
      .map((fb, i) => ({ id: `starter_${i}`, term: fb.term, translation: fb.translation, example: fb.example }));
    return shuffle([...own, ...extra]);
  });

  const [index, setIndex] = useState(0);
  const [sentenceMode, setSentenceMode] = useState(false);
  const [pairs, setPairs] = useState(false);
  const [step, setStep] = useState<Step>('ready');
  const [info, setInfo] = useState<Record<string, PronunciationInfo>>(() => {
    const known: Record<string, PronunciationInfo> = {};
    vocabItems.forEach((v) => {
      if (v.ipa || v.pronunciationTip) known[v.id] = { ipa: v.ipa || '', tip: v.pronunciationTip || '' };
    });
    return known;
  });
  const [assessment, setAssessment] = useState<PronunciationAssessment | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [micDenied, setMicDenied] = useState(false);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [finished, setFinished] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const attemptRef = useRef(0);

  const current = pool[index];
  const practiceText = current ? (sentenceMode && current.example ? current.example : current.term) : '';

  // Phonetics and a tip for every word, in one request; saved on the word for next time.
  useEffect(() => {
    const missing = pool.filter((p) => !info[p.id]);
    if (!missing.length) return;
    let alive = true;
    fetchPronunciationPack(
      missing.map((p) => ({ id: p.id, term: p.term })),
      foreignName,
      nativeName
    ).then((pack) => {
      if (!alive || !Object.keys(pack).length) return;
      setInfo((prev) => ({ ...prev, ...pack }));
      if (onSaveVocabItem) {
        pool.forEach((p) => {
          const got = pack[p.id];
          if (p.source && got && (got.ipa || got.tip)) {
            onSaveVocabItem({
              ...p.source,
              ...(got.ipa ? { ipa: got.ipa } : {}),
              ...(got.tip ? { pronunciationTip: got.tip } : {}),
            });
          }
        });
      }
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      stopSpeaking();
      if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
      const rec = recorderRef.current;
      if (rec && rec.state !== 'inactive') rec.stop();
    },
    []
  );

  useEffect(
    () => () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    },
    [audioUrl]
  );

  const resetAttempt = () => {
    attemptRef.current += 1;
    setAssessment(null);
    setAudioUrl(null);
    setStep('ready');
  };

  const listen = (rate?: number) => speak(practiceText, targetLang, { rate });

  const startRecording = async () => {
    if (!micOk || step === 'recording' || step === 'analysing') return;
    stopSpeaking();
    resetAttempt();
    const attempt = attemptRef.current;
    try {
      setAudioSession('auto');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      });
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        if (attempt !== attemptRef.current) return;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        setAudioUrl(URL.createObjectURL(blob));
        setStep('analysing');

        const prepared = await prepareRecording(blob);
        if (attempt !== attemptRef.current) return;
        if (prepared && prepared.peak < 0.02) {
          setStep('silent');
          return;
        }
        const result = prepared ? await assessPronunciation(prepared.wavBase64, practiceText, foreignName, nativeName) : null;
        if (attempt !== attemptRef.current) return;
        if (!result) {
          // No verdict available (offline or service down): compare by ear, as before.
          setStep('manual');
          return;
        }
        if (!result.audible) {
          setStep('silent');
          return;
        }
        setAssessment(result);
        setStep('result');
        playSound(result.score >= PASS_SCORE ? 'correct' : 'review');
        setScores((prev) => ({ ...prev, [current.id]: Math.max(prev[current.id] ?? 0, result.score) }));
      };
      recorder.start();
      setMicDenied(false);
      setStep('recording');
      // Nobody needs more than this for a word or a short sentence.
      stopTimerRef.current = setTimeout(stopRecording, sentenceMode ? 12000 : 6000);
    } catch {
      setMicDenied(true);
      setStep('ready');
    }
  };

  const stopRecording = () => {
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') rec.stop();
  };

  const next = (manualScore?: number) => {
    stopSpeaking();
    const finalScores = manualScore === undefined ? scores : { ...scores, [current.id]: Math.max(scores[current.id] ?? 0, manualScore) };
    if (manualScore !== undefined) {
      setScores(finalScores);
      playSound(manualScore >= PASS_SCORE ? 'correct' : 'review');
    }
    if (index + 1 < pool.length) {
      setIndex(index + 1);
      resetAttempt();
    } else {
      const passed = (Object.values(finalScores) as number[]).filter((s) => s >= PASS_SCORE).length;
      setFinished(true);
      playSound('sessionComplete');
      onSessionComplete(passed * ACORNS_PER_PASS);
    }
  };

  const restart = () => {
    setIndex(0);
    setScores({});
    setFinished(false);
    resetAttempt();
  };

  /* ---------- Summary ---------- */

  if (finished) {
    const passed = (Object.values(scores) as number[]).filter((s) => s >= PASS_SCORE).length;
    const toRedo = pool.filter((p) => (scores[p.id] ?? 0) < PASS_SCORE);
    return (
      <div className="max-w-xl mx-auto pb-10">
        <header className="bg-tela text-[#1c2740] rounded-b-[28px] px-5 pb-6 pt-[max(env(safe-area-inset-top),1.25rem)] text-center">
          <Mascot pose="happy" size={150} variant="blend" className="mx-auto" />
          <h1 className="text-[1.75rem] leading-tight font-bold mt-1">Sessione finita</h1>
          <p className="opacity-75 mt-1">
            {passed} su {pool.length} dette bene, {passed * ACORNS_PER_PASS} ghiande in più.
          </p>
        </header>
        <div className="px-5 mt-6 space-y-6">
          {toRedo.length > 0 && (
            <section>
              <h2 className="text-lg font-bold mb-2">Da riprovare</h2>
              <ul className="bg-surface rounded-[20px] border border-edge divide-y divide-edge overflow-hidden shadow-card">
                {toRedo.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="flex-1 min-w-0">
                      <span className="block font-word text-lg font-semibold leading-tight">{p.term}</span>
                      {info[p.id]?.ipa && <span className="block text-sm text-muted">{info[p.id].ipa}</span>}
                    </span>
                    {speechOk && (
                      <button
                        type="button"
                        onClick={() => speak(p.term, targetLang)}
                        className="shrink-0 w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center cursor-pointer"
                        aria-label={`Ascolta ${p.term}`}
                      >
                        <Volume2 className="w-5 h-5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="space-y-2.5">
            <button type="button" onClick={restart} className="btn-zucca w-full text-base">
              Rifai le stesse parole
            </button>
            <button type="button" onClick={onBack} className="btn-secondary w-full text-base">
              Torna a oggi
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!current) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-4 px-6 text-center">
        <Mascot pose="thinking" size={110} />
        <p className="font-bold">Non ci sono parole da pronunciare.</p>
        <button type="button" onClick={onBack} className="btn-secondary">
          Torna a oggi
        </button>
      </div>
    );
  }

  const details = info[current.id];
  const tone = assessment ? scoreTone(assessment.score) : null;
  if (pairs) return <MinimalPairs onClose={() => setPairs(false)} onSessionComplete={onSessionComplete} />;

  const wordSize = practiceText.length <= 14 ? 'text-[2.5rem]' : practiceText.length <= 32 ? 'text-3xl' : 'text-2xl';

  return (
    <div className="max-w-xl mx-auto min-h-dvh flex flex-col px-5 pt-[max(env(safe-area-inset-top),0.75rem)] pb-[max(env(safe-area-inset-bottom),1.25rem)]">
      <div className="flex items-center gap-3 h-12">
        <button
          type="button"
          onClick={onBack}
          className="shrink-0 w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-muted hover:text-ink cursor-pointer"
          aria-label="Esci dalla pronuncia"
        >
          <X className="w-6 h-6" />
        </button>
        <TailProgress value={index / pool.length} className="flex-1" label="Avanzamento della sessione" />
        <span className="shrink-0 text-sm font-bold tabular-nums text-muted">
          {index + 1}/{pool.length}
        </span>
      </div>

      {/* Word or sentence, or the ear-training game */}
      <div className={`grid ${targetLang === 'en' ? 'grid-cols-3' : 'grid-cols-2'} gap-1 p-1 rounded-2xl bg-ink/6 mt-3`} role="tablist" aria-label="Cosa pronunciare">
        {[
          { sentence: false, label: 'Parola' },
          { sentence: true, label: 'Frase' },
        ].map(({ sentence, label }) => (
          <button
            key={label}
            type="button"
            role="tab"
            aria-selected={sentenceMode === sentence}
            disabled={sentence && !current.example}
            onClick={() => {
              setSentenceMode(sentence);
              resetAttempt();
            }}
            className={`h-10 rounded-xl text-sm font-bold cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              sentenceMode === sentence ? 'bg-surface shadow-card text-ink' : 'text-muted'
            }`}
          >
            {label}
          </button>
        ))}
        {targetLang === 'en' && (
          <button
            type="button"
            role="tab"
            aria-selected={false}
            onClick={() => {
              stopSpeaking();
              setPairs(true);
            }}
            className="h-11 rounded-xl font-bold cursor-pointer text-muted"
          >
            Coppie
          </button>
        )}
      </div>

      <div key={`${current.id}_${sentenceMode}`} className="pt-6 animate-fade-in">
        <p className={`font-word font-semibold leading-[1.15] text-pretty break-words ${wordSize}`} lang={targetLang}>
          {practiceText}
        </p>
        {!sentenceMode && details?.ipa && <p className="text-xl text-muted mt-1.5">{details.ipa}</p>}
        <p className="text-muted mt-1.5">{sentenceMode && current.example ? `${current.term}: ${current.translation}` : current.translation}</p>

        {speechOk && (
          <div className="flex items-center gap-2.5 mt-5">
            <button type="button" onClick={() => listen()} className="btn-secondary flex-1 gap-2 text-sm">
              <Volume2 className="w-5 h-5" />
              Ascolta
            </button>
            <button type="button" onClick={() => listen(0.6)} className="btn-secondary flex-1 gap-2 text-sm">
              <Turtle className="w-5 h-5" />
              Lento
            </button>
          </div>
        )}

        {details?.tip && step !== 'result' && (
          <p className="flex gap-2.5 mt-5 text-sm leading-snug bg-reward-soft text-ink rounded-2xl p-3.5">
            <Lightbulb className="w-5 h-5 shrink-0 text-reward-ink" />
            <span>{details.tip}</span>
          </p>
        )}
      </div>

      {/* Verdict */}
      <div className="flex-1 flex flex-col justify-end py-4 min-h-4">
        {step === 'result' && assessment && tone && (
          <div role="status" className={`rounded-2xl p-4 animate-rise ${tone.panel}`}>
            <div className="flex items-center gap-4">
              <p className={`text-5xl font-bold tabular-nums leading-none ${tone.number}`}>{assessment.score}</p>
              <p className="font-bold leading-snug text-ink">{scoreLabel(assessment.score)}</p>
            </div>
            {assessment.words.length > 0 && (
              <ul className="flex flex-wrap gap-1.5 mt-3">
                {assessment.words.map((w, i) => (
                  <li
                    key={`${w.word}_${i}`}
                    className={`px-2.5 py-1 rounded-lg font-word font-semibold ${
                      w.ok ? 'bg-surface/70 text-ink' : 'bg-bad text-white'
                    }`}
                  >
                    {w.word}
                  </li>
                ))}
              </ul>
            )}
            {assessment.words.some((w) => !w.ok && w.note) && (
              <ul className="mt-2.5 space-y-1 text-sm text-ink">
                {assessment.words
                  .filter((w) => !w.ok && w.note)
                  .map((w, i) => (
                    <li key={`${w.word}_note_${i}`}>
                      <span className="font-word font-semibold">{w.word}</span>: {w.note}
                    </li>
                  ))}
              </ul>
            )}
            {assessment.heard && (
              <p className="text-sm text-muted mt-2.5">
                Ho sentito: <span className="font-word italic">{assessment.heard}</span>
              </p>
            )}
            {assessment.tip && <p className="text-sm text-ink mt-1.5">{assessment.tip}</p>}
          </div>
        )}

        {step === 'silent' && (
          <div role="status" className="rounded-2xl p-4 bg-reward-soft text-ink animate-rise">
            <p className="font-bold">Non ho sentito niente</p>
            <p className="text-sm mt-1">Avvicina il telefono alla bocca e riprova. Se il microfono è bloccato, controlla i permessi del browser.</p>
          </div>
        )}

        {step === 'manual' && (
          <div role="status" className="rounded-2xl p-4 bg-surface border border-edge animate-rise">
            <p className="font-bold">Adesso non riesco a darti il voto</p>
            <p className="text-sm text-muted mt-1">Il servizio che ascolta la registrazione non risponde. Confrontati a orecchio con il modello e decidi tu.</p>
          </div>
        )}

        {step === 'analysing' && (
          <div role="status" className="rounded-2xl p-4 bg-surface border border-edge flex items-center gap-3">
            <span className="w-5 h-5 border-[3px] border-primary border-t-transparent rounded-full animate-spin" />
            <p className="font-bold">Ascolto la registrazione…</p>
          </div>
        )}

        {micDenied && (
          <p role="alert" className="rounded-2xl p-4 bg-bad-soft text-bad-ink text-sm font-medium">
            Il microfono è bloccato. Consenti l'accesso al microfono dalle impostazioni del browser e riprova.
          </p>
        )}
      </div>

      {audioUrl && <audio ref={audioRef} src={audioUrl} className="hidden" />}

      {/* Actions */}
      {step === 'result' || step === 'manual' || step === 'silent' ? (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2.5">
            {audioUrl && (
              <button type="button" onClick={() => audioRef.current?.play().catch(() => {})} className="btn-secondary flex-1 gap-2 text-sm">
                <Play className="w-5 h-5" />
                Riascoltati
              </button>
            )}
            <button type="button" onClick={startRecording} className="btn-secondary flex-1 gap-2 text-sm">
              <RotateCcw className="w-5 h-5" />
              Riprova
            </button>
          </div>
          {step === 'manual' ? (
            <div className="flex items-center gap-2.5">
              <button type="button" onClick={() => next(40)} className="btn-secondary flex-1 text-sm">
                Da rifare
              </button>
              <button type="button" onClick={() => next(80)} className="btn-zucca flex-1 text-base">
                L'ho detta bene
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => next()} className="btn-zucca w-full text-base">
              {index + 1 < pool.length ? 'Avanti' : 'Finisci'}
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2.5">
          {micOk ? (
            <button
              type="button"
              onClick={step === 'recording' ? stopRecording : startRecording}
              disabled={step === 'analysing'}
              className={`w-20 h-20 rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-95 disabled:opacity-40 ${
                step === 'recording' ? 'bg-bad text-white mic-live' : 'bg-primary text-on-primary shadow-[0_4px_0_var(--primary-deep)]'
              }`}
              aria-label={step === 'recording' ? 'Ferma la registrazione' : 'Registra la tua voce'}
            >
              {step === 'recording' ? <Square className="w-7 h-7" fill="currentColor" /> : <Mic className="w-9 h-9" />}
            </button>
          ) : (
            <p className="text-sm text-muted text-center">Questo browser non permette di registrare. Puoi comunque ascoltare il modello.</p>
          )}
          <p className="text-sm font-bold text-muted h-5">
            {step === 'recording' ? 'Ti ascolto. Tocca quando hai finito' : micOk ? 'Tocca e dillo ad alta voce' : ''}
          </p>
          <button type="button" onClick={() => next()} className="text-sm font-bold text-muted h-10 px-4 cursor-pointer">
            Salta
          </button>
        </div>
      )}
    </div>
  );
};
