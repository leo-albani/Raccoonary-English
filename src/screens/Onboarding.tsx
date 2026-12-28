import React, { useState } from 'react';
import { Mascot } from '../mascot/Mascot';
import { RaccoonPose } from '../types';

interface OnboardingProps {
  onComplete: (choice: 'import' | 'home' | 'level_test') => void;
  skipSlides?: boolean;
  t?: (key: string, params?: Record<string, string | number>) => string;
}

export const Onboarding: React.FC<OnboardingProps> = ({ onComplete, skipSlides = false, t }) => {
  const [currentSlide, setCurrentSlide] = useState(0);
  const [showStartingChoice, setShowStartingChoice] = useState(skipSlides);
  const [notificationAsked, setNotificationAsked] = useState(false);

  const slides: { title: string; subtitle: string; pose: RaccoonPose; speech: string }[] = [
    {
      title: t ? t('onboarding.slide1.title') : 'Non perdi più una parola',
      subtitle: t ? t('onboarding.slide1.subtitle') : 'Quello che cerchi o sbagli finisce in tana. Te lo ripropongo al momento giusto.',
      pose: 'greeting',
      speech: t ? t('onboarding.slide1.speech') : 'Ciao, sono il tuo procione. Le parole che ti sfuggono le tengo io.',
    },
    {
      title: t ? t('onboarding.slide2.title') : 'Grammatica senza il tono da scuola',
      subtitle: t ? t('onboarding.slide2.subtitle') : 'Argomenti, phrasal verbs, falsi amici. Un po\' alla volta, con esercizi che rinnovi quando vuoi.',
      pose: 'happy',
      speech: t ? t('onboarding.slide2.speech') : 'Eserciti solo quello che ti serve davvero.',
    },
    {
      title: t ? t('onboarding.slide3.title') : 'Testi al tuo livello',
      subtitle: t ? t('onboarding.slide3.subtitle') : 'Da A1 a C2, in stile esame ufficiale. Quello che non torna finisce comunque in tana.',
      pose: 'reading',
      speech: t ? t('onboarding.slide3.speech') : 'Letture interattive con traduzioni a portata di tap.',
    },
  ];

  const handleNext = () => {
    if (currentSlide < slides.length - 1) {
      setCurrentSlide((prev) => prev + 1);
    } else {
      setShowStartingChoice(true);
    }
  };

  const handleSkip = () => {
    setShowStartingChoice(true);
  };

  const requestNotificationPermission = async () => {
    if ('Notification' in window && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch (e) {}
    }
    setNotificationAsked(true);
  };

  const handleSelectPath = (choice: 'import' | 'home' | 'level_test') => {
    if (!notificationAsked && 'Notification' in window && Notification.permission === 'default') {
      requestNotificationPermission().then(() => onComplete(choice));
    } else {
      onComplete(choice);
    }
  };

  const activeSlide = slides[currentSlide];

  if (showStartingChoice) {
    return (
      <div className="min-h-dvh bg-ground text-ink flex flex-col md:items-center md:justify-center md:p-8">
        <div className="flex-1 flex flex-col md:flex-none md:w-full md:max-w-md md:min-h-[min(40rem,calc(100dvh-4rem))] md:rounded-[32px] md:overflow-hidden md:bg-surface md:border md:border-edge md:shadow-float">
        <header className="bg-tela text-[#1c2740] rounded-b-[32px] px-6 pb-7 pt-[max(env(safe-area-inset-top),2rem)] text-center">
          <Mascot pose="happy" size={160} variant="blend" mood="wave" className="mx-auto" />
          <h1 className="text-[1.9rem] leading-tight font-bold mt-2 text-balance">Da dove partiamo?</h1>
        </header>
        <main className="flex-1 w-full max-w-md mx-auto px-6 pt-6 pb-[max(env(safe-area-inset-bottom),1.5rem)] flex flex-col gap-3">
          <button
            type="button"
            onClick={() => handleSelectPath('level_test')}
            className="w-full text-left rounded-[20px] border-[1.5px] border-primary bg-primary text-on-primary shadow-[0_4px_0_var(--primary-deep)] px-5 py-4 cursor-pointer active:translate-y-[4px] active:shadow-none transition-[transform,box-shadow]"
          >
            <span className="block text-lg font-bold leading-tight">Scopri il mio livello</span>
            <span className="block opacity-85 mt-1 leading-snug">Un test che si adatta a te, da A1 a C2. Dura pochi minuti e mi dice da dove farti partire.</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectPath('home')}
            className="w-full text-left rounded-[20px] border-[1.5px] border-edge bg-surface shadow-[0_4px_0_var(--edge)] px-5 py-4 cursor-pointer active:translate-y-[4px] active:shadow-none transition-[transform,box-shadow]"
          >
            <span className="block text-lg font-bold leading-tight">Parto dalle basi</span>
            <span className="block text-muted mt-1 leading-snug">Si comincia da A1. Il test puoi farlo quando vuoi dal Percorso.</span>
          </button>
          <button type="button" onClick={() => handleSelectPath('import')} className="h-12 text-sm font-bold text-muted cursor-pointer mt-auto">
            Ho già una lista di parole da aggiungere
          </button>
        </main>
        </div>
      </div>
    );
  }

  const last = currentSlide === slides.length - 1;
  return (
    <div className="min-h-dvh bg-ground text-ink flex flex-col md:items-center md:justify-center md:p-8">
      <div className="flex-1 flex flex-col md:flex-none md:w-full md:max-w-md md:min-h-[min(40rem,calc(100dvh-4rem))] md:rounded-[32px] md:overflow-hidden md:bg-surface md:border md:border-edge md:shadow-float">
      <header className="bg-tela text-[#1c2740] rounded-b-[32px] px-6 pb-6 pt-[max(env(safe-area-inset-top),1rem)] flex-1 flex flex-col">
        <div className="flex justify-end">
          <button type="button" onClick={handleSkip} className="h-10 px-3 text-sm font-bold opacity-70 cursor-pointer">
            Salta
          </button>
        </div>
        <div key={currentSlide} className="flex-1 flex flex-col items-center justify-center text-center animate-screen">
          <Mascot pose={activeSlide.pose} size={190} variant="blend" />
          <h1 className="text-[1.9rem] leading-tight font-bold mt-4 max-w-sm text-balance">{activeSlide.title}</h1>
          <p className="text-lg opacity-80 mt-3 max-w-sm leading-snug">{activeSlide.subtitle}</p>
        </div>
      </header>
      <footer className="w-full max-w-md mx-auto px-6 pt-5 pb-[max(env(safe-area-inset-bottom),1.5rem)]">
        <ol className="flex items-center justify-center gap-2 mb-5" aria-label={`Passo ${currentSlide + 1} di ${slides.length}`}>
          {slides.map((_, i) => (
            <li key={i} className={`h-2.5 rounded-full transition-all ${i === currentSlide ? 'w-8 bg-primary' : 'w-2.5 bg-ink/20'}`} />
          ))}
        </ol>
        <button type="button" onClick={handleNext} className="btn-zucca w-full text-base">
          {last ? 'Cominciamo' : 'Avanti'}
        </button>
      </footer>
      </div>
    </div>
  );
};
