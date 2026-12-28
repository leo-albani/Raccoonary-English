import React, { useState, useEffect } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { Mascot } from '../mascot/Mascot';
import { TailProgress } from '../ui/TailRings';
import { NATIVE_LANGUAGES, TARGET_LANGUAGES } from '../data/languages';
import { INTEREST_OPTIONS, INTEREST_ICONS } from '../data/interests';
import { createUserAccountAndProfile, checkUserHasLegacyData } from '../services/firebase';
import { Gender, RaccoonPose } from '../types';
import { AmbientForestBackground } from '../components/AmbientForestBackground';

interface ProfileSetupProps {
  userId: string;
  onComplete: () => void;
}

export const ProfileSetup: React.FC<ProfileSetupProps> = ({ userId, onComplete }) => {
  const [currentStep, setCurrentStep] = useState(0);
  const totalSteps = 6;

  // Form State
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [gender, setGender] = useState<Gender>('undisclosed');
  const [interessi, setInteressi] = useState<string[]>([]);
  const [nativeLanguage, setNativeLanguage] = useState('it');
  const [targetLanguage, setTargetLanguage] = useState('en');
  
  const [hasLegacyData, setHasLegacyData] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [nativeSearch, setNativeSearch] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    async function checkLegacy() {
      try {
        const hasLegacy = await checkUserHasLegacyData(userId);
        if (hasLegacy) {
          setHasLegacyData(true);
          setTargetLanguage('en');
        }
      } catch (e) {
        console.warn('Error checking legacy data:', e);
      }
    }
    checkLegacy();
  }, [userId]);

  const toggleInterest = (interest: string) => {
    setInteressi((prev) =>
      prev.includes(interest) ? prev.filter((i) => i !== interest) : [...prev, interest]
    );
  };

  const filteredNativeLanguages = NATIVE_LANGUAGES.filter((lang) =>
    lang.name.toLowerCase().includes(nativeSearch.toLowerCase()) ||
    lang.code.toLowerCase().includes(nativeSearch.toLowerCase())
  );

  // Validation per step
  const isStepValid = () => {
    switch (currentStep) {
      case 0: // Name & Surname
        return firstName.trim().length > 0 && lastName.trim().length > 0;
      case 1: // Username
        return username.trim().length > 0;
      case 2: // Gender
        return true;
      case 3: // Interests (optional, always valid)
        return true;
      case 4: // Native Language
        return nativeLanguage.trim().length > 0;
      case 5: // Target Language
        return targetLanguage.trim().length > 0;
      default:
        return true;
    }
  };

  const handleNextStep = () => {
    if (!isStepValid()) return;
    if (currentStep < totalSteps - 1) {
      setCurrentStep((prev) => prev + 1);
    } else {
      handleSubmit();
    }
  };

  const handlePrevStep = () => {
    if (currentStep > 0) {
      setCurrentStep((prev) => prev - 1);
    }
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await createUserAccountAndProfile(userId, {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        username: username.trim(),
        nativeLanguage,
        targetLanguage,
        gender,
        interessi,
      });
      onComplete();
    } catch (err: any) {
      console.error('Error saving profile:', err);
      setErrorMessage('Non sono riuscito a salvare il profilo. Controlla la connessione e riprova.');
      setIsSubmitting(false);
    }
  };

  const steps: { pose: RaccoonPose; title: string; hint: string }[] = [
    { pose: 'happy', title: 'Come ti chiami?', hint: 'Così so come chiamarti.' },
    { pose: 'greeting', title: 'Scegli un nome utente', hint: 'Tutto attaccato, senza spazi.' },
    { pose: 'thinking', title: 'Come ti devo chiamare nelle frasi?', hint: 'Serve per accordare aggettivi e participi quando parlo di te.' },
    { pose: 'reading', title: 'Cosa ti interessa?', hint: 'Scelgo letture e parole su questi argomenti. Puoi anche saltare.' },
    { pose: 'happy', title: 'Qual è la tua lingua?', hint: 'La lingua in cui ti spiego le cose.' },
    { pose: 'digging', title: 'Quale lingua vuoi imparare?', hint: 'Potrai aggiungerne altre dopo, dal Profilo.' },
  ];
  const step = steps[currentStep];
  const lastStep = currentStep === totalSteps - 1;
  const field = 'input-tana w-full h-14 text-lg';
  const choice = (on: boolean) =>
    `w-full min-h-[3.5rem] px-4 py-3 rounded-2xl border-[1.5px] flex items-center gap-3 text-left font-bold cursor-pointer transition-[transform,box-shadow] active:translate-y-[3px] active:shadow-none ${
      on ? 'bg-primary border-primary text-on-primary shadow-[0_3px_0_var(--primary-deep)]' : 'bg-surface border-edge shadow-[0_3px_0_var(--edge)]'
    }`;

  return (
    <div className="min-h-dvh bg-ground text-ink">
      <form
        className="max-w-md mx-auto min-h-dvh flex flex-col px-5 pt-[max(env(safe-area-inset-top),0.75rem)] pb-[max(env(safe-area-inset-bottom),1.25rem)]"
        onSubmit={(e) => {
          e.preventDefault();
          handleNextStep();
        }}
      >
        <div className="flex items-center gap-3 h-12">
          <button
            type="button"
            onClick={handlePrevStep}
            disabled={currentStep === 0 || isSubmitting}
            className="shrink-0 w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-muted hover:text-ink cursor-pointer disabled:opacity-0"
            aria-label="Indietro"
          >
            <ArrowLeft className="w-6 h-6" />
          </button>
          <TailProgress value={currentStep / totalSteps} className="flex-1" label={`Passo ${currentStep + 1} di ${totalSteps}`} />
        </div>

        <div key={currentStep} className="flex-1 flex flex-col pt-4 animate-screen">
          <div className="flex items-end gap-3">
            <Mascot pose={step.pose} size={84} disableEntrance className="shrink-0" />
            <p className="flex-1 rounded-[20px] rounded-bl-md bg-surface border border-edge px-4 py-3 leading-snug">{step.hint}</p>
          </div>
          <h1 className="text-[1.75rem] leading-tight font-bold mt-5 text-balance">{step.title}</h1>

          <div className="mt-5 space-y-3">
            {currentStep === 0 && (
              <>
                <label className="block">
                  <span className="block text-sm font-bold mb-1.5">Nome</span>
                  <input type="text" value={firstName} onChange={(e) => setFirstName(e.target.value)} className={field} autoComplete="given-name" autoFocus />
                </label>
                <label className="block">
                  <span className="block text-sm font-bold mb-1.5">Cognome</span>
                  <input type="text" value={lastName} onChange={(e) => setLastName(e.target.value)} className={field} autoComplete="family-name" />
                </label>
              </>
            )}

            {currentStep === 1 && (
              <label className="block">
                <span className="block text-sm font-bold mb-1.5">Nome utente</span>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                  className={field}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoFocus
                />
              </label>
            )}

            {currentStep === 2 &&
              ([
                { id: 'M', label: 'Al maschile', example: 'Sei stato bravo' },
                { id: 'F', label: 'Al femminile', example: 'Sei stata brava' },
                { id: 'undisclosed', label: 'In modo neutro', example: 'Ottimo lavoro' },
              ] as const).map((g) => (
                <button key={g.id} type="button" aria-pressed={gender === g.id} onClick={() => setGender(g.id)} className={choice(gender === g.id)}>
                  <span className="flex-1">
                    <span className="block leading-tight">{g.label}</span>
                    <span className="block text-sm font-normal opacity-75 mt-0.5">«{g.example}»</span>
                  </span>
                  {gender === g.id && <Check className="w-5 h-5" />}
                </button>
              ))}

            {currentStep === 3 && (
              <div className="flex flex-wrap gap-2">
                {INTEREST_OPTIONS.map((interest) => {
                  const on = interessi.includes(interest);
                  return (
                    <button
                      key={interest}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleInterest(interest)}
                      className={`h-12 px-4 rounded-full border-[1.5px] font-bold cursor-pointer ${on ? 'bg-primary border-primary text-on-primary' : 'bg-surface border-edge text-ink'}`}
                    >
                      {interest}
                    </button>
                  );
                })}
              </div>
            )}

            {currentStep === 4 && (
              <>
                <input type="search" value={nativeSearch} onChange={(e) => setNativeSearch(e.target.value)} placeholder="Cerca una lingua" aria-label="Cerca una lingua" className="input-tana w-full h-12 text-base" />
                <div className="space-y-2.5 max-h-[46dvh] overflow-y-auto pb-1 pr-0.5">
                  {filteredNativeLanguages.map((lang) => (
                    <button key={lang.code} type="button" aria-pressed={nativeLanguage === lang.code} onClick={() => setNativeLanguage(lang.code)} className={choice(nativeLanguage === lang.code)}>
                      <span className="text-2xl" aria-hidden="true">
                        {lang.flag}
                      </span>
                      <span className="flex-1">{lang.name}</span>
                      {nativeLanguage === lang.code && <Check className="w-5 h-5" />}
                    </button>
                  ))}
                  {filteredNativeLanguages.length === 0 && <p className="text-muted">Nessuna lingua con questo nome.</p>}
                </div>
              </>
            )}

            {currentStep === 5 && (
              <>
                <div className="space-y-2.5 max-h-[52dvh] overflow-y-auto pb-1 pr-0.5">
                  {TARGET_LANGUAGES.map((lang) => {
                    const locked = hasLegacyData && lang.code !== 'en';
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        disabled={locked}
                        aria-pressed={targetLanguage === lang.code}
                        onClick={() => setTargetLanguage(lang.code)}
                        className={`${choice(targetLanguage === lang.code)} disabled:opacity-40`}
                      >
                        <span className="text-2xl" aria-hidden="true">
                          {lang.flag}
                        </span>
                        <span className="flex-1">{lang.name}</span>
                        {targetLanguage === lang.code && <Check className="w-5 h-5" />}
                      </button>
                    );
                  })}
                </div>
                {hasLegacyData && <p className="rounded-2xl bg-reward-soft p-3.5 text-sm leading-snug">Hai già parole e progressi in inglese: riparti da lì. Le altre lingue le aggiungi dopo, dal Profilo.</p>}
              </>
            )}
          </div>
        </div>

        {errorMessage && (
          <p role="alert" className="rounded-2xl bg-bad-soft text-bad-ink p-3.5 text-sm font-medium leading-snug mb-3">
            {errorMessage}
          </p>
        )}
        <button type="submit" disabled={!isStepValid() || isSubmitting} className="btn-zucca w-full text-base mt-4">
          {isSubmitting ? 'Preparo la tua tana…' : lastStep ? 'Crea il mio profilo' : 'Continua'}
        </button>
      </form>
    </div>
  );
};
