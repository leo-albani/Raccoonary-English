import React, { useState, useEffect, useRef } from 'react';
import { ArrowLeftRight, Star, Volume2, X } from 'lucide-react';
import { PhraseDeepDiveResult, TranslationResult, VocabItem, WordDeepDiveResult } from '../types';
import { getPhraseDeepDive, getWordDeepDive, translateText } from '../services/gemini';
import { Mascot } from '../mascot/Mascot';
import { VerbFormsTable } from './VerbFormsTable';

interface TranslatorProps {
  vocabItems: VocabItem[];
  onAddVocabItem: (item: VocabItem) => void;
  onDeleteItem: (itemId: string) => void;
  nativeLang?: string;
  targetLang?: string;
  nativeName?: string;
  targetName?: string;
  t?: (key: string, params?: Record<string, string | number>) => string;
}

export const Translator: React.FC<TranslatorProps> = ({
  vocabItems,
  onAddVocabItem,
  onDeleteItem,
  nativeLang = 'it',
  targetLang = 'en',
  nativeName = 'Italiano',
  targetName = 'Inglese',
  t,
}) => {
  const [query, setQuery] = useState('');
  const [directionMode, setDirectionMode] = useState<'auto' | 'it-en' | 'en-it'>('auto');
  const [isTranslating, setIsTranslating] = useState(false);
  const [currentResult, setCurrentResult] = useState<TranslationResult | null>(null);
  const [translationError, setTranslationError] = useState<string | null>(null);
  const [searchedText, setSearchedText] = useState('');
  const [hasSpeech, setHasSpeech] = useState(false);

  // Recent queries stored locally for convenience
  const [recentQueries, setRecentQueries] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('raccoonary_recent_queries');
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });

  // Deep Dive Modal state for words
  const [selectedWord, setSelectedWord] = useState<string | null>(null);
  const [isLoadingDeepDive, setIsLoadingDeepDive] = useState(false);
  const [deepDiveData, setDeepDiveData] = useState<WordDeepDiveResult | null>(null);

  // Deep Dive Modal state for full phrase
  const [selectedPhrase, setSelectedPhrase] = useState<string | null>(null);
  const [isLoadingPhraseDeepDive, setIsLoadingPhraseDeepDive] = useState(false);
  const [phraseDeepDiveData, setPhraseDeepDiveData] = useState<PhraseDeepDiveResult | null>(null);

  // Star animation triggers
  const [animateMainStar, setAnimateMainStar] = useState(false);
  const [animateWordStar, setAnimateWordStar] = useState(false);

  // Speech synthesis capability check
  useEffect(() => {
    setHasSpeech(typeof window !== 'undefined' && 'speechSynthesis' in window);
  }, []);

  const speakText = (text: string, lang: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (!text || !text.trim()) return;

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text.trim());
      utterance.lang = lang; // 'en-US' or 'it-IT'
      utterance.rate = 0.95;
      window.speechSynthesis.speak(utterance);
    } catch (e) {
      console.error('Speech synthesis error:', e);
    }
  };

  const saveQueryToHistory = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    const updated = [trimmed, ...recentQueries.filter((item) => item.toLowerCase() !== trimmed.toLowerCase())].slice(0, 8);
    setRecentQueries(updated);
    try {
      localStorage.setItem('raccoonary_recent_queries', JSON.stringify(updated));
    } catch (e) {}
  };

  const handleSearchSubmit = async (textToTranslate: string) => {
    const cleanText = textToTranslate.trim();
    if (!cleanText) {
      setCurrentResult(null);
      setTranslationError(null);
      return;
    }

    setIsTranslating(true);
    setCurrentResult(null);
    setTranslationError(null);
    setPhraseDeepDiveData(null);
    setSearchedText(cleanText);
    saveQueryToHistory(cleanText);

    try {
      const res = await translateText(cleanText, nativeLang, targetLang, nativeName, targetName);
      setCurrentResult(res);
    } catch (err) {
      console.error(err);
      setTranslationError('Non sono riuscito a tradurre in questo momento.');
    } finally {
      setIsTranslating(false);
    }
  };

  const handleSwapDirection = () => {
    if (directionMode === 'auto') {
      const isCurrentIt = currentResult?.lingua_origine === 'it' || /[àèéìòù]/i.test(query);
      setDirectionMode(isCurrentIt ? 'en-it' : 'it-en');
    } else if (directionMode === 'it-en') {
      setDirectionMode('en-it');
    } else {
      setDirectionMode('it-en');
    }

    // If we have output and query, swap query text with output
    if (currentResult?.traduzione_principale) {
      const prevOutput = currentResult.traduzione_principale;
      setQuery(prevOutput);
    }
  };

  const handleWordClick = async (word: string) => {
    const cleanWord = word.trim();
    if (!cleanWord) return;

    setSelectedWord(cleanWord);
    setIsLoadingDeepDive(true);
    setDeepDiveData(null);

    try {
      const deepDive = await getWordDeepDive(cleanWord, searchedText);
      setDeepDiveData(deepDive);
    } catch (err) {
      console.error(err);
      setDeepDiveData({
        definizione: `Termine in contesto: ${cleanWord}`,
        nota_uso: 'Utilizzato nella frase cercata.',
        esempi: [{ en: `Example with ${cleanWord}`, it: `Esempio con ${cleanWord}` }],
      });
    } finally {
      setIsLoadingDeepDive(false);
    }
  };

  const handlePhraseDeepDiveClick = async () => {
    if (!searchedText) return;
    setSelectedPhrase(searchedText);
    setIsLoadingPhraseDeepDive(true);
    setPhraseDeepDiveData(null);

    try {
      const res = await getPhraseDeepDive(searchedText);
      setPhraseDeepDiveData(res);

      if (savedMainItem) {
        const enrichedItem: VocabItem = {
          ...savedMainItem,
          usageNote: res.quando_si_usa,
          exampleSource: res.esempi?.[0]?.en || savedMainItem.exampleSource || '',
          exampleTranslation: res.esempi?.[0]?.it || savedMainItem.exampleTranslation || '',
        };
        onAddVocabItem(enrichedItem);
      }
    } catch (err) {
      console.error(err);
      setPhraseDeepDiveData({
        tipo: 'idiomatico',
        quando_si_usa: `Espressione "${searchedText}": utilizzata in contesti colloquiali o quotidiani.`,
        esempi: [{ en: searchedText, it: currentResult?.traduzione_principale || '' }],
      });
    } finally {
      setIsLoadingPhraseDeepDive(false);
    }
  };

  // Check if main search result is saved in tana
  const savedMainItem = currentResult
    ? vocabItems.find((i) => i.term.toLowerCase() === searchedText.toLowerCase())
    : undefined;

  const toggleMainStar = () => {
    setAnimateMainStar(true);
    setTimeout(() => setAnimateMainStar(false), 300);

    if (savedMainItem) {
      onDeleteItem(savedMainItem.id);
    } else if (currentResult && searchedText) {
      const newItemId = `trans_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const newVocabItem: VocabItem = {
        id: newItemId,
        term: searchedText,
        translation: currentResult.traduzione_principale,
        sourceLang: currentResult.lingua_origine,
        targetLang: currentResult.lingua_origine === 'it' ? 'en' : 'it',
        synonyms: currentResult.alternative || [],
        exampleSource: phraseDeepDiveData?.esempi?.[0]?.en || '',
        exampleTranslation: phraseDeepDiveData?.esempi?.[0]?.it || '',
        usageNote: phraseDeepDiveData?.quando_si_usa || '',
        origin: 'translator_search',
        originDetail: 'Ricerca Traduttore',
        createdAt: Date.now(),
        lastReviewedAt: null,
        box: 1,
        nextReviewAt: Date.now(),
        correctStreak: 0,
        wrongCount: 0,
      };
      onAddVocabItem(newVocabItem);
    }
  };

  // Check if currently selected word deep dive is saved in tana
  const savedWordItem = selectedWord
    ? vocabItems.find((i) => i.term.toLowerCase() === selectedWord.toLowerCase())
    : undefined;

  const toggleWordStar = () => {
    setAnimateWordStar(true);
    setTimeout(() => setAnimateWordStar(false), 300);

    if (savedWordItem) {
      onDeleteItem(savedWordItem.id);
    } else if (selectedWord) {
      const wordItemId = `lookup_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const wordVocabItem: VocabItem = {
        id: wordItemId,
        term: selectedWord,
        translation: deepDiveData?.definizione || currentResult?.traduzione_principale || 'Approfondimento',
        sourceLang: 'en',
        targetLang: 'it',
        synonyms: [],
        exampleSource: deepDiveData?.esempi?.[0]?.en || '',
        exampleTranslation: deepDiveData?.esempi?.[0]?.it || '',
        tipoVerbo: deepDiveData?.tipoVerbo || null,
        formaBase: deepDiveData?.formaBase || null,
        formeVerbali: deepDiveData?.formeVerbali || null,
        origin: 'translator_lookup',
        originDetail: searchedText,
        createdAt: Date.now(),
        lastReviewedAt: null,
        box: 1,
        nextReviewAt: Date.now(),
        correctStreak: 0,
        wrongCount: 0,
      };
      onAddVocabItem(wordVocabItem);
    }
  };

  // Language display logic for input & output panels
  const nativeCodeUpper = (nativeLang || 'it').toUpperCase();
  const targetCodeUpper = (targetLang || 'en').toUpperCase();
  const nativeLabel = `${nativeName} (${nativeCodeUpper})`;
  const targetLabel = `${targetName} (${targetCodeUpper})`;

  const detectedSourceLang = currentResult?.lingua_origine || (/[àèéìòù]/i.test(query) ? nativeLang : targetLang);
  const inputLangLabel = directionMode === 'it-en' ? nativeLabel : directionMode === 'en-it' ? targetLabel : detectedSourceLang === nativeLang ? nativeLabel : targetLabel;
  const outputLangLabel = directionMode === 'it-en' ? targetLabel : directionMode === 'en-it' ? nativeLabel : detectedSourceLang === nativeLang ? targetLabel : nativeLabel;

  const inputLangCode = (directionMode === 'it-en' || (directionMode === 'auto' && detectedSourceLang === nativeLang)) ? `${nativeLang}-${nativeCodeUpper}` : `${targetLang}-${targetCodeUpper}`;
  const outputLangCode = inputLangCode.startsWith(nativeLang) ? `${targetLang}-${targetCodeUpper}` : `${nativeLang}-${nativeCodeUpper}`;

  // Split sentence into words & whitespace for clickable tokens
  const renderClickableTokens = (text: string) => {
    // If backend returned grouped semantic units (phrasal verbs, idioms, fixed collocations)
    if (currentResult?.unita && Array.isArray(currentResult.unita) && currentResult.unita.length > 0) {
      return (
        <div className="flex flex-wrap items-center gap-1.5 py-1">
          {currentResult.unita.map((unit, idx) => {
            const clean = unit.trim();
            if (!clean) return null;
            const isMultiWord = clean.includes(' ');
            const isTokenSaved = vocabItems.some((i) => i.term.toLowerCase() === clean.toLowerCase());

            return (
              <button
                key={idx}
                type="button"
                onClick={() => handleWordClick(clean)}
                className={`inline-flex items-center gap-1.5 font-bold px-3 py-1.5 rounded-xl border shadow-xs transition-all cursor-pointer text-sm sm:text-base ${
                  isTokenSaved
                    ? 'bg-primary/20 border-primary text-primary'
                    : isMultiWord
                    ? 'bg-ground hover:bg-primary hover:text-on-primary text-ink border-primary/50 ring-1 ring-primary/30'
                    : 'bg-ground hover:bg-primary hover:text-on-primary text-ink border-line/30'
                }`}
                title={isMultiWord ? `Espressione / phrasal verb: tocca per approfondire "${clean}"` : `Tocca per approfondire "${clean}"`}
              >
                <span>{clean}</span>
                {isMultiWord && <span className="text-[10px] opacity-75 select-none font-display">🔗</span>}
                {isTokenSaved && <span className="text-xs text-primary">★</span>}
              </button>
            );
          })}
        </div>
      );
    }

    // Fallback: split on whitespace
    const tokens = text.split(/(\s+)/);
    return (
      <div className="flex flex-wrap items-center gap-1 py-1">
        {tokens.map((token, idx) => {
          if (/^\s+$/.test(token)) {
            return null;
          }
          const clean = token.replace(/[^\w'-]/g, '');
          if (!clean) return <span key={idx} className="text-ink/60">{token}</span>;

          const isTokenSaved = vocabItems.some((i) => i.term.toLowerCase() === clean.toLowerCase());

          return (
            <button
              key={idx}
              type="button"
              onClick={() => handleWordClick(clean)}
              className={`inline-flex items-center gap-1 font-bold px-2.5 py-1 rounded-xl border shadow-xs transition-all cursor-pointer text-sm sm:text-base ${
                isTokenSaved
                  ? 'bg-primary/20 border-primary text-primary'
                  : 'bg-ground hover:bg-primary hover:text-on-primary text-ink border-line/30'
              }`}
              title={`Tocca per approfondire "${clean}"`}
            >
              <span>{token}</span>
              {isTokenSaved && <span className="text-xs text-primary">★</span>}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="space-y-4 text-ink">
      {/* Direction */}
      <div className="flex items-center gap-2.5">
        <span className="flex-1 h-12 rounded-2xl bg-surface border-[1.5px] border-edge flex items-center justify-center font-bold">
          {inputLangLabel.split(' ')[0]}
        </span>
        <button
          type="button"
          onClick={handleSwapDirection}
          className="shrink-0 w-12 h-12 rounded-full bg-primary text-on-primary flex items-center justify-center cursor-pointer shadow-[0_3px_0_var(--primary-deep)] active:translate-y-[3px] active:shadow-none transition-transform"
          aria-label="Inverti le lingue"
        >
          <ArrowLeftRight className="w-5 h-5" />
        </button>
        <span className="flex-1 h-12 rounded-2xl bg-surface border-[1.5px] border-edge flex items-center justify-center font-bold">
          {outputLangLabel.split(' ')[0]}
        </span>
      </div>

      {/* What to translate: as much room as the screen allows */}
      <div className="bg-surface rounded-[24px] border-[1.5px] border-edge focus-within:border-primary transition-colors p-5 shadow-card">
        <textarea
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!e.target.value.trim()) {
              setCurrentResult(null);
              setTranslationError(null);
            }
          }}
          placeholder="Scrivi una parola o una frase"
          rows={4}
          lang={inputLangCode.slice(0, 2)}
          autoCapitalize="none"
          className="w-full min-h-[8.5rem] bg-transparent text-ink placeholder:text-ink/35 font-word font-medium text-[1.6rem] leading-snug outline-none resize-none"
        />
        <div className="flex items-center justify-between gap-2 mt-2">
          <div className="flex items-center gap-1.5">
            {hasSpeech && query.trim() && (
              <button
                type="button"
                onClick={() => speakText(query, inputLangCode)}
                className="w-11 h-11 rounded-full bg-primary/10 text-primary flex items-center justify-center cursor-pointer"
                aria-label="Ascolta il testo"
              >
                <Volume2 className="w-5 h-5" />
              </button>
            )}
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setCurrentResult(null);
                  setTranslationError(null);
                }}
                className="w-11 h-11 rounded-full bg-ink/6 text-muted flex items-center justify-center cursor-pointer"
                aria-label="Cancella il testo"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => handleSearchSubmit(query)}
            disabled={!query.trim() || isTranslating}
            className="btn-zucca px-7 text-base"
          >
            {isTranslating ? 'Traduco…' : 'Traduci'}
          </button>
        </div>
      </div>

      {/* The translation */}
      <div className="bg-primary text-on-primary rounded-[24px] p-5 min-h-[11rem] flex flex-col shadow-[0_4px_0_var(--primary-deep)]">
        {isTranslating ? (
          <div className="flex-1 flex items-center gap-3">
            <span className="w-6 h-6 border-[3px] border-current border-t-transparent rounded-full animate-spin" />
            <p className="text-lg font-bold">Traduco…</p>
          </div>
        ) : translationError ? (
          <div className="flex-1 flex flex-col justify-center gap-3">
            <p className="text-lg font-bold leading-snug">Non sono riuscito a tradurre. Controlla la connessione e riprova.</p>
            <button
              type="button"
              onClick={() => handleSearchSubmit(query)}
              className="self-start h-11 px-5 rounded-xl bg-white text-[#1c2740] font-bold cursor-pointer"
            >
              Riprova
            </button>
          </div>
        ) : currentResult ? (
          <>
            <p className="flex-1 font-word font-semibold text-[1.9rem] leading-tight text-pretty break-words animate-rise" lang={outputLangCode.slice(0, 2)}>
              {currentResult.traduzione_principale}
            </p>
            <div className="flex items-center justify-between gap-2 mt-4">
              {hasSpeech ? (
                <button
                  type="button"
                  onClick={() => speakText(currentResult.traduzione_principale, outputLangCode)}
                  className="w-11 h-11 rounded-full bg-white/20 flex items-center justify-center cursor-pointer"
                  aria-label="Ascolta la traduzione"
                >
                  <Volume2 className="w-5 h-5" />
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={toggleMainStar}
                className={`h-11 px-4 rounded-full flex items-center gap-2 font-bold cursor-pointer transition-transform ${
                  savedMainItem ? 'bg-reward text-on-reward' : 'bg-white text-[#1c2740]'
                } ${animateMainStar ? 'scale-110' : 'scale-100'}`}
              >
                <Star className="w-5 h-5" fill={savedMainItem ? 'currentColor' : 'none'} />
                {savedMainItem ? 'Nella tana' : 'Salva nella tana'}
              </button>
            </div>
          </>
        ) : (
          <p className="flex-1 font-word text-[1.6rem] leading-snug opacity-60">La traduzione appare qui</p>
        )}
      </div>

      {/* DETAILS BELOW PANELS (Word Tokens, Alternatives, Deep Dive) */}
      {currentResult && !isTranslating && (
        <div className="space-y-4 bg-surface rounded-[24px] border border-edge p-5 shadow-card">
          {/* Original Searched Phrase with Clickable Tokens */}
          <div>
            <p className="text-xs font-bold text-moss-ink mb-1 font-display">
              Frase cercata <span className="text-[11px] font-normal text-ink/60">(tocca ogni parola per approfondirla)</span>:
            </p>
            <div className="leading-relaxed py-1">{renderClickableTokens(searchedText)}</div>
          </div>

          {/* Alternative Translations */}
          {currentResult.alternative && currentResult.alternative.length > 0 && (
            <div>
              <p className="text-xs font-bold text-moss-ink mb-1.5 font-display">Alternative d'uso:</p>
              <div className="flex flex-wrap gap-2">
                {currentResult.alternative.map((alt, i) => (
                  <span
                    key={i}
                    className="bg-ground text-ink text-xs sm:text-sm font-medium px-3 py-1 rounded-full border border-line/30 shadow-xs flex items-center gap-1.5"
                  >
                    <span>{alt}</span>
                    {hasSpeech && (
                      <button
                        type="button"
                        onClick={() => speakText(alt, outputLangCode)}
                        className="text-ink/50 hover:text-primary text-xs cursor-pointer"
                        title="Ascolta alternativa"
                      >
                        🔊
                      </button>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Deep Dive Action for Full Expression */}
          <div className="pt-1">
            <button
              type="button"
              onClick={handlePhraseDeepDiveClick}
              className="inline-flex items-center gap-2 bg-ground hover:bg-moss hover:text-on-moss text-moss-ink border-2 border-line/30 text-xs sm:text-sm font-bold font-display px-4 py-2.5 rounded-xl shadow-xs transition-all cursor-pointer"
            >
              <span>💡</span>
              <span>Approfondisci questa espressione</span>
            </button>
          </div>
        </div>
      )}

      {/* Recent Search History */}
      {recentQueries.length > 0 && !currentResult && !isTranslating && (
        <div className="pt-1">
          <p className="text-xs font-bold text-moss-ink mb-2 font-display flex items-center gap-1.5">
            <span>🕒</span> Ricerche recenti nel traduttore:
          </p>
          <div className="flex flex-wrap gap-2">
            {recentQueries.map((q, idx) => {
              const isSavedInTana = vocabItems.some((i) => i.term.toLowerCase() === q.toLowerCase());
              return (
                <button
                  key={idx}
                  onClick={() => {
                    setQuery(q);
                    handleSearchSubmit(q);
                  }}
                  className="bg-ground hover:bg-surface text-ink text-xs font-semibold px-3 py-1.5 rounded-xl border border-line/30 shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <span>{q}</span>
                  {isSavedInTana && <span className="text-primary text-xs">★</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Word Deep Dive Modal / Bottom Sheet */}
      {selectedWord && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-2 sm:p-4">
          <div className="bg-surface w-full max-w-lg rounded-t-3xl sm:rounded-3xl border-2 border-line/40 p-5 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto animate-in fade-in slide-in-from-bottom-4 text-ink">
            {/* Header */}
            <div className="flex items-start justify-between border-b border-line/20 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-ground rounded-full border-2 border-line/40 p-0.5 flex items-center justify-center overflow-hidden">
                  <Mascot pose="reading" size={44} />
                </div>
                <div>
                  <span className="text-xs font-extrabold text-primary uppercase tracking-wider font-display">
                    Approfondimento Parola
                  </span>
                  <div className="flex items-center gap-2">
                    <h3 className="text-2xl font-black font-display text-ink">{selectedWord}</h3>
                    {hasSpeech && (
                      <button
                        type="button"
                        onClick={() => speakText(selectedWord, 'en-US')}
                        className="text-lg text-primary hover:scale-110 cursor-pointer transition-all"
                        title="Ascolta pronuncia parola"
                      >
                        🔊
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <button
                onClick={() => setSelectedWord(null)}
                className="text-ink/50 hover:text-ink text-xl font-bold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Content Loading */}
            {isLoadingDeepDive ? (
              <div className="flex items-center justify-center py-8 gap-3">
                <div className="w-6 h-6 border-3 border-primary border-t-transparent rounded-full animate-spin" />
                <span className="text-sm font-bold text-ink font-display">
                  Caricamento definizione ed esempi...
                </span>
              </div>
            ) : deepDiveData ? (
              <div className="space-y-4">
                {/* Base Form Info Row (if conjugated/inflected form) */}
                {deepDiveData.formaBase && deepDiveData.formaBase.parola && (
                  <div className="bg-ground p-3.5 rounded-2xl border border-primary/50 flex items-center justify-between gap-3 animate-fade-in shadow-xs">
                    <div className="flex items-center gap-1.5 flex-wrap text-xs sm:text-sm text-ink leading-relaxed">
                      <span className="text-base select-none">🔤</span>
                      <span className="font-extrabold text-primary">{selectedWord}</span>
                      <span className="text-ink/85 font-medium">
                        {(() => {
                          const rel = (deepDiveData.formaBase.relazione || 'forma di').trim();
                          let cleanRel = rel.replace(/^è\s+/i, '');
                          if (!/^(il|la|lo|l'|i|gli|le|un|una|uno)\s+/i.test(cleanRel)) {
                            const isFeminine = /^(terza|forma|declinazione|coniugazione)\b/i.test(cleanRel);
                            cleanRel = `${isFeminine ? 'la' : 'il'} ${cleanRel}`;
                          }
                          return `è ${cleanRel}`;
                        })()}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleWordClick(deepDiveData.formaBase!.parola)}
                        className="inline-flex items-center gap-1 font-bold text-primary hover:underline cursor-pointer bg-primary/20 hover:bg-primary/30 px-2.5 py-1 rounded-xl border border-primary/40 transition-all ml-1"
                        title={`Apri approfondimento per la forma base "${deepDiveData.formaBase.parola}"`}
                      >
                        <span className="font-black underline underline-offset-2">{deepDiveData.formaBase.parola}</span>
                        {deepDiveData.formaBase.traduzione && (
                          <span className="text-moss-ink font-normal">({deepDiveData.formaBase.traduzione})</span>
                        )}
                        <span className="text-xs">↗</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Verb Forms Table (if verb: regular or irregular) */}
                {(deepDiveData.tipoVerbo || deepDiveData.formeVerbali) && (
                  <VerbFormsTable
                    tipoVerbo={deepDiveData.tipoVerbo}
                    forms={deepDiveData.formeVerbali}
                    formaBase={deepDiveData.formaBase}
                    currentWord={selectedWord}
                    onSelectForm={(word) => handleWordClick(word)}
                  />
                )}

                {/* Distinct Meanings (Disambiguation for Phrasal Verbs / Polysemous words searched standalone) */}
                {deepDiveData.significati && deepDiveData.significati.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black text-primary uppercase font-display tracking-wider">
                        📚 Significati e sfumature ({deepDiveData.significati.length})
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      {deepDiveData.significati.map((item, sIdx) => (
                        <div
                          key={sIdx}
                          className="bg-ground p-3.5 rounded-2xl border border-line/35 space-y-2 shadow-xs"
                        >
                          <div className="flex items-start gap-2.5">
                            <span className="w-6 h-6 rounded-full bg-primary/20 text-primary border border-primary/40 text-xs font-black flex items-center justify-center shrink-0 font-display">
                              {sIdx + 1}
                            </span>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="text-sm sm:text-base font-black text-ink font-display">
                                  {item.traduzione}
                                </span>
                                {item.contesto && (
                                  <span className="text-[11px] font-bold text-moss-ink bg-surface px-2 py-0.5 rounded-md border border-line/30">
                                    {item.contesto}
                                  </span>
                                )}
                              </div>
                              {item.spiegazione && (
                                <p className="text-xs text-ink/80 font-medium mt-1 leading-relaxed">
                                  {item.spiegazione}
                                </p>
                              )}
                            </div>
                          </div>

                          {item.esempio && (
                            <div className="bg-ground p-2.5 rounded-xl border border-line/20 text-xs space-y-0.5 ml-8">
                              <div className="flex items-center justify-between gap-1.5">
                                <p className="font-bold text-ink">"{item.esempio}"</p>
                                {hasSpeech && (
                                  <button
                                    type="button"
                                    onClick={() => speakText(item.esempio, 'en-US')}
                                    className="text-xs text-primary hover:scale-110 cursor-pointer transition-all shrink-0"
                                    title="Ascolta esempio"
                                  >
                                    🔊
                                  </button>
                                )}
                              </div>
                              {item.esempioTraduzione && (
                                <p className="text-ink/60 italic">"{item.esempioTraduzione}"</p>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Word Star Save Toggle Bar */}
                <div className="bg-ground p-3.5 rounded-2xl border border-line/30 flex items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <span className="text-xs font-bold text-moss-ink uppercase font-display">
                      Definizione
                    </span>
                    <p className="text-sm sm:text-base font-semibold text-ink">
                      {deepDiveData.definizione}
                    </p>
                  </div>

                  {/* Word Star button */}
                  <button
                    onClick={toggleWordStar}
                    className={`p-2.5 rounded-2xl border-2 transition-all cursor-pointer flex flex-col items-center justify-center shrink-0 ${
                      savedWordItem
                        ? 'bg-primary/20 border-primary text-primary'
                        : 'bg-surface border-line/30 text-ink/40 hover:border-primary hover:text-primary'
                    } ${animateWordStar ? 'scale-125' : 'scale-100'}`}
                    title={savedWordItem ? 'Rimuovi dalla tana' : 'Salva in tana'}
                  >
                    <span className="text-2xl leading-none">{savedWordItem ? '★' : '☆'}</span>
                    <span className="text-[10px] font-bold font-display mt-0.5">
                      {savedWordItem ? 'In tana' : 'Salva'}
                    </span>
                  </button>
                </div>

                {/* Usage Note */}
                {deepDiveData.nota_uso && (
                  <div className="bg-ground p-3.5 rounded-2xl border border-reward/40 space-y-1">
                    <span className="text-xs font-black text-reward-ink uppercase font-display">
                      Nota d'uso / Registro
                    </span>
                    <p className="text-xs sm:text-sm text-ink/85 font-medium leading-relaxed">
                      {deepDiveData.nota_uso}
                    </p>
                  </div>
                )}

                {/* Example Sentences */}
                {deepDiveData.esempi && deepDiveData.esempi.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-xs font-bold text-moss-ink uppercase font-display">
                      Frasi di esempio
                    </span>
                    <div className="space-y-2">
                      {deepDiveData.esempi.map((ex, idx) => (
                        <div key={idx} className="bg-ground p-3 rounded-xl border border-line/30 text-xs sm:text-sm space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-semibold text-ink">"{ex.en}"</p>
                            {hasSpeech && (
                              <button
                                type="button"
                                onClick={() => speakText(ex.en, 'en-US')}
                                className="text-xs text-primary cursor-pointer hover:scale-110 transition-all shrink-0"
                                title="Ascolta frase"
                              >
                                🔊
                              </button>
                            )}
                          </div>
                          <p className="text-ink/60 italic">"{ex.it}"</p>
                        </div>
                      ))}
                    </div>

                    <p className="text-[11px] text-ink/40 italic pt-1">
                      * Le frasi di esempio sono generate per mostrare l'uso nel contesto.
                    </p>
                  </div>
                )}
              </div>
            ) : null}

            {/* Close Button */}
            <button
              onClick={() => setSelectedWord(null)}
              className="w-full btn-zucca py-3 text-sm font-bold mt-2"
            >
              Chiudi
            </button>
          </div>
        </div>
      )}

      {/* Phrase Deep Dive Modal / Bottom Sheet */}
      {selectedPhrase && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-2 sm:p-4 animate-in fade-in">
          <div className="bg-surface w-full max-w-lg rounded-t-3xl sm:rounded-3xl border-2 border-line/40 p-5 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto animate-in slide-in-from-bottom-4 text-ink">
            {/* Header */}
            <div className="flex items-start justify-between border-b border-line/20 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-ground rounded-full border-2 border-line/40 p-0.5 flex items-center justify-center overflow-hidden">
                  <Mascot pose="reading" size={44} />
                </div>
                <div>
                  <span className="text-xs font-extrabold text-primary uppercase tracking-wider font-display">
                    Approfondimento Espressione
                  </span>
                  <div className="flex items-center gap-2">
                    <h3 className="text-xl sm:text-2xl font-black font-display text-ink">{selectedPhrase}</h3>
                    {hasSpeech && (
                      <button
                        type="button"
                        onClick={() => speakText(selectedPhrase, inputLangCode)}
                        className="text-lg text-primary hover:scale-110 cursor-pointer transition-all"
                        title="Ascolta frase"
                      >
                        🔊
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <button
                onClick={() => setSelectedPhrase(null)}
                className="text-ink/50 hover:text-ink text-xl font-bold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Content Loading */}
            {isLoadingPhraseDeepDive ? (
              <div className="flex items-center justify-center py-8 gap-3">
                <div className="w-6 h-6 border-3 border-primary border-t-transparent rounded-full animate-spin" />
                <span className="text-sm font-bold text-ink font-display">
                  Analisi dell'espressione e contesto reale...
                </span>
              </div>
            ) : phraseDeepDiveData ? (
              <div className="space-y-4">
                {/* Phrase Badge & Main Star Save Toggle Bar */}
                <div className="bg-ground p-3.5 rounded-2xl border border-line/30 flex items-center justify-between gap-3">
                  <div className="space-y-1">
                    <span className={`inline-block text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-full font-display ${
                      phraseDeepDiveData.tipo === 'idiomatico'
                        ? 'bg-primary/20 text-primary'
                        : 'bg-moss/20 text-moss-ink'
                    }`}>
                      {phraseDeepDiveData.tipo === 'idiomatico' ? '✨ Espressione Idiomatica / Modo di dire' : '📖 Frase Letterale'}
                    </span>
                    <div className="flex items-center gap-2">
                      <p className="text-sm sm:text-base font-bold text-ink">
                        {currentResult?.traduzione_principale || selectedPhrase}
                      </p>
                      {hasSpeech && currentResult?.traduzione_principale && (
                        <button
                          type="button"
                          onClick={() => speakText(currentResult.traduzione_principale, outputLangCode)}
                          className="text-sm text-primary cursor-pointer hover:scale-110 transition-all"
                          title="Ascolta traduzione"
                        >
                          🔊
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Toggle Main Star Button */}
                  <button
                    onClick={toggleMainStar}
                    className={`p-2.5 rounded-2xl border-2 transition-all cursor-pointer flex flex-col items-center justify-center shrink-0 ${
                      savedMainItem
                        ? 'bg-primary/20 border-primary text-primary'
                        : 'bg-surface border-line/30 text-ink/40 hover:border-primary hover:text-primary'
                    } ${animateMainStar ? 'scale-125' : 'scale-100'}`}
                    title={savedMainItem ? 'Rimuovi dalla tana' : 'Salva in tana'}
                  >
                    <span className="text-2xl leading-none">{savedMainItem ? '★' : '☆'}</span>
                    <span className="text-[10px] font-bold font-display mt-0.5">
                      {savedMainItem ? 'In tana' : 'Salva'}
                    </span>
                  </button>
                </div>

                {/* Usage Note / Quando si usa */}
                {phraseDeepDiveData.quando_si_usa && (
                  <div className="bg-ground p-3.5 rounded-2xl border border-reward/40 space-y-1">
                    <span className="text-xs font-black text-reward-ink uppercase font-display">
                      Quando e come si usa (Contesto e Registro)
                    </span>
                    <p className="text-xs sm:text-sm text-ink/85 font-medium leading-relaxed">
                      {phraseDeepDiveData.quando_si_usa}
                    </p>
                  </div>
                )}

                {/* Example Sentences */}
                {phraseDeepDiveData.esempi && phraseDeepDiveData.esempi.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-xs font-bold text-moss-ink uppercase font-display">
                      Frasi di esempio reali
                    </span>
                    <div className="space-y-2">
                      {phraseDeepDiveData.esempi.map((ex, idx) => (
                        <div key={idx} className="bg-ground p-3 rounded-xl border border-line/30 text-xs sm:text-sm space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-semibold text-ink">"{ex.en}"</p>
                            {hasSpeech && (
                              <button
                                type="button"
                                onClick={() => speakText(ex.en, 'en-US')}
                                className="text-xs text-primary cursor-pointer hover:scale-110 transition-all shrink-0"
                                title="Ascolta frase"
                              >
                                🔊
                              </button>
                            )}
                          </div>
                          <p className="text-ink/60 italic">"{ex.it}"</p>
                        </div>
                      ))}
                    </div>

                    <p className="text-[11px] text-ink/40 italic pt-1">
                      * Le frasi di esempio mostrano l'uso reale dell'espressione in contesto.
                    </p>
                  </div>
                )}
              </div>
            ) : null}

            {/* Close Button */}
            <button
              onClick={() => setSelectedPhrase(null)}
              className="w-full btn-zucca py-3 text-sm font-bold mt-2"
            >
              Chiudi
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

