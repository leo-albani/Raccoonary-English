import React from 'react';
import { UserProfile, ExerciseError } from '../../types';
import { TARGET_LANGUAGES, NATIVE_LANGUAGES } from '../../data/languages';
import { miniTestContent, openContent } from '../../services/content';
import { QuizRunner } from './QuizRunner';

interface MiniTestModalProps {
  currentLevel: string;
  nextLevel: string;
  user: UserProfile;
  onComplete: (passed: boolean, score: number) => void;
  onClose: () => void;
  onOpenRealLevelTest: () => void;
  onReinforce: () => void;
  onSaveExerciseError?: (item: ExerciseError) => void;
}

/** Ten questions at the next level, to see whether the full level test is worth taking. */
export const MiniTestModal: React.FC<MiniTestModalProps> = ({
  currentLevel,
  nextLevel,
  user,
  onComplete,
  onClose,
  onOpenRealLevelTest,
  onReinforce,
  onSaveExerciseError,
}) => {
  const targetLang = user.activeProfileId || 'en';
  const nativeLang = user.nativeLanguage || 'it';
  const targetName = TARGET_LANGUAGES.find((l) => l.code === targetLang)?.name || targetLang.toUpperCase();
  const nativeName = NATIVE_LANGUAGES.find((l) => l.code === nativeLang)?.name || nativeLang.toUpperCase();

  return (
    <QuizRunner
      title={`Mini test ${nextLevel}`}
      loadingText={`Preparo le domande di livello ${nextLevel}…`}
      open={() => openContent(miniTestContent(currentLevel, nextLevel, { targetLang, nativeLang, targetName, nativeName }))}
      lang={targetLang}
      errorTopic={`Mini test ${nextLevel}`}
      onSaveExerciseError={onSaveExerciseError}
      onComplete={onComplete}
      onClose={onClose}
      passed={{
        text: `Te la cavi con il livello ${nextLevel}. Fai il test di livello completo per passarci davvero.`,
        action: 'Fai il test di livello',
        onAction: onOpenRealLevelTest,
      }}
      failed={{
        text: `Per il ${nextLevel} manca ancora un po'. Un nuovo percorso di livello ${currentLevel} ti ci avvicina.`,
        action: `Nuovo percorso ${currentLevel}`,
        onAction: onReinforce,
      }}
    />
  );
};
