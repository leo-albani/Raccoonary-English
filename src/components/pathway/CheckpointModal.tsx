import React from 'react';
import { UserProfile, ExerciseError } from '../../types';
import { TARGET_LANGUAGES, NATIVE_LANGUAGES } from '../../data/languages';
import { checkpointContent, openContent } from '../../services/content';
import { QuizRunner } from './QuizRunner';

interface CheckpointModalProps {
  level: string;
  topicsSummary: string[];
  user: UserProfile;
  onComplete: (passed: boolean, score: number) => void;
  onClose: () => void;
  onStartMiniTest: () => void;
  onReinforce: () => void;
  onSaveExerciseError?: (item: ExerciseError) => void;
}

/** Ten questions on everything done in the path. Passing opens the mini test for the next level. */
export const CheckpointModal: React.FC<CheckpointModalProps> = ({
  level,
  topicsSummary,
  user,
  onComplete,
  onClose,
  onStartMiniTest,
  onReinforce,
  onSaveExerciseError,
}) => {
  const targetLang = user.activeProfileId || 'en';
  const nativeLang = user.nativeLanguage || 'it';
  const targetName = TARGET_LANGUAGES.find((l) => l.code === targetLang)?.name || targetLang.toUpperCase();
  const nativeName = NATIVE_LANGUAGES.find((l) => l.code === nativeLang)?.name || nativeLang.toUpperCase();

  return (
    <QuizRunner
      title="Checkpoint"
      loadingText="Preparo le domande su tutto il percorso…"
      open={() => openContent(checkpointContent(level, topicsSummary, { targetLang, nativeLang, targetName, nativeName }))}
      lang={targetLang}
      errorTopic={`Checkpoint ${level}`}
      onSaveExerciseError={onSaveExerciseError}
      onComplete={onComplete}
      onClose={onClose}
      passed={{
        text: 'Checkpoint superato. Sembri pronto per il livello dopo: vuoi provare il mini test?',
        action: 'Prova il mini test',
        onAction: onStartMiniTest,
      }}
      failed={{
        text: `Serve il 60% per passare. Un nuovo percorso di livello ${level} ti aiuta a consolidare.`,
        action: `Nuovo percorso ${level}`,
        onAction: onReinforce,
      }}
    />
  );
};
