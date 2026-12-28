import React, { useState } from 'react';
import { Mascot } from '../mascot/Mascot';
import { loginWithGoogle, FirebaseAuthError } from '../services/firebase';
import { getTranslation } from '../i18n/translations';

interface LoginProps {
  onLoginSuccess?: (warningMsg?: string) => void;
  onGuestLogin?: () => void;
  t?: (key: string, params?: Record<string, string | number>) => string;
}

export const Login: React.FC<LoginProps> = ({ onLoginSuccess, onGuestLogin, t }) => {
  const tr = (key: string, params?: Record<string, string | number>) =>
    t ? t(key, params) : getTranslation(key, null, params);

  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [warningMessage, setWarningMessage] = useState<string | null>(null);
  const [unauthorizedDomain, setUnauthorizedDomain] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);

  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setErrorMessage(null);
    setWarningMessage(null);
    setUnauthorizedDomain(null);

    try {
      const result = await loginWithGoogle();
      if (result.warningMessage) {
        setWarningMessage(result.warningMessage);
      }
      if (onLoginSuccess) {
        onLoginSuccess(result.warningMessage);
      }
    } catch (err: any) {
      console.error('Google Login Error:', err);
      if (err instanceof FirebaseAuthError && err.code === 'auth/unauthorized-domain') {
        setUnauthorizedDomain(err.domain || currentHost);
      } else if (err?.message?.includes('unauthorized-domain') || err?.code === 'auth/unauthorized-domain') {
        setUnauthorizedDomain(currentHost);
      }
      setErrorMessage(err.message || tr('login.loginError'));
    } finally {
      setIsLoggingIn(false);
    }
  };

  const copyToClipboard = (text: string) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedDomain(true);
      setTimeout(() => setCopiedDomain(false), 3000);
    }
  };

  return (
    <div className="min-h-dvh bg-ground text-ink flex flex-col md:items-center md:justify-center md:p-8">
      <div className="flex-1 flex flex-col md:flex-none md:w-full md:max-w-md md:min-h-[min(40rem,calc(100dvh-4rem))] md:rounded-[32px] md:overflow-hidden md:bg-surface md:border md:border-edge md:shadow-float">
      <header className="bg-tela text-[#1c2740] rounded-b-[32px] px-6 pb-8 pt-[max(env(safe-area-inset-top),2.5rem)] text-center flex-1 flex flex-col items-center justify-center">
        <Mascot pose={unauthorizedDomain ? 'thinking' : 'greeting'} size={200} variant="blend" mood="wave" />
        <h1 className="text-[2.5rem] leading-none font-bold mt-3">Raccoonary</h1>
        <p className="text-lg opacity-80 mt-3 max-w-xs text-balance">Le parole che incontri, il procione te le fa ricordare.</p>
      </header>

      <main className="w-full max-w-md mx-auto px-6 pt-6 pb-[max(env(safe-area-inset-bottom),1.5rem)] space-y-3">
        {warningMessage && (
          <p className="rounded-2xl bg-reward-soft p-3.5 text-sm leading-snug" role="status">
            {warningMessage}
          </p>
        )}
        {unauthorizedDomain ? (
          <div className="rounded-2xl bg-reward-soft p-4 text-sm leading-snug space-y-2.5" role="alert">
            <p className="font-bold">Questo indirizzo non è ancora autorizzato ad accedere con Google.</p>
            <p>In Firebase, sotto Authentication, Impostazioni, Domini autorizzati, va aggiunto:</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 min-w-0 truncate rounded-lg bg-surface border border-edge px-3 py-2 text-xs">{unauthorizedDomain}</code>
              <button type="button" onClick={() => copyToClipboard(unauthorizedDomain)} className="shrink-0 h-9 px-3 rounded-full bg-primary text-on-primary text-sm font-bold cursor-pointer">
                {copiedDomain ? 'Copiato' : 'Copia'}
              </button>
            </div>
            <p>Intanto puoi usare l'app senza account.</p>
          </div>
        ) : errorMessage ? (
          <p className="rounded-2xl bg-bad-soft text-bad-ink p-3.5 text-sm font-medium leading-snug" role="alert">
            Non sono riuscito a farti entrare. {errorMessage}
          </p>
        ) : null}

        <button type="button" onClick={handleGoogleLogin} disabled={isLoggingIn} className="btn-zucca w-full text-base">
          {isLoggingIn ? 'Apro Google…' : 'Entra con Google'}
        </button>
        {onGuestLogin && (
          <button type="button" onClick={onGuestLogin} className="btn-secondary w-full text-base">
            Continua come ospite
          </button>
        )}
        <p className="text-sm text-muted text-center leading-snug pt-1">Con Google i progressi ti seguono su ogni dispositivo. Da ospite restano solo su questo.</p>
      </main>
      </div>
    </div>
  );
};
