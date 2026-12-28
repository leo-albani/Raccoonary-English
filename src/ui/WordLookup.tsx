import React, { useRef, useState } from 'react';
import { Star, Volume2, X } from 'lucide-react';
import { VocabItem, VocabOrigin, WordExplanationResult } from '../types';
import { explainWordInContext } from '../services/gemini';
import { playSound } from '../services/sound';
import { haptic } from '../services/haptics';
import { canSpeak, speak } from '../services/speech';
import { normalizeLoose } from '../engine/text';

/**
 * Tap a word in a text to see what it means, hear it and keep it.
 * Shared by the readings and the scenario dialogues.
 */

export interface KnownWord {
  word: string;
  translation: string;
  example?: string;
}

interface WordCard {
  word: string;
  loading: boolean;
  failed?: boolean;
  translation?: string;
  explanation?: string;
  example?: string;
  exampleTranslation?: string;
  full?: WordExplanationResult;
}

interface LookupOptions {
  targetLang: string;
  nativeLang: string;
  targetName: string;
  nativeName: string;
  /** Words whose meaning came with the text: no request needed for these. */
  known?: KnownWord[];
  origin: VocabOrigin;
  originDetail: string;
  onSaveVocabItem?: (item: VocabItem) => void;
}

export const cleanWord = (word: string) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').trim();

export function useWordLookup(options: LookupOptions) {
  const { targetLang, nativeLang, targetName, nativeName, known = [], origin, originDetail, onSaveVocabItem } = options;
  const [card, setCard] = useState<WordCard | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const requestRef = useRef(0);
  const speechOk = canSpeak();

  const open = async (raw: string, context: string) => {
    const word = cleanWord(raw);
    if (word.length < 2) return;
    haptic.tap();
    const hit = known.find((k) => normalizeLoose(k.word) === normalizeLoose(word));
    if (hit) {
      requestRef.current++;
      setCard({ word: hit.word, loading: false, translation: hit.translation, example: hit.example });
      return;
    }
    const request = ++requestRef.current;
    setCard({ word, loading: true });
    try {
      const sentence = context.split(/(?<=[.!?])\s+/).find((s) => s.toLowerCase().includes(word.toLowerCase())) || word;
      const info = await explainWordInContext(word, sentence.trim(), nativeName, targetName);
      if (request !== requestRef.current) return;
      setCard({
        word: info.term || word,
        loading: false,
        translation: info.translation,
        explanation: info.explanation,
        example: info.exampleSource,
        exampleTranslation: info.exampleTranslation,
        full: info,
      });
    } catch {
      if (request === requestRef.current) setCard({ word, loading: false, failed: true });
    }
  };

  const close = () => {
    requestRef.current++;
    setCard(null);
  };

  const save = () => {
    if (!card?.translation || !onSaveVocabItem) return;
    onSaveVocabItem({
      id: `vocab_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      term: card.word,
      translation: card.translation,
      sourceLang: targetLang as 'it' | 'en',
      targetLang: nativeLang as 'it' | 'en',
      synonyms: [],
      exampleSource: card.example || '',
      exampleTranslation: card.exampleTranslation || '',
      ...(card.explanation ? { usageNote: card.explanation } : {}),
      ...(card.full?.tipoVerbo ? { tipoVerbo: card.full.tipoVerbo } : {}),
      ...(card.full?.formaBase ? { formaBase: card.full.formaBase } : {}),
      ...(card.full?.formeVerbali ? { formeVerbali: card.full.formeVerbali } : {}),
      origin,
      originDetail,
      createdAt: Date.now(),
      lastReviewedAt: null,
      box: 1,
      nextReviewAt: Date.now(),
      correctStreak: 0,
      wrongCount: 0,
    });
    playSound('acorn');
    setSaved((prev) => new Set(prev).add(normalizeLoose(card.word)));
  };

  const isSaved = card ? saved.has(normalizeLoose(card.word)) : false;

  const panel = card ? (
    <div className="bg-surface rounded-[20px] border border-edge shadow-float p-4 animate-rise" role="status">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <p className="font-word text-2xl font-semibold leading-tight" lang={targetLang}>
            {card.word}
          </p>
          {card.loading ? (
            <p className="text-muted mt-1 flex items-center gap-2">
              <span className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              Cerco il significato…
            </p>
          ) : card.failed ? (
            <p className="text-bad-ink mt-1">Non sono riuscito a trovare il significato. Riprova tra poco.</p>
          ) : (
            <>
              <p className="text-lg font-bold mt-0.5">{card.translation}</p>
              {card.explanation && <p className="text-sm text-muted mt-1 leading-snug">{card.explanation}</p>}
              {card.example && (
                <p className="text-sm font-word italic text-muted mt-1 leading-snug" lang={targetLang}>
                  {card.example}
                </p>
              )}
            </>
          )}
        </div>
        <button
          type="button"
          onClick={close}
          className="shrink-0 w-9 h-9 rounded-full bg-ink/6 flex items-center justify-center cursor-pointer"
          aria-label="Chiudi"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
      {!card.loading && !card.failed && (
        <div className="flex items-center gap-2 mt-3">
          {speechOk && (
            <button
              type="button"
              onClick={() => speak(card.word, targetLang)}
              className="w-11 h-11 rounded-full bg-primary/10 text-primary flex items-center justify-center cursor-pointer"
              aria-label="Ascolta la parola"
            >
              <Volume2 className="w-5 h-5" />
            </button>
          )}
          {onSaveVocabItem && (
            <button
              type="button"
              onClick={save}
              disabled={isSaved}
              className={`flex-1 h-11 rounded-full flex items-center justify-center gap-2 text-sm font-bold cursor-pointer ${
                isSaved ? 'bg-reward text-on-reward' : 'bg-primary text-on-primary'
              }`}
            >
              <Star className="w-4 h-4" fill={isSaved ? 'currentColor' : 'none'} />
              {isSaved ? 'Nella tana' : 'Salva nella tana'}
            </button>
          )}
        </div>
      )}
    </div>
  ) : null;

  return { card, open, close, panel };
}

/** A sentence whose words can be tapped one by one. */
export const TapText: React.FC<{ text: string; active?: string | null; onWord: (word: string, context: string) => void }> = ({
  text,
  active,
  onWord,
}) => (
  <>
    {text.split(/\s+/).map((word, i) => (
      <React.Fragment key={i}>
        <span
          role="button"
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation();
            onWord(word, text);
          }}
          onKeyDown={(e) => e.key === 'Enter' && onWord(word, text)}
          className={`cursor-pointer rounded-md underline-offset-4 decoration-primary/40 active:bg-primary/20 ${
            active && normalizeLoose(active) === normalizeLoose(cleanWord(word)) ? 'bg-reward-soft text-reward-ink underline' : ''
          }`}
        >
          {word}
        </span>{' '}
      </React.Fragment>
    ))}
  </>
);
