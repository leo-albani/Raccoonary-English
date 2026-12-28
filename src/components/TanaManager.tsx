import React, { useState } from 'react';
import { VocabItem, ExerciseError, VocabOrigin, ExerciseErrorType } from '../types';
import { Mascot } from '../mascot/Mascot';

interface TanaManagerProps {
  vocabItems: VocabItem[];
  exerciseErrors?: ExerciseError[];
  onDeleteItem: (itemId: string) => void;
  onDeleteExerciseError?: (errorId: string) => void;
  onClose?: () => void;
}

export const TanaManager: React.FC<TanaManagerProps> = ({
  vocabItems,
  exerciseErrors = [],
  onDeleteItem,
  onDeleteExerciseError,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'vocab' | 'errors'>('vocab');
  const [searchTerm, setSearchTerm] = useState('');
  const [originFilter, setOriginFilter] = useState<string>('all');
  const [errorTypeFilter, setErrorTypeFilter] = useState<string>('all');
  const [itemToDelete, setItemToDelete] = useState<VocabItem | null>(null);
  const [errorToDelete, setErrorToDelete] = useState<ExerciseError | null>(null);

  const getOriginLabel = (origin: VocabOrigin) => {
    switch (origin) {
      case 'import':
        return 'Importato da file';
      case 'translator_search':
        return 'Traduttore (ricerca)';
      case 'translator_lookup':
        return 'Traduttore (parola)';
      case 'reading_word':
        return 'Lettura (parola)';
      case 'grammar_error':
        return 'Grammatica';
      case 'reading_error':
        return 'Lettura';
      case 'exercise_error':
        return 'Esercizio';
      default:
        return origin;
    }
  };

  const getOriginColor = (origin: VocabOrigin) => {
    switch (origin) {
      case 'import':
        return 'bg-blue-500/20 text-primary border-blue-500/30';
      case 'translator_search':
      case 'translator_lookup':
        return 'bg-primary/20 text-primary border-primary/40';
      case 'reading_word':
        return 'bg-ok/20 text-ok-ink border-ok/30';
      case 'grammar_error':
        return 'bg-plum/20 text-plum-ink border-plum/30';
      case 'reading_error':
        return 'bg-ok/20 text-ok-ink border-ok/30';
      default:
        return 'bg-edge/50 text-muted border-edge';
    }
  };

  const getErrorTypeLabel = (type: ExerciseErrorType) => {
    switch (type) {
      case 'grammatica':
        return 'Grammatica';
      case 'test_livello':
        return 'Test di Livello';
      case 'lettura':
        return 'Lettura';
      default:
        return type;
    }
  };

  const getErrorTypeColor = (type: ExerciseErrorType) => {
    switch (type) {
      case 'grammatica':
        return 'bg-plum/20 text-plum-ink border-plum/30';
      case 'test_livello':
        return 'bg-primary/20 text-primary border-primary/40';
      case 'lettura':
        return 'bg-ok/20 text-ok-ink border-ok/30';
      default:
        return 'bg-edge/50 text-muted border-edge';
    }
  };

  const filteredVocabItems = vocabItems.filter((item) => {
    const matchesSearch =
      item.term.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.translation.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesOrigin = originFilter === 'all' || item.origin === originFilter;
    return matchesSearch && matchesOrigin;
  });

  const filteredExerciseErrors = exerciseErrors.filter((item) => {
    const matchesSearch =
      item.domanda.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.rispostaCorretta.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.argomentoRiferimento.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesType = errorTypeFilter === 'all' || item.tipo === errorTypeFilter;
    return matchesSearch && matchesType;
  });

  const handleDeleteVocabClick = (item: VocabItem) => {
    const hasProgress = item.box > 1 || (item.lastReviewedAt !== null && item.lastReviewedAt > 0);
    if (!hasProgress) {
      onDeleteItem(item.id);
    } else {
      setItemToDelete(item);
    }
  };

  const handleDeleteErrorClick = (error: ExerciseError) => {
    const hasProgress = error.box > 1 || (error.lastReviewedAt !== null && error.lastReviewedAt > 0);
    if (!hasProgress && onDeleteExerciseError) {
      onDeleteExerciseError(error.id);
    } else {
      setErrorToDelete(error);
    }
  };

  const confirmDeleteVocab = () => {
    if (itemToDelete) {
      onDeleteItem(itemToDelete.id);
      setItemToDelete(null);
    }
  };

  const confirmDeleteError = () => {
    if (errorToDelete && onDeleteExerciseError) {
      onDeleteExerciseError(errorToDelete.id);
      setErrorToDelete(null);
    }
  };

  return (
    <div className="bg-surface rounded-3xl p-5 sm:p-6 border-2 border-line/30 shadow-xl space-y-4 max-w-4xl mx-auto text-ink">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-line/20 pb-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-ground flex items-center justify-center border border-line/40 overflow-hidden shrink-0">
            <Mascot pose="reading" size={38} />
          </div>
          <div>
            <span className="badge-leaf text-[10px]">Tana di Raccoonary</span>
            <h2 className="text-xl sm:text-2xl font-black font-display text-ink">
              La mia tana
            </h2>
          </div>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            className="p-2 text-ink/60 hover:text-ink font-bold text-lg cursor-pointer"
            title="Chiudi gestore tana"
          >
            ✕
          </button>
        )}
      </div>

      {/* Main Switch Tabs: Vocaboli vs Errori di Esercizio */}
      <div className="flex bg-ground p-1 rounded-2xl border border-line/30 gap-1">
        <button
          type="button"
          onClick={() => {
            setActiveTab('vocab');
            setSearchTerm('');
          }}
          className={`flex-1 py-2.5 px-3 rounded-xl font-display text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
            activeTab === 'vocab'
              ? 'bg-moss text-on-moss shadow-xs'
              : 'text-ink/65 hover:text-ink'
          }`}
        >
          <span>📖 Vocabolario</span>
          <span className="px-2 py-0.5 rounded-full bg-black/25 text-[11px] font-bold">
            {vocabItems.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('errors');
            setSearchTerm('');
          }}
          className={`flex-1 py-2.5 px-3 rounded-xl font-display text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
            activeTab === 'errors'
              ? 'bg-primary text-white shadow-xs'
              : 'text-ink/65 hover:text-ink'
          }`}
        >
          <span>🎯 Errori Esercizio</span>
          <span className="px-2 py-0.5 rounded-full bg-black/25 text-[11px] font-bold">
            {exerciseErrors.length}
          </span>
        </button>
      </div>

      {/* Search and Category Filters */}
      <div className="space-y-3">
        <div className="relative">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={
              activeTab === 'vocab'
                ? 'Cerca parola o traduzione...'
                : 'Cerca per domanda, argomento o risposta...'
            }
            className="w-full p-3.5 pl-10 rounded-2xl bg-ground border-2 border-line/30 text-sm font-medium text-ink placeholder-ink/40 focus:outline-none focus:border-primary"
          />
          <span className="absolute left-3.5 top-3.5 text-ink/40 text-sm">🔍</span>
          {searchTerm && (
            <button
              onClick={() => setSearchTerm('')}
              className="absolute right-3.5 top-3 text-ink/40 hover:text-ink font-bold"
            >
              ✕
            </button>
          )}
        </div>

        {/* Filter Pills */}
        {activeTab === 'vocab' ? (
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
            {[
              { id: 'all', label: 'Tutti' },
              { id: 'import', label: 'Importati' },
              { id: 'translator_search', label: 'Traduttore (ricerca)' },
              { id: 'translator_lookup', label: 'Traduttore (parola)' },
              { id: 'reading_word', label: 'Lettura (parola)' },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setOriginFilter(f.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold font-display transition-all whitespace-nowrap cursor-pointer ${
                  originFilter === f.id
                    ? 'bg-moss text-on-moss shadow-xs'
                    : 'bg-ground text-ink/70 hover:text-ink hover:bg-surface'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
            {[
              { id: 'all', label: 'Tutti i tipi' },
              { id: 'grammatica', label: 'Grammatica' },
              { id: 'test_livello', label: 'Test di Livello' },
              { id: 'lettura', label: 'Lettura' },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setErrorTypeFilter(f.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold font-display transition-all whitespace-nowrap cursor-pointer ${
                  errorTypeFilter === f.id
                    ? 'bg-primary text-white shadow-xs'
                    : 'bg-ground text-ink/70 hover:text-ink hover:bg-surface'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* List Display */}
      {activeTab === 'vocab' ? (
        <div className="divide-y divide-line/15 max-h-[55vh] overflow-y-auto pr-1">
          {filteredVocabItems.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Mascot pose="thinking" size={70} />
              <p className="text-sm font-semibold text-ink/70 font-display">
                Nessun vocabolo trovato con questi filtri.
              </p>
            </div>
          ) : (
            filteredVocabItems.map((item) => (
              <div
                key={item.id}
                className="py-3 px-2 flex items-center justify-between gap-3 hover:bg-ground/60 rounded-xl transition-all"
              >
                <div className="space-y-1 flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-ink font-display text-base">
                      {item.term}
                    </span>
                    <span className="text-moss-ink text-sm font-bold">
                      ➔ {item.translation}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap text-xs">
                    <span className="bg-reward/20 text-reward-ink font-black px-2 py-0.5 rounded-md text-[11px] border border-reward/30">
                      Box {item.box}
                    </span>
                    <span
                      className={`border px-2 py-0.5 rounded-md text-[11px] font-semibold ${getOriginColor(
                        item.origin
                      )}`}
                    >
                      {getOriginLabel(item.origin)}
                    </span>
                    {item.formeVerbali && item.formeVerbali.presente && (
                      <span className="bg-moss/20 text-moss-ink font-bold px-2 py-0.5 rounded-md text-[11px] border border-line/30" title={`Presente: ${item.formeVerbali.presente} | Passato: ${item.formeVerbali.passato} | Participio: ${item.formeVerbali.participio}`}>
                        ⚡ {item.formeVerbali.presente} / {item.formeVerbali.passato} / {item.formeVerbali.participio}
                      </span>
                    )}
                    {item.exampleSource && (
                      <span className="text-ink/50 truncate max-w-xs text-[11px] italic">
                        "{item.exampleSource}"
                      </span>
                    )}
                  </div>
                </div>

                <button
                  onClick={() => handleDeleteVocabClick(item)}
                  className="p-2.5 text-ink/40 hover:text-bad-ink hover:bg-bad-soft/30 rounded-xl transition-all cursor-pointer shrink-0"
                  title="Elimina parola dalla tana"
                >
                  🗑
                </button>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="divide-y divide-line/15 max-h-[55vh] overflow-y-auto pr-1">
          {filteredExerciseErrors.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Mascot pose="happy" size={70} />
              <p className="text-sm font-semibold text-ink/70 font-display">
                Nessun errore di esercizio registrato! Ottimo lavoro!
              </p>
            </div>
          ) : (
            filteredExerciseErrors.map((err) => (
              <div
                key={err.id}
                className="py-3.5 px-3 flex items-start justify-between gap-3 hover:bg-ground/60 rounded-xl transition-all"
              >
                <div className="space-y-1.5 flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`border px-2 py-0.5 rounded-md text-[11px] font-black uppercase font-display ${getErrorTypeColor(
                        err.tipo
                      )}`}
                    >
                      {getErrorTypeLabel(err.tipo)}
                    </span>
                    <span className="text-xs font-bold text-moss-ink bg-moss/15 px-2 py-0.5 rounded-md">
                      {err.argomentoRiferimento}
                    </span>
                    <span className="bg-reward/20 text-reward-ink font-black px-2 py-0.5 rounded-md text-[11px] border border-reward/30">
                      Box {err.box}
                    </span>
                  </div>

                  <p className="font-bold text-ink font-display text-sm leading-relaxed">
                    {err.domanda}
                  </p>

                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-moss-ink font-bold">Risposta corretta:</span>
                    <span className="text-primary font-black font-display bg-primary/10 px-2 py-0.5 rounded border border-primary/20">
                      {err.rispostaCorretta}
                    </span>
                  </div>

                  {err.spiegazione && (
                    <p className="text-[11px] text-ink/70 italic bg-ground p-2 rounded-lg border border-line/20">
                      💡 {err.spiegazione}
                    </p>
                  )}
                </div>

                {onDeleteExerciseError && (
                  <button
                    onClick={() => handleDeleteErrorClick(err)}
                    className="p-2.5 text-ink/40 hover:text-bad-ink hover:bg-bad-soft/30 rounded-xl transition-all cursor-pointer shrink-0 mt-1"
                    title="Elimina errore"
                  >
                    🗑
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Confirmation Modal for Vocab Items */}
      {itemToDelete && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-surface rounded-3xl p-6 max-w-sm w-full space-y-4 text-center border-2 border-bad/60 shadow-2xl animate-in fade-in zoom-in-95 text-ink">
            <Mascot pose="thinking" size={90} />
            <h3 className="text-lg font-bold font-display text-ink">
              Rimuovere "{itemToDelete.term}"?
            </h3>
            <p className="text-xs text-ink/80 leading-relaxed">
              Questa parola è attualmente nel <strong className="text-primary">Box {itemToDelete.box}</strong> ed ha già uno storico di ripasso. Eliminandola, perderai i progressi fatti finora su questo termine.
            </p>

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setItemToDelete(null)}
                className="flex-1 py-3 rounded-2xl bg-ground hover:bg-surface text-ink font-bold text-xs cursor-pointer border border-line/30"
              >
                Annulla
              </button>
              <button
                onClick={confirmDeleteVocab}
                className="flex-1 py-3 rounded-2xl bg-bad hover:bg-bad text-white font-bold text-xs cursor-pointer"
              >
                Sì, elimina
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Exercise Error Items */}
      {errorToDelete && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-surface rounded-3xl p-6 max-w-sm w-full space-y-4 text-center border-2 border-bad/60 shadow-2xl animate-in fade-in zoom-in-95 text-ink">
            <Mascot pose="thinking" size={90} />
            <h3 className="text-lg font-bold font-display text-ink">
              Rimuovere questo esercizio?
            </h3>
            <p className="text-xs text-ink/80 leading-relaxed">
              Questo esercizio è attualmente nel <strong className="text-primary">Box {errorToDelete.box}</strong>. Eliminandolo, non ti verrà più riproposto nel ripasso Leitner.
            </p>

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setErrorToDelete(null)}
                className="flex-1 py-3 rounded-2xl bg-ground hover:bg-surface text-ink font-bold text-xs cursor-pointer border border-line/30"
              >
                Annulla
              </button>
              <button
                onClick={confirmDeleteError}
                className="flex-1 py-3 rounded-2xl bg-bad hover:bg-bad text-white font-bold text-xs cursor-pointer"
              >
                Sì, elimina
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
