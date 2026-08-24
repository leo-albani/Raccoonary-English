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
        className={`bg-[#1A1512] rounded-2xl border border-[#6B7C4F]/30 p-3 sm:px-4 flex items-center justify-between gap-3 shadow-xs animate-fade-in ${className}`}
      >
        <div className="flex items-center gap-2 flex-wrap text-xs sm:text-sm">
          <span className="bg-[#6B7C4F]/20 text-[#859966] font-extrabold text-[10px] uppercase px-2 py-0.5 rounded font-display shrink-0 border border-[#6B7C4F]/30">
            ⚡ Regolare
          </span>
          <span className="text-[#F2E8D5]/90 font-medium">
            Verbo regolare, da{' '}
            {onSelectForm && isDifferentFromCurrent ? (
              <button
                type="button"
                onClick={() => onSelectForm(cleanBase)}
                className="font-bold text-[#E8802F] hover:underline cursor-pointer transition-colors inline-flex items-center gap-0.5"
                title={`Approfondisci forma base "${cleanBase}"`}
              >
                <span>'{displayBase}'</span>
                <span className="text-[10px]">↗</span>
              </button>
            ) : (
              <span className="font-bold text-[#E8802F]">'{displayBase}'</span>
            )}
            {baseTranslation && (
              <span className="text-[#859966] font-normal ml-1.5">({baseTranslation})</span>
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
    <div className={`bg-[#1A1512] rounded-2xl border border-[#6B7C4F]/30 overflow-hidden shadow-xs animate-fade-in ${className}`}>
      <div className="bg-[#241D17] px-3.5 py-2 border-b border-[#6B7C4F]/25 flex items-center justify-between">
        <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#859966] font-display flex items-center gap-1.5">
          <span>⚡</span> Verbo Irregolare • 3 Forme Essenziali
        </span>
        <span className="text-[10px] text-[#E8802F] font-bold uppercase tracking-wider font-display">
          Irregolare
        </span>
      </div>

      <div className="divide-y divide-[#6B7C4F]/15">
        {rows.map((r, idx) => {
          const isCurrentWord = currentWord && r.form && r.form.toLowerCase() === currentWord.toLowerCase();

          return (
            <div
              key={idx}
              className={`p-2.5 sm:px-3.5 flex items-center justify-between gap-2 transition-colors ${
                isCurrentWord ? 'bg-[#E8802F]/10' : 'hover:bg-[#2B2622]/40'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`font-extrabold text-[10px] uppercase px-1.5 py-0.5 rounded font-display shrink-0 border w-10 text-center ${
                    isCurrentWord
                      ? 'bg-[#E8802F]/20 text-[#E8802F] border-[#E8802F]/40'
                      : 'bg-[#6B7C4F]/20 text-[#859966] border-[#6B7C4F]/30'
                  }`}
                >
                  {r.tag}
                </span>
                <div className="min-w-0">
                  <span className="text-[11px] text-[#F2E8D5]/60 block leading-tight font-medium">
                    {r.label}
                  </span>
                  {onSelectForm && r.form && !isCurrentWord ? (
                    <button
                      type="button"
                      onClick={() => onSelectForm(r.form)}
                      className="font-bold text-xs sm:text-sm text-[#F2E8D5] hover:text-[#E8802F] hover:underline cursor-pointer transition-colors text-left"
                      title={`Approfondisci forma "${r.form}"`}
                    >
                      {r.form}
                    </button>
                  ) : (
                    <span
                      className={`text-xs sm:text-sm ${
                        isCurrentWord ? 'font-black text-[#E8802F]' : 'font-bold text-[#F2E8D5]'
                      }`}
                    >
                      {r.form || '—'}
                    </span>
                  )}
                </div>
              </div>

              {r.translation && (
                <span className="text-xs text-[#859966] font-medium text-right italic shrink-0 max-w-[45%] truncate">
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
