import React, { useState, useEffect } from 'react';
import { Mascot } from '../mascot/Mascot';
import { UserProfile, VocabItem, ExerciseError, Gender } from '../types';
import { TanaManager } from '../components/TanaManager';
import { auth, isUserAdmin } from '../services/firebase';
import { NATIVE_LANGUAGES, TARGET_LANGUAGES } from '../data/languages';
import { INTEREST_OPTIONS } from '../data/interests';
import { Bell, BookOpen, ChartNoAxesColumn, Check, ChevronRight, Compass, Download, Flame, Languages, LogOut, Nut, Plus, RotateCcw, Trash2, UserRound } from 'lucide-react';
import { Sheet, Toggle } from '../ui/Sheet';
import { playSound, isHapticsEnabled, isListeningEnabled, isSoundEnabled, setHapticsEnabled, setListeningEnabled, setSoundEnabled } from '../services/sound';
import { getThemeChoice, setThemeChoice, ThemeChoice } from '../services/theme';
import { getTranslation } from '../i18n/translations';
import {
  getNotificationStatus,
  requestNotificationPermission,
  sendRaccoonNotification,
  setupDailyReminderTimer,
  registerPushNotification,
} from '../services/notifications';

interface SettingsProps {
  user: UserProfile;
  userProfiles: string[];
  vocabItems: VocabItem[];
  exerciseErrors?: ExerciseError[];
  onUpdateUser: (updated: UserProfile) => void;
  onSwitchProfile: (targetLanguage: string) => void;
  onAddNewLanguage: (targetLanguage: string) => void;
  onDeleteLanguageProfile: (targetLanguage: string) => Promise<void>;
  onDeleteItem: (itemId: string) => void;
  onDeleteExerciseError?: (errorId: string) => void;
  onResetData: () => void;
  onAdminResetData?: () => void;
  onAdminSimulateNewUser?: () => void;
  onLogout: () => void;
  onRestartTutorial?: () => void;
  onOpenProgress?: () => void;
  t?: (key: string, params?: Record<string, string | number>) => string;
}

