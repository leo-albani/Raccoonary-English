import React from 'react';
import { VerbForms, BaseFormInfo } from '../types';

export interface VerbFormsTableProps {
  forms?: VerbForms | null;
  tipoVerbo?: 'regolare' | 'irregolare' | null;
  formaBase?: BaseFormInfo | string | null;
  currentWord?: string;
  className?: string;
  onSelectForm?: (word: string) => void;
}

export const VerbFormsTable: React.FC<VerbFormsTableProps> = ({
  forms,
  tipoVerbo,
  formaBase,
  currentWord = '',
  className = '',
  onSelectForm,
}) => {
  // Determine if it's a regular verb or irregular verb
  const isRegular = tipoVerbo === 'regolare';
  const hasForms = !!(forms && (forms.presente || forms.passato || forms.participio));
  const isIrregular = tipoVerbo === 'irregolare' || (!tipoVerbo && hasForms);

  // If not a verb at all, render nothing
  if (!isRegular && !isIrregular) {
    return null;
  }

  // 1. REGULAR VERB: Render single simple line (no table)
  if (isRegular) {
    let baseWord = '';
    let baseTranslation = '';

    if (typeof formaBase === 'string') {
      baseWord = formaBase;
    } else if (formaBase && typeof formaBase === 'object') {
      baseWord = formaBase.parola || '';
      baseTranslation = formaBase.traduzione || '';
    }

    if (!baseWord && currentWord) {
      baseWord = currentWord;
    }

    const cleanBase = baseWord.replace(/^to\s+/i, '').trim();
    const displayBase = cleanBase ? `to ${cleanBase}` : 'forma base';
    const isDifferentFromCurrent = cleanBase && currentWord && cleanBase.toLowerCase() !== currentWord.toLowerCase();

    return (
      <div
        className={`bg-ground rounded-2xl border border-line/30 p-3 sm:px-4 flex items-center justify-between gap-3 shadow-xs animate-fade-in ${className}`}
      >
        <div className="flex items-center gap-2 flex-wrap text-xs sm:text-sm">
          <span className="bg-moss/20 text-moss-ink font-extrabold text-[10px] uppercase px-2 py-0.5 rounded font-display shrink-0 border border-line/30">
            ⚡ Regolare
          </span>
          <span className="text-ink/90 font-medium">
            Verbo regolare, da{' '}
            {onSelectForm && isDifferentFromCurrent ? (
              <button
                type="button"
                onClick={() => onSelectForm(cleanBase)}
                className="font-bold text-primary hover:underline cursor-pointer transition-colors inline-flex items-center gap-0.5"
                title={`Approfondisci forma base "${cleanBase}"`}
              >
                <span>'{displayBase}'</span>
                <span className="text-[10px]">↗</span>
              </button>
            ) : (
              <span className="font-bold text-primary">'{displayBase}'</span>
            )}
            {baseTranslation && (
              <span className="text-moss-ink font-normal ml-1.5">({baseTranslation})</span>
            )}
          </span>
        </div>
      </div>
    );
  }

  // 2. IRREGULAR VERB: Render 3-row table (presente / passato / participio)
  if (!forms || (!forms.presente && !forms.passato && !forms.participio)) {
    return null;
  }

  const rows = [
    {
      label: 'Presente / Base',
      form: forms.presente,
      translation: forms.traduzionePresente,
      tag: 'Pres',
    },
    {
      label: 'Passato Semplice',
      form: forms.passato,
      translation: forms.traduzionePassato,
      tag: 'Past',
    },
    {
      label: 'Participio Passato',
      form: forms.participio,
      translation: forms.traduzioneParticipio,
      tag: 'Part',
    },
  ];

  return (
    <div className={`bg-ground rounded-2xl border border-line/30 overflow-hidden shadow-xs animate-fade-in ${className}`}>
      <div className="bg-ground px-3.5 py-2 border-b border-line/25 flex items-center justify-between">
        <span className="text-[11px] font-extrabold uppercase tracking-wider text-moss-ink font-display flex items-center gap-1.5">
          <span>⚡</span> Verbo Irregolare • 3 Forme Essenziali
        </span>
        <span className="text-[10px] text-primary font-bold uppercase tracking-wider font-display">
          Irregolare
        </span>
      </div>

      <div className="divide-y divide-line/15">
        {rows.map((r, idx) => {
          const isCurrentWord = currentWord && r.form && r.form.toLowerCase() === currentWord.toLowerCase();

          return (
            <div
              key={idx}
              className={`p-2.5 sm:px-3.5 flex items-center justify-between gap-2 transition-colors ${
                isCurrentWord ? 'bg-primary/10' : 'hover:bg-surface/40'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`font-extrabold text-[10px] uppercase px-1.5 py-0.5 rounded font-display shrink-0 border w-10 text-center ${
                    isCurrentWord
                      ? 'bg-primary/20 text-primary border-primary/40'
                      : 'bg-moss/20 text-moss-ink border-line/30'
                  }`}
                >
                  {r.tag}
                </span>
                <div className="min-w-0">
                  <span className="text-[11px] text-ink/60 block leading-tight font-medium">
                    {r.label}
                  </span>
                  {onSelectForm && r.form && !isCurrentWord ? (
                    <button
                      type="button"
                      onClick={() => onSelectForm(r.form)}
                      className="font-bold text-xs sm:text-sm text-ink hover:text-primary hover:underline cursor-pointer transition-colors text-left"
                      title={`Approfondisci forma "${r.form}"`}
                    >
                      {r.form}
                    </button>
                  ) : (
                    <span
                      className={`text-xs sm:text-sm ${
                        isCurrentWord ? 'font-black text-primary' : 'font-bold text-ink'
                      }`}
                    >
                      {r.form || '—'}
                    </span>
                  )}
                </div>
              </div>

              {r.translation && (
                <span className="text-xs text-moss-ink font-medium text-right italic shrink-0 max-w-[45%] truncate">
                  {r.translation}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
