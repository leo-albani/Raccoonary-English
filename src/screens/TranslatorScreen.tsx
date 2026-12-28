import React, { useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { List } from 'lucide-react';
import { Translator } from '../components/Translator';
import { TanaManager } from '../components/TanaManager';
import { UserProfile, VocabItem, ExerciseError } from '../types';
import { TARGET_LANGUAGES, NATIVE_LANGUAGES } from '../data/languages';
import { Mascot } from '../mascot/Mascot';
import { playSound } from '../services/sound';

interface TranslatorScreenProps {
  user: UserProfile;
  vocabItems: VocabItem[];
  exerciseErrors?: ExerciseError[];
  onAddVocabItem: (item: VocabItem) => void;
  onDeleteItem: (itemId: string) => void;
  onDeleteExerciseError?: (errorId: string) => void;
  t?: (key: string, params?: Record<string, string | number>) => string;
}

export const TranslatorScreen: React.FC<TranslatorScreenProps> = ({
  user,
  vocabItems,
  exerciseErrors = [],
  onAddVocabItem,
  onDeleteItem,
  onDeleteExerciseError,
  t,
}) => {
  const [showTanaManagerModal, setShowTanaManagerModal] = useState(false);

  const activeLang = TARGET_LANGUAGES.find((l) => l.code === (user.activeProfileId || 'en')) || {
    code: 'en',
    name: 'Inglese',
    flag: '🇬🇧',
  };

  const nativeLangObj = NATIVE_LANGUAGES.find((l) => l.code === (user.nativeLanguage || 'it')) || {
    code: 'it',
    name: 'Italiano',
    flag: '🇮🇹',
  };

  return (
    <div className="page lg:max-w-5xl px-5 lg:px-8 pt-[max(env(safe-area-inset-top),1.25rem)] lg:pt-8 pb-28 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Traduttore</h1>
        <button
          type="button"
          onClick={() => {
            playSound('acorn');
            setShowTanaManagerModal(true);
          }}
          id="btn-translator-open-tana"
          className="shrink-0 whitespace-nowrap flex items-center gap-1.5 h-10 px-3 rounded-full border border-edge bg-surface text-sm font-bold cursor-pointer"
        >
          <List className="w-4 h-4" />
          Le mie parole
        </button>
      </div>

      {/* Embedded Full Translator Component */}
      <div id="tour-target-translator">
        <Translator
          vocabItems={vocabItems}
          onAddVocabItem={onAddVocabItem}
          onDeleteItem={onDeleteItem}
          nativeLang={user.nativeLanguage || 'it'}
          targetLang={user.activeProfileId || 'en'}
          nativeName={nativeLangObj.name}
          targetName={activeLang.name}
          t={t}
        />
      </div>

      {/* Tana Manager Modal */}
      {showTanaManagerModal && (
        <Sheet title="Le tue parole" full onClose={() => setShowTanaManagerModal(false)}>
          <TanaManager
              vocabItems={vocabItems}
              exerciseErrors={exerciseErrors}
              onDeleteItem={(id) => {
                if (onDeleteItem) onDeleteItem(id);
              }}
              onDeleteExerciseError={(id) => {
                if (onDeleteExerciseError) onDeleteExerciseError(id);
              }}
            />
        </Sheet>
      )}
    </div>
  );
};