export const Settings: React.FC<SettingsProps> = ({
  user,
  userProfiles = ['en'],
  vocabItems,
  exerciseErrors = [],
  onUpdateUser,
  onSwitchProfile,
  onAddNewLanguage,
  onDeleteLanguageProfile,
  onDeleteItem,
  onDeleteExerciseError,
  onResetData,
  onAdminResetData,
  onAdminSimulateNewUser,
  onLogout,
  onRestartTutorial,
  onOpenProgress,
  t,
}) => {
  const tr = (key: string, params?: Record<string, string | number>) =>
    t ? t(key, params) : getTranslation(key, null, params);

  // Group 1: Account state
  const currentUser = auth?.currentUser;
  const currentUserEmail = currentUser?.email;
  const isAdmin = isUserAdmin(currentUserEmail);

  const [firstName, setFirstName] = useState(user.firstName || '');
  const [lastName, setLastName] = useState(user.lastName || '');
  const [username, setUsername] = useState(user.username || '');
  const [gender, setGender] = useState<Gender>(user.gender || 'undisclosed');
  const [interessi, setInteressi] = useState<string[]>(user.interessi || []);
  const [isAccountSaved, setIsAccountSaved] = useState(false);
  const [soundActive, setSoundActive] = useState<boolean>(isSoundEnabled());
  const [hapticsActive, setHapticsActive] = useState<boolean>(isHapticsEnabled());
  const [listeningActive, setListeningActive] = useState<boolean>(isListeningEnabled());
  const [themeChoice, setThemeChoiceState] = useState<ThemeChoice>(getThemeChoice());

  const handleToggleSound = (enabled: boolean) => {
    setSoundActive(enabled);
    setSoundEnabled(enabled);
    if (enabled) playSound('correct');
  };

  const toggleInterest = (interest: string) => {
    setInteressi((prev) =>
      prev.includes(interest) ? prev.filter((i) => i !== interest) : [...prev, interest]
    );
  };

  // Interface language dropdown state
  const [showNativeDropdown, setShowNativeDropdown] = useState(false);
  const [nativeSearch, setNativeSearch] = useState('');

  // Group 2: My Languages modal state
  const [sheet, setSheet] = useState<null | 'account' | 'reminder' | 'addLang' | 'native' | 'deleteLang' | 'tana' | 'export' | 'reset' | 'adminReset' | 'simulate'>(null);
  const [testNote, setTestNote] = useState('');
  const [langToDelete, setLangToDelete] = useState<string | null>(null);
  const [isDeletingLang, setIsDeletingLang] = useState(false);

  // Group 3: Active Profile modal state
  const [showTanaManagerModal, setShowTanaManagerModal] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [showIosPwaModal, setShowIosPwaModal] = useState(false);
  const [isRegisteringReminder, setIsRegisteringReminder] = useState(false);

  // Group 4: Admin modal state
  const [showAdminResetModal, setShowAdminResetModal] = useState(false);
  const [adminConfirmInput, setAdminConfirmInput] = useState('');
  const [showSimulateNewUserModal, setShowSimulateNewUserModal] = useState(false);
  const [simulateNewUserConfirmInput, setSimulateNewUserConfirmInput] = useState('');
  const [isSimulatingNewUser, setIsSimulatingNewUser] = useState(false);

  // Sync state if user prop changes
  useEffect(() => {
    setFirstName(user.firstName || '');
    setLastName(user.lastName || '');
    setUsername(user.username || '');
    setGender(user.gender || 'undisclosed');
    setInteressi(user.interessi || []);
  }, [user.firstName, user.lastName, user.username, user.gender, user.interessi]);

  const handleSaveAccountInfo = () => {
    onUpdateUser({
      ...user,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      username: username.trim(),
      gender: gender || 'undisclosed',
      interessi,
    });
    setIsAccountSaved(true);
    setTimeout(() => setIsAccountSaved(false), 2500);
  };

  const handleNativeLanguageChange = (langCode: string) => {
    onUpdateUser({ ...user, nativeLanguage: langCode });
    setShowNativeDropdown(false);
    setNativeSearch('');
  };

  const handleToggleReminder = async (enabled: boolean) => {
    if (enabled) {
      const status = getNotificationStatus();
      if (status.isIOSDevice && !status.isStandalonePWA) {
        setShowIosPwaModal(true);
        return;
      }

      setIsRegisteringReminder(true);
      const reg = await registerPushNotification(user.userId, user.activeProfileId);
      setIsRegisteringReminder(false);

      if (reg.success) {
        onUpdateUser({ ...user, reminderEnabled: true, fcmToken: reg.token || user.fcmToken });
      } else {
        if (reg.reason === 'ios_not_standalone') {
          setShowIosPwaModal(true);
        } else {
          // Still allow enabling reminder setting locally
          onUpdateUser({ ...user, reminderEnabled: true });
        }
      }
    } else {
      onUpdateUser({ ...user, reminderEnabled: false });
    }
  };

  const handleTimeChange = (time: string) => {
    onUpdateUser({ ...user, reminderTime: time });
  };

  const handleExportJson = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify({ user, vocabItems }, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `raccoonary_backup_${user.activeProfileId}_${new Date().toISOString().split('T')[0]}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const handleExportCsv = () => {
    let csv = 'Term,Translation,SourceLang,TargetLang,Box,Origin\n';
    vocabItems.forEach((i) => {
      csv += `"${i.term}","${i.translation}","${i.sourceLang}","${i.targetLang}",${i.box},"${i.origin}"\n`;
    });
    const dataStr = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `raccoonary_vocab_${user.activeProfileId}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const confirmDeleteLanguageProfile = async () => {
    if (!langToDelete) return;
    setIsDeletingLang(true);
    try {
      await onDeleteLanguageProfile(langToDelete);
      setLangToDelete(null);
    } catch (e) {
      console.error('Failed to delete profile:', e);
    } finally {
      setIsDeletingLang(false);
    }
  };

  const activeTargetLang = TARGET_LANGUAGES.find((l) => l.code === user.activeProfileId) || {
    code: user.activeProfileId || 'en',
    name: TARGET_LANGUAGES.find((l) => l.code === user.activeProfileId)?.name || user.activeProfileId?.toUpperCase() || 'Lingua',
    flag: '🌐',
  };

  const currentNativeLang = NATIVE_LANGUAGES.find((l) => l.code === (user.nativeLanguage || 'it')) || {
    code: 'it',
    name: 'Italiano',
    flag: '🇮🇹',
  };

  const filteredNativeLangs = NATIVE_LANGUAGES.filter((l) =>
    l.name.toLowerCase().includes(nativeSearch.toLowerCase()) || l.code.toLowerCase().includes(nativeSearch.toLowerCase())
  );

  const availableLanguagesToAdd = TARGET_LANGUAGES.filter((l) => !userProfiles.includes(l.code));

  const status = getNotificationStatus();
  const notificationsOn = typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted';
  const displayName = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username || currentUser?.displayName || 'Ospite';
  const closeSheet = () => {
    setSheet(null);
    setNativeSearch('');
    setAdminConfirmInput('');
    setSimulateNewUserConfirmInput('');
  };

  const group = 'bg-surface rounded-[20px] border border-edge shadow-card divide-y divide-edge overflow-hidden';
  const heading = 'text-sm font-bold text-muted mb-2 px-1';
  const field = 'input-tana w-full h-12 text-base';
  const row = (Icon: React.ComponentType<{ className?: string }>, label: string, hint: string | null, onClick: () => void, danger = false) => (
    <button type="button" onClick={onClick} className="w-full min-h-[3.75rem] px-4 py-3 flex items-center gap-3.5 text-left cursor-pointer active:bg-ink/5">
      <span className={`shrink-0 w-10 h-10 rounded-full flex items-center justify-center ${danger ? 'bg-bad-soft text-bad-ink' : 'bg-primary/10 text-primary'}`}>
        <Icon className="w-5 h-5" />
      </span>
      <span className="flex-1 min-w-0">
        <span className={`block font-bold leading-tight ${danger ? 'text-bad-ink' : ''}`}>{label}</span>
        {hint && <span className="block text-sm text-muted leading-snug mt-0.5">{hint}</span>}
      </span>
      <ChevronRight className="w-5 h-5 shrink-0 text-muted" />
    </button>
  );
  const switchRow = (label: string, hint: string, on: boolean, onChange: (v: boolean) => void, disabled = false) => (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <div className="font-bold leading-tight">{label}</div>
        <p className="text-sm text-muted leading-snug mt-0.5">{hint}</p>
      </div>
      <Toggle on={on} label={label} onChange={onChange} disabled={disabled} />
    </div>
  );

  return (
    <div className="page lg:max-w-5xl lg:px-3 pb-28">
      {/* Who you are and how far you have come */}
      <header className="bg-tela text-[#1c2740] rounded-b-[28px] px-5 pb-5 pt-[max(env(safe-area-inset-top),1.25rem)] md:rounded-[28px] md:mt-5 md:pt-6">
        <div className="flex items-center gap-4">
          {currentUser?.photoURL ? (
            <img src={currentUser.photoURL} alt="" className="w-[4.5rem] h-[4.5rem] rounded-full border-[3px] border-white object-cover shrink-0" referrerPolicy="no-referrer" />
          ) : (
            <Mascot pose="greeting" size={84} variant="blend" disableEntrance className="shrink-0 -ml-1" />
          )}
          <div className="min-w-0">
            <h1 className="text-2xl font-bold leading-tight truncate">{displayName}</h1>
            {currentUserEmail && <p className="text-sm opacity-70 truncate">{currentUserEmail}</p>}
            <p className="text-sm font-bold mt-1">
              {activeTargetLang.flag} {activeTargetLang.name}, livello {user.livelloStudioAttivo || user.currentLevel || 'da scoprire'}
            </p>
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-2.5 mt-5">
          {[
            { Icon: Flame, value: user.streakCount || 0, label: (user.streakCount || 0) === 1 ? 'giorno di fila' : 'giorni di fila' },
            { Icon: Nut, value: user.totalAcorns || 0, label: 'ghiande' },
            { Icon: BookOpen, value: vocabItems.length, label: vocabItems.length === 1 ? 'parola' : 'parole' },
          ].map(({ Icon, value, label }) => (
            <div key={label} className="rounded-2xl bg-white/60 px-3 py-2.5">
              <dt className="sr-only">{label}</dt>
              <dd>
                <span className="flex items-center gap-1.5 text-xl font-bold tabular-nums">
                  <Icon className="w-5 h-5" />
                  {value}
                </span>
                <span className="block text-xs font-bold opacity-70 mt-0.5">{label}</span>
              </dd>
            </div>
          ))}
        </dl>
      </header>

      <div className="px-5 mt-6 space-y-7 lg:block lg:columns-2 lg:gap-8 lg:space-y-0 lg:*:mb-7 lg:*:break-inside-avoid">
        <section>
          <h2 className={heading}>Tu</h2>
          <div className={group}>
            {onOpenProgress && row(ChartNoAxesColumn, 'I tuoi progressi', 'Obiettivo del giorno, settimana, traguardi', onOpenProgress)}
            {row(UserRound, 'Nome e interessi', interessi.length ? interessi.slice(0, 3).join(', ') : 'Scegli gli argomenti che ti piacciono', () => setSheet('account'))}
            {row(Bell, 'Promemoria', user.reminderEnabled ? `Ogni giorno alle ${user.reminderTime || '20:00'}` : 'Spento', () => setSheet('reminder'))}
          </div>
        </section>

        <section>
          <h2 className={heading}>Lingue che studi</h2>
          <div className={group}>
            {userProfiles.map((code) => {
              const info = TARGET_LANGUAGES.find((l) => l.code === code) || { code, name: code.toUpperCase(), flag: '🌐' };
              const active = code === user.activeProfileId;
              return (
                <div key={code} className="flex items-center gap-1 pr-2">
                  <button
                    type="button"
                    onClick={() => !active && onSwitchProfile(code)}
                    aria-pressed={active}
                    className="flex-1 min-w-0 min-h-[3.75rem] px-4 py-3 flex items-center gap-3.5 text-left cursor-pointer active:bg-ink/5"
                  >
                    <span className="text-2xl shrink-0" aria-hidden="true">
                      {info.flag}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-bold leading-tight">{info.name}</span>
                      <span className="block text-sm text-muted">{active ? 'La stai studiando ora' : 'Tocca per passare a questa'}</span>
                    </span>
                    {active && <Check className="w-5 h-5 shrink-0 text-ok-ink" />}
                  </button>
                  {userProfiles.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setLangToDelete(code);
                        setSheet('deleteLang');
                      }}
                      className="shrink-0 w-11 h-11 rounded-full flex items-center justify-center text-muted hover:text-bad-ink cursor-pointer"
                      aria-label={`Elimina ${info.name}`}
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                  )}
                </div>
              );
            })}
            {availableLanguagesToAdd.length > 0 && row(Plus, 'Aggiungi una lingua', null, () => setSheet('addLang'))}
            {row(Languages, "Lingua dell'app", `${currentNativeLang.flag} ${currentNativeLang.name}`, () => setSheet('native'))}
          </div>
        </section>

        <section>
          <h2 className={heading}>Suoni e vibrazione</h2>
          <div className={group}>
            {switchRow('Effetti sonori', 'I suoni di risposta giusta e di fine sessione. Seguono il volume dei contenuti multimediali, non la suoneria.', soundActive, handleToggleSound)}
            {switchRow('Vibrazione', 'Un piccolo colpo quando rispondi.', hapticsActive, (v) => {
              setHapticsEnabled(v);
              setHapticsActive(v);
            })}
            {switchRow('Esercizi di ascolto', 'I dettati del ripasso, che leggono la parola ad alta voce.', listeningActive, (v) => {
              setListeningEnabled(v);
              setListeningActive(v);
            })}
          </div>
        </section>

        <section>
          <h2 className={heading}>Aspetto</h2>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-ink/6" role="group" aria-label="Aspetto">
            {([
              { id: 'light', label: 'Chiaro' },
              { id: 'dark', label: 'Scuro' },
              { id: 'auto', label: 'Automatico' },
            ] as const).map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={themeChoice === option.id}
                onClick={() => {
                  setThemeChoice(option.id);
                  setThemeChoiceState(option.id);
                }}
                className={`h-11 rounded-xl font-bold cursor-pointer transition-colors ${themeChoice === option.id ? 'bg-surface shadow-card text-ink' : 'text-muted'}`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </section>

        <section>
          <h2 className={heading}>Le tue parole</h2>
          <div className={group}>
            {row(BookOpen, 'Tutte le parole e gli errori', `${vocabItems.length} parole in ${activeTargetLang.name}, ${exerciseErrors.length} errori da ripassare`, () => setSheet('tana'))}
            {row(Download, 'Scarica una copia', 'Le tue parole in un file, per tenerle al sicuro', () => setSheet('export'))}
          </div>
        </section>

        <section>
          <h2 className={heading}>Account</h2>
          <div className={group}>
            {onRestartTutorial && row(Compass, 'Rivedi la presentazione', null, onRestartTutorial)}
            {row(RotateCcw, `Ricomincia ${activeTargetLang.name} da capo`, 'Cancella parole, errori e progressi di questa lingua', () => setSheet('reset'), true)}
            {row(LogOut, 'Esci', null, onLogout)}
          </div>
        </section>

        {isAdmin && (
          <section>
            <h2 className={heading}>Strumenti di amministrazione</h2>
            <div className={group}>
              {row(RotateCcw, 'Reset dei dati di prova', 'Azzera i dati di questo account', () => setSheet('adminReset'), true)}
              {row(UserRound, 'Simula un nuovo utente', 'Cancella tutto e riparte dal benvenuto', () => setSheet('simulate'), true)}
            </div>
          </section>
        )}
      </div>

      {/* ---------------------------------------------------------------- sheets */}
      {sheet === 'account' && (
        <Sheet title="Nome e interessi" onClose={closeSheet}>
          <form
            className="space-y-4 pb-2"
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveAccountInfo();
              closeSheet();
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-sm font-bold mb-1.5">Nome</span>
                <input type="text" value={firstName} onChange={(e) => setFirstName(e.target.value)} className={field} autoComplete="given-name" />
              </label>
              <label className="block">
                <span className="block text-sm font-bold mb-1.5">Cognome</span>
                <input type="text" value={lastName} onChange={(e) => setLastName(e.target.value)} className={field} autoComplete="family-name" />
              </label>
            </div>
            <label className="block">
              <span className="block text-sm font-bold mb-1.5">Nome utente</span>
              <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} className={field} autoComplete="nickname" />
            </label>
            <fieldset>
              <legend className="text-sm font-bold mb-1.5">Come ti devo chiamare nelle frasi</legend>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-ink/6">
                {([
                  { id: 'M', label: 'Al maschile' },
                  { id: 'F', label: 'Al femminile' },
                  { id: 'undisclosed', label: 'Neutro' },
                ] as const).map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    aria-pressed={gender === g.id}
                    onClick={() => setGender(g.id)}
                    className={`h-11 rounded-xl text-sm font-bold cursor-pointer ${gender === g.id ? 'bg-surface shadow-card text-ink' : 'text-muted'}`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-sm font-bold mb-1.5">Argomenti che ti interessano</legend>
              <p className="text-sm text-muted mb-2.5">Li uso per scegliere letture e parole.</p>
              <div className="flex flex-wrap gap-2">
                {INTEREST_OPTIONS.map((interest) => {
                  const on = interessi.includes(interest);
                  return (
                    <button
                      key={interest}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleInterest(interest)}
                      className={`h-11 px-4 rounded-full border-[1.5px] font-bold cursor-pointer ${
                        on ? 'bg-primary border-primary text-on-primary' : 'bg-surface border-edge text-ink'
                      }`}
                    >
                      {interest}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <button type="submit" className="btn-zucca w-full text-base">
              Salva
            </button>
          </form>
        </Sheet>
      )}

      {sheet === 'reminder' && (
        <Sheet title="Promemoria" onClose={closeSheet}>
          <div className={group}>
            {switchRow('Ricordami di studiare', 'Una notifica al giorno, all\u2019ora che scegli.', Boolean(user.reminderEnabled), handleToggleReminder, isRegisteringReminder)}
            {user.reminderEnabled && (
              <label className="flex items-center justify-between gap-4 px-4 py-3">
                <span className="font-bold">A che ora</span>
                <input type="time" value={user.reminderTime || '20:00'} onChange={(e) => handleTimeChange(e.target.value)} className="input-tana h-11 w-32 text-base text-center" />
              </label>
            )}
          </div>
          {user.reminderEnabled && (
            <div className="mt-4 space-y-3">
              <p className="text-sm text-muted">Notifiche su questo dispositivo: {notificationsOn ? 'attive' : 'non ancora permesse'}.</p>
              <button
                type="button"
                onClick={async () => {
                  const perm = await requestNotificationPermission();
                  if (perm === 'granted') {
                    sendRaccoonNotification('Raccoonary: notifiche attive', {
                      body: `Promemoria alle ${user.reminderTime || '20:00'}. Ti ricordo io di passare dalla tana.`,
                    });
                    setTestNote('Notifica di prova inviata.');
                  } else setTestNote('Le notifiche sono bloccate: attivale nelle impostazioni del browser per questo sito.');
                }}
                className="btn-secondary w-full text-base"
              >
                Manda una notifica di prova
              </button>
              {testNote && (
                <p className="text-sm font-medium" role="status">
                  {testNote}
                </p>
              )}
            </div>
          )}
          {status.isIOSDevice && !status.isStandalonePWA && (
            <p className="mt-4 rounded-2xl bg-reward-soft p-3.5 text-sm leading-snug">
              Su iPhone le notifiche arrivano solo se Raccoonary è sulla schermata Home: in Safari tocca Condividi, poi «Aggiungi a schermata Home», e apri l'app da lì.
            </p>
          )}
        </Sheet>
      )}

      {sheet === 'addLang' && (
        <Sheet title="Aggiungi una lingua" onClose={closeSheet}>
          <p className="text-muted mb-3">Ogni lingua ha la sua tana, il suo livello e il suo percorso.</p>
          <div className={group}>
            {availableLanguagesToAdd.map((lang) => (
              <button
                key={lang.code}
                type="button"
                onClick={() => {
                  closeSheet();
                  onAddNewLanguage(lang.code);
                }}
                className="w-full min-h-[3.5rem] px-4 py-3 flex items-center gap-3.5 text-left font-bold cursor-pointer active:bg-ink/5"
              >
                <span className="text-2xl" aria-hidden="true">
                  {lang.flag}
                </span>
                {lang.name}
              </button>
            ))}
          </div>
        </Sheet>
      )}

      {sheet === 'native' && (
        <Sheet title="Lingua dell'app" onClose={closeSheet}>
          <p className="text-muted mb-3">La lingua in cui ti spiego le cose e in cui traduci.</p>
          <input
            type="search"
            value={nativeSearch}
            onChange={(e) => setNativeSearch(e.target.value)}
            placeholder="Cerca una lingua"
            className={`${field} mb-3`}
            aria-label="Cerca una lingua"
          />
          <div className={group}>
            {filteredNativeLangs.map((lang) => {
              const on = lang.code === currentNativeLang.code;
              return (
                <button
                  key={lang.code}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    handleNativeLanguageChange(lang.code);
                    closeSheet();
                  }}
                  className="w-full min-h-[3.5rem] px-4 py-3 flex items-center gap-3.5 text-left font-bold cursor-pointer active:bg-ink/5"
                >
                  <span className="text-2xl" aria-hidden="true">
                    {lang.flag}
                  </span>
                  <span className="flex-1">{lang.name}</span>
                  {on && <Check className="w-5 h-5 text-ok-ink" />}
                </button>
              );
            })}
            {filteredNativeLangs.length === 0 && <p className="px-4 py-3 text-muted">Nessuna lingua con questo nome.</p>}
          </div>
        </Sheet>
      )}

      {sheet === 'deleteLang' && langToDelete && (
        <Sheet
          title={`Eliminare ${TARGET_LANGUAGES.find((l) => l.code === langToDelete)?.name || langToDelete.toUpperCase()}?`}
          onClose={() => {
            if (!isDeletingLang) {
              setLangToDelete(null);
              closeSheet();
            }
          }}
        >
          <p className="leading-relaxed">Spariscono le parole, gli errori e i progressi di questa lingua. Non si può tornare indietro.</p>
          <div className="space-y-2.5 mt-5">
            <button
              type="button"
              disabled={isDeletingLang}
              onClick={async () => {
                await confirmDeleteLanguageProfile();
                closeSheet();
              }}
              className="w-full h-14 rounded-2xl bg-bad text-white font-bold text-base cursor-pointer disabled:opacity-50"
            >
              {isDeletingLang ? 'Elimino…' : 'Elimina questa lingua'}
            </button>
            <button
              type="button"
              disabled={isDeletingLang}
              onClick={() => {
                setLangToDelete(null);
                closeSheet();
              }}
              className="btn-secondary w-full text-base"
            >
              Tienila
            </button>
          </div>
        </Sheet>
      )}

      {sheet === 'tana' && (
        <Sheet title="Le tue parole" onClose={closeSheet} full>
          <TanaManager vocabItems={vocabItems} exerciseErrors={exerciseErrors} onDeleteItem={onDeleteItem} onDeleteExerciseError={onDeleteExerciseError} />
        </Sheet>
      )}

      {sheet === 'export' && (
        <Sheet title="Scarica una copia" onClose={closeSheet}>
          <p className="text-muted mb-4">{vocabItems.length} parole in {activeTargetLang.name}.</p>
          <div className="space-y-2.5">
            <button type="button" onClick={handleExportCsv} className="btn-zucca w-full text-base">
              Foglio di calcolo (CSV)
            </button>
            <button type="button" onClick={handleExportJson} className="btn-secondary w-full text-base">
              Copia completa (JSON)
            </button>
          </div>
        </Sheet>
      )}

      {sheet === 'reset' && (
        <Sheet title={`Ricominciare ${activeTargetLang.name} da capo?`} onClose={closeSheet}>
          <p className="leading-relaxed">
            Cancello le parole, gli errori, il percorso e il livello di {activeTargetLang.name}. Le altre lingue e il tuo account restano. Non si può tornare indietro.
          </p>
          <div className="space-y-2.5 mt-5">
            <button
              type="button"
              onClick={() => {
                closeSheet();
                onResetData();
              }}
              className="w-full h-14 rounded-2xl bg-bad text-white font-bold text-base cursor-pointer"
            >
              Cancella {activeTargetLang.name}
            </button>
            <button type="button" onClick={closeSheet} className="btn-secondary w-full text-base">
              Tieni tutto
            </button>
          </div>
        </Sheet>
      )}

      {sheet === 'adminReset' && (
        <Sheet title="Reset dei dati di prova" onClose={closeSheet}>
          <p className="leading-relaxed">Azzera i dati di questo account. Per confermare scrivi RESET.</p>
          <input type="text" value={adminConfirmInput} onChange={(e) => setAdminConfirmInput(e.target.value)} placeholder="RESET" className={`${field} mt-4`} aria-label="Scrivi RESET per confermare" />
          <button
            type="button"
            disabled={adminConfirmInput.trim() !== 'RESET'}
            onClick={() => {
              closeSheet();
              if (onAdminResetData) onAdminResetData();
            }}
            className="w-full h-14 rounded-2xl bg-bad text-white font-bold text-base cursor-pointer disabled:opacity-40 mt-4"
          >
            Conferma il reset
          </button>
        </Sheet>
      )}

      {sheet === 'simulate' && (
        <Sheet title="Simula un nuovo utente" onClose={() => !isSimulatingNewUser && closeSheet()}>
          <p className="leading-relaxed">Cancella tutto, in ogni lingua, e riparte dalla schermata di benvenuto. Per confermare scrivi RESET.</p>
          <input
            type="text"
            value={simulateNewUserConfirmInput}
            onChange={(e) => setSimulateNewUserConfirmInput(e.target.value)}
            placeholder="RESET"
            className={`${field} mt-4`}
            aria-label="Scrivi RESET per confermare"
          />
          <button
            type="button"
            disabled={simulateNewUserConfirmInput.trim() !== 'RESET' || isSimulatingNewUser}
            onClick={async () => {
              setIsSimulatingNewUser(true);
              if (onAdminSimulateNewUser) await onAdminSimulateNewUser();
            }}
            className="w-full h-14 rounded-2xl bg-bad text-white font-bold text-base cursor-pointer disabled:opacity-40 mt-4"
          >
            {isSimulatingNewUser ? 'Elimino…' : 'Conferma il reset'}
          </button>
        </Sheet>
      )}

      {showIosPwaModal && (
        <Sheet title="Prima metti l'app sulla Home" onClose={() => setShowIosPwaModal(false)}>
          <p className="leading-relaxed">
            Su iPhone le notifiche arrivano solo alle app sulla schermata Home. In Safari tocca Condividi, poi «Aggiungi a schermata Home». Apri Raccoonary da lì e riaccendi il promemoria.
          </p>
          <button type="button" onClick={() => setShowIosPwaModal(false)} className="btn-zucca w-full text-base mt-5">
            Ho capito
          </button>
        </Sheet>
      )}
    </div>
  );
};
