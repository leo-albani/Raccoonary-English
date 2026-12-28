import React, { useMemo, useState } from 'react';
import { Search, Trash2, Volume2, X } from 'lucide-react';
import { ExerciseError, VocabItem, VocabOrigin } from '../types';
import { viewOf } from '../engine/distractors';
import { canSpeak, speak } from '../services/speech';

/**
 * Everything in the tana: the words and the mistakes kept for review.
 * A list to look through, search and prune; it brings no frame of its own, the screen that shows it does.
 */

interface TanaManagerProps {
  vocabItems: VocabItem[];
  exerciseErrors?: ExerciseError[];
  onDeleteItem: (itemId: string) => void;
  onDeleteExerciseError?: (errorId: string) => void;
  onClose?: () => void;
  nativeLang?: string;
}

type WordFilter = 'all' | 'due' | 'weak' | 'translator' | 'reading' | 'lessons' | 'import';

const ORIGIN_GROUP: Partial<Record<VocabOrigin, WordFilter>> = {
  translator_search: 'translator',
  translator_lookup: 'translator',
  reading_word: 'reading',
  reading_error: 'reading',
  context_practice: 'lessons',
  ai_suggested: 'lessons',
  special_section: 'lessons',
  import: 'import',
};

const ORIGIN_LABEL: Partial<Record<VocabOrigin, string>> = {
  import: 'Aggiunta da te',
  translator_search: 'Dal traduttore',
  translator_lookup: 'Dal traduttore',
  reading_word: 'Da una lettura',
  context_practice: 'Da uno scenario',
  ai_suggested: 'Da una lezione',
  special_section: 'Dagli approfondimenti',
};

const ERROR_LABEL: Record<string, string> = { grammatica: 'Grammatica', test_livello: 'Test di livello', lettura: 'Lettura' };

const PAGE = 60;

function nextReview(at: number): string {
  const days = Math.ceil((at - Date.now()) / 86400000);
  if (days <= 0) return 'da ripassare ora';
  if (days === 1) return 'ripasso domani';
  return `ripasso tra ${days} giorni`;
}

const Boxes: React.FC<{ box: number }> = ({ box }) => (
  <span className="inline-flex items-center gap-0.5 align-middle" aria-label={`Scatola ${box} di 5`}>
    {[1, 2, 3, 4, 5].map((n) => (
      <span key={n} className={`w-1.5 h-3 rounded-sm ${n <= box ? (n % 2 ? 'bg-ring-dark' : 'bg-primary') : 'bg-ink/15'}`} />
    ))}
  </span>
);

