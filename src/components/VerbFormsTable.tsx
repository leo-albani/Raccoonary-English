import React from 'react';
import { VerbForms } from '../types';

interface VerbFormsTableProps {
  forms: VerbForms;
  className?: string;
  onSelectForm?: (word: string) => void;
}

export const VerbFormsTable: React.FC<VerbFormsTableProps> = ({
  forms,
  className = '',
  onSelectForm,
}) => {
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
    <div className={`bg-[#1A1512] rounded-2xl border border-[#6B7C4F]/30 overflow-hidden shadow-xs ${className}`}>
      <div className="bg-[#241D17] px-3.5 py-2 border-b border-[#6B7C4F]/25 flex items-center justify-between">
        <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#859966] font-display flex items-center gap-1.5">
          <span>⚡</span> Coniugazione Essenziale
        </span>
        <span className="text-[10px] text-[#F2E8D5]/60 font-medium">3 forme verbali</span>
      </div>

      <div className="divide-y divide-[#6B7C4F]/15">
        {rows.map((r, idx) => (
          <div
            key={idx}
            className="p-2.5 sm:px-3.5 flex items-center justify-between gap-2 hover:bg-[#2B2622]/40 transition-colors"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="bg-[#6B7C4F]/20 text-[#859966] font-extrabold text-[10px] uppercase px-1.5 py-0.5 rounded font-display shrink-0 border border-[#6B7C4F]/30 w-10 text-center">
                {r.tag}
              </span>
              <div className="min-w-0">
                <span className="text-[11px] text-[#F2E8D5]/60 block leading-tight font-medium">
                  {r.label}
                </span>
                {onSelectForm && r.form ? (
                  <button
                    type="button"
                    onClick={() => onSelectForm(r.form)}
                    className="font-bold text-xs sm:text-sm text-[#F2E8D5] hover:text-[#E8802F] hover:underline cursor-pointer transition-colors text-left"
                  >
                    {r.form}
                  </button>
                ) : (
                  <span className="font-bold text-xs sm:text-sm text-[#F2E8D5]">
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
        ))}
      </div>
    </div>
  );
};
