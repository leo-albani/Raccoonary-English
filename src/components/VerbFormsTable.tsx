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

/** A verb at a glance: one line when it is regular, its three forms when it is not. */
export const VerbFormsTable: React.FC<VerbFormsTableProps> = ({ forms, tipoVerbo, formaBase, currentWord = '', className = '', onSelectForm }) => {
  const isRegular = tipoVerbo === 'regolare';
  const hasForms = !!(forms && (forms.presente || forms.passato || forms.participio));
  const isIrregular = tipoVerbo === 'irregolare' || (!tipoVerbo && hasForms);
  if (!isRegular && !isIrregular) return null;

  if (isRegular) {
    let baseWord = '';
    let baseTranslation = '';
    if (typeof formaBase === 'string') baseWord = formaBase;
    else if (formaBase && typeof formaBase === 'object') {
      baseWord = formaBase.parola || '';
      baseTranslation = formaBase.traduzione || '';
    }
    if (!baseWord && currentWord) baseWord = currentWord;
    const cleanBase = baseWord.replace(/^to\s+/i, '').trim();
    const displayBase = cleanBase ? `to ${cleanBase}` : 'la forma base';
    const canOpen = Boolean(onSelectForm && cleanBase && currentWord && cleanBase.toLowerCase() !== currentWord.toLowerCase());
    return (
      <p className={`rounded-2xl bg-ink/5 px-4 py-3 leading-snug ${className}`}>
        Verbo regolare, da{' '}
        {canOpen ? (
          <button type="button" onClick={() => onSelectForm!(cleanBase)} className="font-word text-lg font-semibold text-primary underline underline-offset-4 cursor-pointer py-2 -my-2">
            {displayBase}
          </button>
        ) : (
          <span className="font-word text-lg font-semibold">{displayBase}</span>
        )}
        {baseTranslation && <span className="text-muted">, {baseTranslation}</span>}
      </p>
    );
  }

  if (!forms || !hasForms) return null;
  const rows = [
    { label: 'Presente', form: forms.presente, translation: forms.traduzionePresente },
    { label: 'Passato', form: forms.passato, translation: forms.traduzionePassato },
    { label: 'Participio', form: forms.participio, translation: forms.traduzioneParticipio },
  ];
  return (
    <section className={className}>
      <h3 className="text-sm font-bold text-muted mb-2">Verbo irregolare, le tre forme</h3>
      <dl className="rounded-[20px] border border-edge bg-surface divide-y divide-edge overflow-hidden">
        {rows.map((r) => {
          const isCurrent = Boolean(currentWord && r.form && r.form.toLowerCase() === currentWord.toLowerCase());
          return (
            <div key={r.label} className={`px-4 py-2.5 ${isCurrent ? 'bg-primary/8' : ''}`}>
              <dt className="text-sm text-muted">{r.label}</dt>
              <dd className="flex items-baseline gap-x-2 flex-wrap">
                {onSelectForm && r.form && !isCurrent ? (
                  <button type="button" onClick={() => onSelectForm(r.form)} className="font-word text-lg font-semibold text-primary underline underline-offset-4 cursor-pointer text-left break-words py-1.5 -my-1.5">
                    {r.form}
                  </button>
                ) : (
                  <span className="font-word text-lg font-semibold break-words">{r.form || 'manca'}</span>
                )}
                {r.translation && <span className="text-muted break-words">{r.translation}</span>}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
};