export const TanaManager: React.FC<TanaManagerProps> = ({ vocabItems, exerciseErrors = [], onDeleteItem, onDeleteExerciseError, nativeLang = 'it' }) => {
  const [tab, setTab] = useState<'words' | 'errors'>('words');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<WordFilter>('all');
  const [errorType, setErrorType] = useState<string>('all');
  const [confirming, setConfirming] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const speechOk = useMemo(() => canSpeak(), []);

  const q = query.trim().toLowerCase();
  const words = useMemo(() => {
    const now = Date.now();
    return vocabItems
      .filter((item) => {
        if (q && !item.term.toLowerCase().includes(q) && !item.translation.toLowerCase().includes(q)) return false;
        if (filter === 'all') return true;
        if (filter === 'due') return item.nextReviewAt <= now;
        if (filter === 'weak') return item.box <= 2;
        return ORIGIN_GROUP[item.origin] === filter;
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [vocabItems, q, filter]);

  const errors = useMemo(
    () =>
      exerciseErrors
        .filter((item) => {
          if (q && !item.domanda.toLowerCase().includes(q) && !item.rispostaCorretta.toLowerCase().includes(q) && !item.argomentoRiferimento.toLowerCase().includes(q)) return false;
          return errorType === 'all' || item.tipo === errorType;
        })
        .sort((a, b) => b.createdAt - a.createdAt),
    [exerciseErrors, q, errorType]
  );

  const chips = <T extends string>(options: Array<{ id: T; label: string }>, value: T, onPick: (id: T) => void) => (
    <div className="flex gap-2 overflow-x-auto -mx-5 px-5 pb-1 [scrollbar-width:none]" role="group" aria-label="Filtra">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => {
            onPick(o.id);
            setShown(PAGE);
          }}
          className={`shrink-0 h-10 px-4 rounded-full border-[1.5px] text-sm font-bold cursor-pointer ${
            value === o.id ? 'bg-primary border-primary text-on-primary' : 'bg-surface border-edge text-ink'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );

  // A word or mistake already reviewed is only deleted after a second tap.
  const removeRow = (id: string, hasProgress: boolean, remove: () => void, label: string) =>
    confirming === id ? (
      <div className="shrink-0 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            remove();
            setConfirming(null);
          }}
          className="h-10 px-3 rounded-full bg-bad text-white text-sm font-bold cursor-pointer"
        >
          Elimina
        </button>
        <button type="button" onClick={() => setConfirming(null)} className="h-10 px-3 rounded-full bg-ink/6 text-sm font-bold cursor-pointer">
          No
        </button>
      </div>
    ) : (
      <button
        type="button"
        onClick={() => (hasProgress ? setConfirming(id) : remove())}
        className="shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-muted hover:text-bad-ink cursor-pointer"
        aria-label={label}
      >
        <Trash2 className="w-5 h-5" />
      </button>
    );

  const list = tab === 'words' ? words : errors;

  return (
    <div className="pb-4">
      <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-ink/6" role="tablist">
        {([
          { id: 'words', label: `Parole, ${vocabItems.length}` },
          { id: 'errors', label: `Errori, ${exerciseErrors.length}` },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setTab(t.id);
              setShown(PAGE);
              setConfirming(null);
            }}
            className={`h-11 rounded-xl font-bold cursor-pointer ${tab === t.id ? 'bg-surface shadow-card text-ink' : 'text-muted'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="relative mt-3">
        <Search className="w-5 h-5 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setShown(PAGE);
          }}
          placeholder={tab === 'words' ? 'Cerca una parola o un significato' : 'Cerca tra gli errori'}
          aria-label="Cerca"
          className="input-tana w-full h-12 text-base"
          style={{ paddingLeft: '2.75rem', paddingRight: '2.75rem' }}
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full flex items-center justify-center text-muted cursor-pointer" aria-label="Cancella la ricerca">
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      <div className="mt-3">
        {tab === 'words'
          ? chips<WordFilter>(
              [
                { id: 'all', label: 'Tutte' },
                { id: 'due', label: 'Da ripassare' },
                { id: 'weak', label: 'Ancora deboli' },
                { id: 'translator', label: 'Dal traduttore' },
                { id: 'reading', label: 'Dalle letture' },
                { id: 'lessons', label: 'Da lezioni e scenari' },
                { id: 'import', label: 'Aggiunte da te' },
              ],
              filter,
              setFilter
            )
          : chips(
              [
                { id: 'all', label: 'Tutti' },
                { id: 'grammatica', label: 'Grammatica' },
                { id: 'lettura', label: 'Lettura' },
                { id: 'test_livello', label: 'Test di livello' },
              ],
              errorType,
              setErrorType
            )}
      </div>

      {list.length === 0 ? (
        <p className="text-muted text-center py-12 px-4">
          {tab === 'words'
            ? vocabItems.length
              ? 'Nessuna parola con questi criteri.'
              : 'La tana è vuota. Le parole che salvi dal traduttore, dalle letture e dalle lezioni arrivano qui.'
            : exerciseErrors.length
            ? 'Nessun errore con questi criteri.'
            : 'Nessun errore da ripassare. Quando sbagli un esercizio lo ritrovi qui e nel Ripasso.'}
        </p>
      ) : tab === 'words' ? (
        <ul className="mt-4 bg-surface rounded-[20px] border border-edge shadow-card divide-y divide-edge overflow-hidden">
          {words.slice(0, shown).map((item) => {
            const view = viewOf(item, nativeLang);
            const foreignLang = item.sourceLang === nativeLang ? item.targetLang : item.sourceLang;
            return (
              <li key={item.id} className="flex items-center gap-2 pl-4 pr-2 py-3">
                <div className="flex-1 min-w-0">
                  <p className="font-word text-lg font-semibold leading-tight break-words" lang={foreignLang}>
                    {view.foreign}
                  </p>
                  <p className="leading-snug break-words">{view.native}</p>
                  <p className="text-xs text-muted mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <Boxes box={item.box} />
                    <span>{nextReview(item.nextReviewAt)}</span>
                    {ORIGIN_LABEL[item.origin] && <span>{ORIGIN_LABEL[item.origin]!.toLowerCase()}</span>}
                  </p>
                </div>
                {speechOk && confirming !== item.id && (
                  <button
                    type="button"
                    onClick={() => speak(view.foreign, foreignLang)}
                    className="shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-primary cursor-pointer"
                    aria-label={`Ascolta ${view.foreign}`}
                  >
                    <Volume2 className="w-5 h-5" />
                  </button>
                )}
                {removeRow(item.id, item.box > 1 || Boolean(item.lastReviewedAt), () => onDeleteItem(item.id), `Elimina ${view.foreign}`)}
              </li>
            );
          })}
        </ul>
      ) : (
        <ul className="mt-4 bg-surface rounded-[20px] border border-edge shadow-card divide-y divide-edge overflow-hidden">
          {errors.slice(0, shown).map((err) => (
            <li key={err.id} className="flex items-start gap-2 pl-4 pr-2 py-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm text-muted leading-snug line-clamp-3">{err.domanda}</p>
                <p className="font-word text-lg font-semibold leading-snug mt-0.5 break-words">{err.rispostaCorretta}</p>
                <p className="text-xs text-muted mt-1">
                  <Boxes box={err.box} /> <span className="ml-1">{nextReview(err.nextReviewAt)}</span>, {(ERROR_LABEL[err.tipo] || err.tipo).toLowerCase()}
                  {err.argomentoRiferimento ? `: ${err.argomentoRiferimento}` : ''}
                </p>
              </div>
              {onDeleteExerciseError && removeRow(err.id, err.box > 1 || Boolean(err.lastReviewedAt), () => onDeleteExerciseError(err.id), 'Elimina questo errore')}
            </li>
          ))}
        </ul>
      )}

      {list.length > shown && (
        <button type="button" onClick={() => setShown(shown + PAGE)} className="btn-secondary w-full text-base mt-4">
          Mostra altre {Math.min(PAGE, list.length - shown)}
        </button>
      )}
    </div>
  );
};
