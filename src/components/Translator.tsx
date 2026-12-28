import React, { useState, useEffect, useRef } from 'react';
import { ArrowLeftRight, ArrowUpRight, Lightbulb, Star, Volume2, X } from 'lucide-react';
import { PhraseDeepDiveResult, TranslationResult, VocabItem, WordDeepDiveResult } from '../types';
import { getPhraseDeepDive, getWordDeepDive, translateText } from '../services/gemini';
import { Sheet } from '../ui/Sheet';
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

  // The searched text as tappable pieces: one per word, or per unit of meaning when the translation found them.
  const renderClickableTokens = (text: string) => {
    const units = currentResult?.unita && Array.isArray(currentResult.unita) && currentResult.unita.length > 0 ? currentResult.unita : null;
    const pieces = units ? units.map((u) => u.trim()) : text.split(/\s+/);
    return (
      <div className="flex flex-wrap gap-2">
        {pieces.map((piece, idx) => {
          const clean = units ? piece : piece.replace(/[^\p{L}\p{N}'-]/gu, '');
          if (!clean) return null;
          const isSaved = vocabItems.some((i) => i.term.toLowerCase() === clean.toLowerCase());
          return (
            <button
              key={idx}
              type="button"
              onClick={() => handleWordClick(clean)}
              lang={inputLangCode.slice(0, 2)}
              className={`max-w-full min-h-11 px-3.5 py-2 rounded-xl border-[1.5px] font-word text-lg font-semibold leading-tight text-left break-words cursor-pointer inline-flex items-center gap-1.5 active:translate-y-[2px] active:shadow-none transition-[transform,box-shadow] ${
                isSaved ? 'bg-reward-soft border-reward text-ink' : 'bg-surface border-edge text-ink shadow-[0_2px_0_var(--edge)] hover:border-primary/60'
              }`}
            >
              {isSaved && <Star className="w-4 h-4 shrink-0 text-reward" fill="currentColor" aria-label="Nella tana" />}
              <span className="min-w-0">{clean}</span>
            </button>
          );
        })}
      </div>
    );
  };

  const speakButton = (text: string, lang: string, label: string) =>
    hasSpeech ? (
      <button type="button" onClick={() => speakText(text, lang)} className="shrink-0 w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center cursor-pointer" aria-label={label}>
        <Volume2 className="w-[1.1rem] h-[1.1rem]" />
      </button>
    ) : null;

  const examples = (list: { en: string; it: string }[]) => (
    <ul className="rounded-[20px] border border-edge bg-surface divide-y divide-edge overflow-hidden">
      {list.map((ex, idx) => (
        <li key={idx} className="flex items-center gap-2 pl-4 pr-2 py-2.5">
          <div className="flex-1 min-w-0">
            <p className="font-word text-lg leading-snug break-words">{ex.en}</p>
            <p className="text-sm text-muted leading-snug break-words">{ex.it}</p>
          </div>
          {speakButton(ex.en, 'en-US', 'Ascolta la frase')}
        </li>
      ))}
    </ul>
  );

  const saveButton = (saved: boolean, bouncing: boolean, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      className={`w-full h-12 rounded-2xl border-[1.5px] font-bold flex items-center justify-center gap-2 cursor-pointer transition-transform ${
        saved ? 'bg-reward border-reward text-on-reward' : 'bg-surface border-edge text-ink shadow-[0_3px_0_var(--edge)] active:translate-y-[3px] active:shadow-none'
      } ${bouncing ? 'scale-105' : 'scale-100'}`}
    >
      <Star className="w-5 h-5" fill={saved ? 'currentColor' : 'none'} />
      {saved ? 'Nella tana, tocca per togliere' : 'Salva nella tana'}
    </button>
  );

  const waiting = (label: string) => (
    <div className="flex items-center gap-3 py-8" role="status">
      <span className="w-6 h-6 border-[3px] border-primary border-t-transparent rounded-full animate-spin" />
      <p className="font-bold">{label}</p>
    </div>
  );

  const sectionTitle = 'text-sm font-bold text-muted mb-2';

  return (
    <div className="space-y-4 text-ink lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0 lg:*:col-span-2">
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
      <div className="bg-surface rounded-[24px] border-[1.5px] border-edge focus-within:border-primary transition-colors p-5 shadow-card lg:col-span-1! lg:flex lg:flex-col">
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
          className="w-full min-h-[8.5rem] lg:flex-1 lg:min-h-[12rem] bg-transparent text-ink placeholder:text-ink/35 font-word font-medium text-[1.6rem] leading-snug outline-none resize-none"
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
      <div className="bg-primary text-on-primary rounded-[24px] p-5 min-h-[11rem] flex flex-col shadow-[0_4px_0_var(--primary-deep)] lg:col-span-1!">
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

      {/* Under the translation: the text word by word, other ways to say it, a closer look */}
      {currentResult && !isTranslating && (
        <div className="space-y-6 pt-2">
          <section>
            <h2 className={sectionTitle}>Tocca una parola per saperne di più</h2>
            {renderClickableTokens(searchedText)}
          </section>

          {currentResult.alternative && currentResult.alternative.length > 0 && (
            <section>
              <h2 className={sectionTitle}>Si può dire anche</h2>
              <ul className="rounded-[20px] border border-edge bg-surface divide-y divide-edge overflow-hidden shadow-card">
                {currentResult.alternative.map((alt, i) => (
                  <li key={i} className="flex items-center gap-2 pl-4 pr-2 py-2">
                    <p className="flex-1 min-w-0 font-word text-lg leading-snug break-words" lang={outputLangCode.slice(0, 2)}>
                      {alt}
                    </p>
                    {speakButton(alt, outputLangCode, 'Ascolta questa alternativa')}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <button type="button" onClick={handlePhraseDeepDiveClick} className="btn-secondary w-full text-base flex items-center justify-center gap-2">
            <Lightbulb className="w-5 h-5" />
            Spiegami tutta la frase
          </button>
        </div>
      )}

      {/* What was looked up lately */}
      {recentQueries.length > 0 && !currentResult && !isTranslating && (
        <section className="pt-2">
          <h2 className={sectionTitle}>Cercate di recente</h2>
          <div className="flex flex-wrap gap-2">
            {recentQueries.map((q, idx) => {
              const isSavedInTana = vocabItems.some((i) => i.term.toLowerCase() === q.toLowerCase());
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setQuery(q);
                    handleSearchSubmit(q);
                  }}
                  className="max-w-full min-h-11 px-3.5 py-2 rounded-full border border-edge bg-surface text-left font-medium leading-tight break-words cursor-pointer inline-flex items-center gap-1.5 hover:border-primary/60"
                >
                  {isSavedInTana && <Star className="w-4 h-4 shrink-0 text-reward" fill="currentColor" aria-label="Nella tana" />}
                  <span className="min-w-0 line-clamp-2">{q}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* A closer look at one word */}
      {selectedWord && (
        <Sheet title="La parola da vicino" onClose={() => setSelectedWord(null)}>
          <div className="flex items-start gap-3">
            <p className="flex-1 min-w-0 font-word text-[2rem] leading-tight font-semibold break-words" lang="en">
              {selectedWord}
            </p>
            {speakButton(selectedWord, 'en-US', 'Ascolta la parola')}
          </div>

          {isLoadingDeepDive ? (
            waiting('Cerco significati ed esempi…')
          ) : deepDiveData && (deepDiveData.definizione || deepDiveData.significati?.length || deepDiveData.esempi?.length) ? (
            <div className="space-y-5 mt-2 pb-2">
              {deepDiveData.definizione && <p className="text-lg leading-snug">{deepDiveData.definizione}</p>}

              {saveButton(Boolean(savedWordItem), animateWordStar, toggleWordStar)}

              {deepDiveData.tipoVerbo !== 'regolare' && deepDiveData.formaBase && deepDiveData.formaBase.parola && deepDiveData.formaBase.parola.toLowerCase() !== selectedWord.toLowerCase() && (
                <button
                  type="button"
                  onClick={() => handleWordClick(deepDiveData.formaBase!.parola)}
                  className="w-full rounded-2xl bg-primary/8 px-4 py-3 flex items-center gap-3 text-left cursor-pointer"
                >
                  <span className="flex-1 min-w-0 leading-snug">
                    <span className="block text-sm text-muted">{(deepDiveData.formaBase.relazione || 'Forma di').replace(/^è\s+/i, '').replace(/^./, (c) => c.toUpperCase())}</span>
                    <span className="font-word text-lg font-semibold break-words">{deepDiveData.formaBase.parola}</span>
                    {deepDiveData.formaBase.traduzione && <span className="text-muted">, {deepDiveData.formaBase.traduzione}</span>}
                  </span>
                  <ArrowUpRight className="w-5 h-5 text-primary shrink-0" />
                </button>
              )}

              {(deepDiveData.tipoVerbo || deepDiveData.formeVerbali) && (
                <VerbFormsTable
                  tipoVerbo={deepDiveData.tipoVerbo}
                  forms={deepDiveData.formeVerbali}
                  formaBase={deepDiveData.formaBase}
                  currentWord={selectedWord}
                  onSelectForm={(word) => handleWordClick(word)}
                />
              )}

              {deepDiveData.significati && deepDiveData.significati.length > 0 && (
                <section>
                  <h3 className={sectionTitle}>{deepDiveData.significati.length === 1 ? 'Significato' : `${deepDiveData.significati.length} significati`}</h3>
                  <ol className="rounded-[20px] border border-edge bg-surface divide-y divide-edge overflow-hidden">
                    {deepDiveData.significati.map((item, sIdx) => (
                      <li key={sIdx} className="px-4 py-3">
                        <div className="flex items-baseline gap-x-2 gap-y-0.5 flex-wrap">
                          <p className="font-bold text-lg leading-snug break-words">{item.traduzione}</p>
                          {item.contesto && <p className="text-sm text-muted">{item.contesto}</p>}
                        </div>
                        {item.spiegazione && <p className="text-sm leading-snug mt-1">{item.spiegazione}</p>}
                        {item.esempio && (
                          <div className="flex items-center gap-2 mt-2 border-l-[3px] border-primary/30 pl-3">
                            <div className="flex-1 min-w-0">
                              <p className="font-word leading-snug break-words">{item.esempio}</p>
                              {item.esempioTraduzione && <p className="text-sm text-muted leading-snug break-words">{item.esempioTraduzione}</p>}
                            </div>
                            {speakButton(item.esempio, 'en-US', "Ascolta l'esempio")}
                          </div>
                        )}
                      </li>
                    ))}
                  </ol>
                </section>
              )}

              {deepDiveData.nota_uso && (
                <section className="rounded-2xl bg-reward-soft px-4 py-3">
                  <h3 className="text-sm font-bold">Come si usa</h3>
                  <p className="leading-snug mt-0.5">{deepDiveData.nota_uso}</p>
                </section>
              )}

              {deepDiveData.esempi && deepDiveData.esempi.length > 0 && (
                <section>
                  <h3 className={sectionTitle}>Esempi</h3>
                  {examples(deepDiveData.esempi)}
                </section>
              )}
            </div>
          ) : (
            <div className="space-y-4 mt-3 pb-2">
              <p className="text-muted leading-snug">Non sono riuscito a trovare altro su questa parola. Controlla la connessione e riprova.</p>
              {saveButton(Boolean(savedWordItem), animateWordStar, toggleWordStar)}
            </div>
          )}
        </Sheet>
      )}

      {/* A closer look at the whole sentence */}
      {selectedPhrase && (
        <Sheet title="La frase da vicino" onClose={() => setSelectedPhrase(null)}>
          <div className="flex items-start gap-3">
            <p className="flex-1 min-w-0 font-word text-2xl leading-snug font-semibold break-words" lang={inputLangCode.slice(0, 2)}>
              {selectedPhrase}
            </p>
            {speakButton(selectedPhrase, inputLangCode, 'Ascolta la frase')}
          </div>

          {isLoadingPhraseDeepDive ? (
            waiting('Guardo come si usa…')
          ) : phraseDeepDiveData ? (
            <div className="space-y-5 mt-2 pb-2">
              <div>
                <p className="text-sm font-bold text-muted">{phraseDeepDiveData.tipo === 'idiomatico' ? 'Modo di dire' : 'Frase letterale'}</p>
                <div className="flex items-center gap-2">
                  <p className="flex-1 min-w-0 text-lg leading-snug break-words">{currentResult?.traduzione_principale || selectedPhrase}</p>
                  {currentResult?.traduzione_principale && speakButton(currentResult.traduzione_principale, outputLangCode, 'Ascolta la traduzione')}
                </div>
              </div>

              {saveButton(Boolean(savedMainItem), animateMainStar, toggleMainStar)}

              {phraseDeepDiveData.quando_si_usa && (
                <section className="rounded-2xl bg-reward-soft px-4 py-3">
                  <h3 className="text-sm font-bold">Quando si usa</h3>
                  <p className="leading-snug mt-0.5">{phraseDeepDiveData.quando_si_usa}</p>
                </section>
              )}

              {phraseDeepDiveData.esempi && phraseDeepDiveData.esempi.length > 0 && (
                <section>
                  <h3 className={sectionTitle}>Esempi</h3>
                  {examples(phraseDeepDiveData.esempi)}
                </section>
              )}
            </div>
          ) : (
            <p className="py-6 text-muted">Non sono riuscito a spiegare questa frase. Controlla la connessione e riprova.</p>
          )}
        </Sheet>
      )}
    </div>
  );
};

