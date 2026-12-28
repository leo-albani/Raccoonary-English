import React, { useState, useEffect } from 'react';
import { Mascot } from '../mascot/Mascot';
import { UserProfile, VocabItem, ExerciseError, Gender } from '../types';
import { TanaManager } from '../components/TanaManager';
import { auth, isUserAdmin } from '../services/firebase';
import { NATIVE_LANGUAGES, TARGET_LANGUAGES } from '../data/languages';
import { INTEREST_OPTIONS, INTEREST_ICONS } from '../data/interests';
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
  const [showAddLangModal, setShowAddLangModal] = useState(false);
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

  return (
    <div className="p-4 sm:p-6 max-w-3xl mx-auto space-y-8 pb-20 pt-16 sm:pt-14">
      {/* Header Banner */}
      <div className="bento-card flex flex-col sm:flex-row items-center gap-5 text-center sm:text-left">
        <Mascot pose="greeting" size={85} />
        <div>
          <div className="flex items-center gap-2 flex-wrap justify-center sm:justify-start mb-2">
            <span className="badge-leaf">{tr('settings.headerBadge')}</span>
            {isAdmin && (
              <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-ground text-primary border border-primary/30 font-mono shadow-xs">
                👑 Admin
              </span>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold font-display text-ink">
            {tr('nav.profile')}
          </h1>
          <p className="text-xs sm:text-sm text-ink/75 font-medium">
            {tr('settings.headerSub')}
          </p>
        </div>
      </div>

      {/* ==================== 1. ACCOUNT ==================== */}
      <section className="bento-card space-y-5">
        <div className="flex items-center justify-between border-b border-line/25 pb-3">
          <div className="flex items-center gap-2">
            <span className="text-xl">👤</span>
            <h2 className="text-sm font-extrabold font-display uppercase tracking-wider text-moss-ink">
              {tr('settings.section1Title')}
            </h2>
          </div>
          {isAdmin && (
            <span className="text-[10px] font-extrabold px-2.5 py-0.5 rounded-full bg-ground text-primary border border-primary/30">
              Admin
            </span>
          )}
        </div>

        {/* Read-Only Google Info Header */}
        <div className="p-3.5 rounded-2xl bg-ground border border-line/30 flex items-center gap-3">
          {currentUser?.photoURL ? (
            <img
              src={currentUser.photoURL}
              alt="Google Avatar"
              className="w-12 h-12 rounded-full border-2 border-primary object-cover"
            />
          ) : (
            <div className="w-12 h-12 rounded-full bg-moss text-on-moss flex items-center justify-center font-bold text-lg font-display">
              {(currentUserEmail || 'U')[0].toUpperCase()}
            </div>
          )}
          <div className="flex-1 min-w-0">
            <div className="text-xs font-bold text-moss-ink uppercase tracking-wider">{tr('settings.authHeader')}</div>
            <div className="text-sm font-bold text-ink truncate">
              {currentUser?.displayName || currentUserEmail || 'Utente Google'}
            </div>
            {currentUserEmail && <div className="text-xs text-ink/70 font-mono truncate">{currentUserEmail}</div>}
          </div>
        </div>

        {/* Editable User Fields */}
        <div className="space-y-3 pt-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-extrabold text-ink mb-1">{tr('settings.firstNameLabel')}</label>
              <input
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder={tr('settings.firstNamePlaceholder')}
                className="w-full p-3 rounded-xl bg-ground border border-line/30 text-xs font-medium text-ink focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-extrabold text-ink mb-1">{tr('settings.lastNameLabel')}</label>
              <input
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder={tr('settings.lastNamePlaceholder')}
                className="w-full p-3 rounded-xl bg-ground border border-line/30 text-xs font-medium text-ink focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-extrabold text-ink mb-1">{tr('settings.usernameLabel')}</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="@username"
              className="w-full p-3 rounded-xl bg-ground border border-line/30 text-xs font-medium text-ink focus:border-primary focus:outline-none font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-ink mb-1">{tr('settings.genderLabel')}</label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setGender('M')}
                className={`py-2.5 px-2 rounded-xl border font-display text-xs font-bold transition-all cursor-pointer text-center ${
                  gender === 'M'
                    ? 'border-primary bg-primary text-on-primary shadow-xs'
                    : 'border-line/30 bg-ground hover:border-primary text-ink'
                }`}
              >
                {tr('settings.genderM')}
              </button>
              <button
                type="button"
                onClick={() => setGender('F')}
                className={`py-2.5 px-2 rounded-xl border font-display text-xs font-bold transition-all cursor-pointer text-center ${
                  gender === 'F'
                    ? 'border-primary bg-primary text-on-primary shadow-xs'
                    : 'border-line/30 bg-ground hover:border-primary text-ink'
                }`}
              >
                {tr('settings.genderF')}
              </button>
              <button
                type="button"
                onClick={() => setGender('undisclosed')}
                className={`py-2.5 px-2 rounded-xl border font-display text-xs font-bold transition-all cursor-pointer text-center ${
                  gender === 'undisclosed'
                    ? 'border-primary bg-primary text-on-primary shadow-xs'
                    : 'border-line/30 bg-ground hover:border-primary text-ink'
                }`}
              >
                {tr('settings.genderUndisclosed')}
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-extrabold text-ink">
                I tuoi interessi
              </label>
              <span className="text-[11px] text-primary font-bold">
                {interessi.length > 0 ? `${interessi.length} selezionati` : 'Nessuno selezionato'}
              </span>
            </div>
            <p className="text-[11px] text-ink/75 mb-2">
              Seleziona i tuoi temi preferiti per personalizzare le letture nel Sentiero.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {INTEREST_OPTIONS.map((interest) => {
                const isSelected = interessi.includes(interest);
                return (
                  <button
                    key={interest}
                    type="button"
                    onClick={() => toggleInterest(interest)}
                    className={`py-1.5 px-2.5 rounded-xl border text-xs font-bold font-display transition-all cursor-pointer flex items-center gap-1.5 ${
                      isSelected
                        ? 'border-primary bg-primary text-on-primary shadow-xs'
                        : 'border-line/30 bg-ground hover:border-primary text-ink'
                    }`}
                  >
                    <span>{INTEREST_ICONS[interest] || '✨'}</span>
                    <span>{interest}</span>
                    {isSelected && <span className="text-[10px] font-black ml-0.5">✓</span>}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              onClick={handleSaveAccountInfo}
              className="btn-zucca py-2.5 px-5 text-xs font-black"
            >
              {tr('settings.saveAccountBtn')}
            </button>
            {isAccountSaved && <span className="text-xs font-bold text-moss-ink animate-fade-in">{tr('settings.savedCheck')}</span>}
          </div>

          {/* Tutorial Restart Button */}
          {onRestartTutorial && (
            <div className="pt-3 border-t border-line/20 flex items-center justify-between gap-3">
              <div>
                <div className="font-extrabold text-xs text-ink">{tr('settings.tutorialTitle')}</div>
                <div className="text-[11px] text-ink/70 font-medium">{tr('settings.tutorialSub')}</div>
              </div>
              <button
                type="button"
                onClick={onRestartTutorial}
                id="btn-restart-tutorial"
                className="py-2 px-3.5 rounded-xl bg-ground hover:bg-primary hover:text-on-primary text-xs font-extrabold text-primary transition-all cursor-pointer border border-primary/40 flex items-center gap-1.5 shrink-0"
              >
                <span>🦝</span>
                <span>{tr('settings.reviewTutorial')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Interface Language Selector (Searchable) */}
        <div className="border-t border-line/25 pt-4 space-y-2">
          <label className="block text-xs font-extrabold text-ink uppercase tracking-wider">
            🌐 {tr('settings.interfaceLangTitle')}
          </label>
          <p className="text-xs text-ink/75 font-medium">
            {tr('settings.interfaceLangSub')}
          </p>

          <div className="relative">
            <button
              onClick={() => setShowNativeDropdown(!showNativeDropdown)}
              className="w-full p-3.5 rounded-2xl bg-ground border-2 border-line/30 text-xs font-bold text-ink flex items-center justify-between hover:border-primary transition-all cursor-pointer shadow-xs"
            >
              <span className="flex items-center gap-2">
                <span className="text-base">{currentNativeLang.flag}</span>
                <span>{currentNativeLang.name}</span>
              </span>
              <span className="text-primary">▼</span>
            </button>

            {showNativeDropdown && (
              <div className="absolute top-full mt-2 left-0 right-0 bg-surface border-2 border-line rounded-2xl p-3 shadow-xl z-30 space-y-2 max-h-60 overflow-y-auto">
                <input
                  type="text"
                  value={nativeSearch}
                  onChange={(e) => setNativeSearch(e.target.value)}
                  placeholder={tr('settings.searchLangPlaceholder')}
                  className="w-full p-2.5 rounded-xl bg-ground border border-line/30 text-xs font-bold text-ink focus:border-primary focus:outline-none"
                  autoFocus
                />
                <div className="space-y-1">
                  {filteredNativeLangs.map((l) => (
                    <button
                      key={l.code}
                      onClick={() => handleNativeLanguageChange(l.code)}
                      className={`w-full text-left p-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition-colors cursor-pointer ${
                        l.code === user.nativeLanguage ? 'bg-primary text-on-primary' : 'hover:bg-ground text-ink'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span>{l.flag}</span>
                        <span>{l.name}</span>
                      </span>
                      {l.code === user.nativeLanguage && <span className="font-black">✓</span>}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Sounds, vibration, listening */}
        <div className="border-t border-line/25 pt-4">
          <div className="text-xs font-extrabold text-ink">Suoni e vibrazione</div>
          <ul className="mt-1 divide-y divide-line/20">
            {([
              {
                id: 'sound',
                label: 'Effetti sonori',
                hint: 'I suoni di risposta giusta, sbagliata e fine sessione. Seguono il volume dei contenuti multimediali, non la suoneria.',
                on: soundActive,
                toggle: () => handleToggleSound(!soundActive),
              },
              {
                id: 'haptics',
                label: 'Vibrazione',
                hint: 'Un piccolo colpo quando rispondi.',
                on: hapticsActive,
                toggle: () => {
                  setHapticsEnabled(!hapticsActive);
                  setHapticsActive(!hapticsActive);
                },
              },
              {
                id: 'listening',
                label: 'Esercizi di ascolto',
                hint: 'I dettati del ripasso, che leggono la parola ad alta voce.',
                on: listeningActive,
                toggle: () => {
                  setListeningEnabled(!listeningActive);
                  setListeningActive(!listeningActive);
                },
              },
            ] as const).map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-ink">{row.label}</div>
                  <p className="text-xs text-muted leading-snug mt-0.5">{row.hint}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={row.on}
                  aria-label={row.label}
                  onClick={row.toggle}
                  className={`relative shrink-0 w-12 h-7 rounded-full p-0.5 cursor-pointer transition-colors ${row.on ? 'bg-primary' : 'bg-ink/20'}`}
                >
                  <span className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${row.on ? 'translate-x-5' : ''}`} />
                </button>
              </li>
            ))}
          </ul>
        </div>

        {/* Theme */}
        <div className="border-t border-line/25 pt-4">
          <div className="text-xs font-extrabold text-ink">Aspetto</div>
          <p className="text-[11px] text-ink/70 font-medium mt-0.5">Chiaro, scuro, oppure come il telefono.</p>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-ink/6 mt-2.5">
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
                className={`h-10 rounded-xl text-sm font-bold cursor-pointer transition-colors ${
                  themeChoice === option.id ? 'bg-surface shadow-card text-ink' : 'text-muted'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {/* Logout Action */}
        <div className="border-t border-line/25 pt-4">
          <button
            onClick={onLogout}
            className="w-full py-3.5 rounded-2xl bg-ground text-ink border-2 border-line/30 font-extrabold font-display text-xs hover:border-bad hover:text-bad-ink transition-all text-center cursor-pointer shadow-xs flex items-center justify-center gap-2"
          >
            <span>🚪</span>
            <span>{tr('settings.logoutBtn')}</span>
          </button>
        </div>
      </section>

      {/* ==================== 2. LE MIE LINGUE ==================== */}
      <section className="bento-card space-y-4">
        <div className="flex items-center justify-between border-b border-line/25 pb-3">
          <div className="flex items-center gap-2">
            <span className="text-xl">🌍</span>
            <h2 className="text-sm font-extrabold font-display uppercase tracking-wider text-moss-ink">
              {tr('settings.section2Title', { count: userProfiles.length })}
            </h2>
          </div>
          <button
            onClick={() => setShowAddLangModal(true)}
            className="btn-zucca py-1.5 px-3 text-xs font-black"
          >
            <span>+</span>
            <span>{tr('settings.addLanguageBtn')}</span>
          </button>
        </div>

        <p className="text-xs text-ink/75 font-medium leading-relaxed">
          {tr('settings.section2Sub')}
        </p>

        <div className="space-y-2.5">
          {userProfiles.map((langCode) => {
            const targetInfo = TARGET_LANGUAGES.find((l) => l.code === langCode) || {
              code: langCode,
              name: langCode.toUpperCase(),
              flag: '🌐',
            };
            const isActive = langCode === user.activeProfileId;

            return (
              <div
                key={langCode}
                className={`p-3.5 rounded-2xl border-2 transition-all flex items-center justify-between gap-3 ${
                  isActive
                    ? 'bg-ground border-primary shadow-xs'
                    : 'bg-ground/60 border-line/20 hover:border-line/50 cursor-pointer'
                }`}
                onClick={() => {
                  if (!isActive) onSwitchProfile(langCode);
                }}
              >
                <div className="flex items-center gap-3">
                  <span className="text-2xl">{targetInfo.flag}</span>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-ink font-display">{targetInfo.name}</span>
                      {isActive && (
                        <span className="px-2 py-0.5 rounded-full bg-primary text-on-primary text-[10px] font-extrabold tracking-wider uppercase">
                          {tr('settings.activeBadge')}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-ink/70 font-medium">
                      {isActive
                        ? tr('settings.activeLangSub', { level: user.currentLevel || tr('settings.noTestLevel'), streak: user.streakCount || 0 })
                        : tr('settings.tapToActivate')}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {!isActive && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onSwitchProfile(langCode);
                      }}
                      className="py-1.5 px-3 rounded-xl bg-surface hover:bg-primary hover:text-on-primary text-xs font-bold text-ink transition-colors cursor-pointer border border-line/30"
                    >
                      {tr('settings.selectBtn')}
                    </button>
                  )}

                  {/* Delete Icon - disabled if only 1 profile exists */}
                  {userProfiles.length > 1 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setLangToDelete(langCode);
                      }}
                      title={tr('settings.deleteProfileTitle')}
                      className="p-2 rounded-xl text-muted hover:text-bad-ink hover:bg-bad-soft/40 transition-colors cursor-pointer"
                    >
                      🗑️
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ==================== 3. PROFILO ATTIVO ==================== */}
      <section className="bento-card space-y-5 border-2 border-line/40 bg-ground/60">
        <div className="flex items-center justify-between border-b border-line/25 pb-3">
          <div className="flex items-center gap-2">
            <span className="text-xl">{activeTargetLang.flag}</span>
            <h2 className="text-sm font-extrabold font-display uppercase tracking-wider text-moss-ink">
              {tr('settings.section3Title', { name: activeTargetLang.name })}
            </h2>
          </div>
          <span className="text-[10px] font-extrabold px-2.5 py-0.5 rounded-full bg-primary text-on-primary">
            {activeTargetLang.code.toUpperCase()}
          </span>
        </div>

        <p className="text-xs text-ink/75 font-medium leading-relaxed">
          {tr('settings.section3Sub', { name: activeTargetLang.name })}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Daily Reminder Settings */}
          <div className="p-4 rounded-2xl bg-ground border border-line/30 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-extrabold text-xs text-ink uppercase tracking-wider flex items-center gap-1.5">
                  <span>⏰</span> {tr('settings.reminderTitle')}
                </div>
                <div className="text-xs text-ink/70 font-medium">{tr('settings.reminderSub')}</div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={user.reminderEnabled}
                  onChange={(e) => handleToggleReminder(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-surface peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
              </label>
            </div>

            {user.reminderEnabled && (
              <div className="space-y-3 border-t border-line/20 pt-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-ink">{tr('settings.dailyTimeLabel')}</span>
                  <input
                    type="time"
                    value={user.reminderTime || '20:00'}
                    onChange={(e) => handleTimeChange(e.target.value)}
                    className="p-2 rounded-xl bg-surface border border-line/30 text-xs font-bold text-ink focus:border-primary focus:outline-none"
                  />
                </div>

                {/* Status & Test Button */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] font-medium text-ink/70">
                    {tr('settings.statusLabel', { status: typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted' ? tr('settings.statusActive') : tr('settings.statusNeedsPerm') })}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const perm = await requestNotificationPermission();
                      if (perm === 'granted') {
                        sendRaccoonNotification('🦝 Raccoonary — Notifiche Attive!', {
                          body: `Promemoria impostato per le ${user.reminderTime || '20:00'}. Ti ricorderemo di raccogliere le tue ghiande!`,
                        });
                      } else {
                        alert('Si prega di abilitare i permessi di notifica nelle impostazioni del browser.');
                      }
                    }}
                    className="py-1.5 px-3 rounded-xl bg-surface hover:bg-primary hover:text-on-primary text-[11px] font-bold text-primary transition-all cursor-pointer border border-primary/30"
                  >
                    {tr('settings.sendTestNotification')} 🔔
                  </button>
                </div>

                {/* iOS PWA Guidance */}
                {typeof window !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent) && (
                  <p className="text-[10px] text-ink/75 bg-surface p-2 rounded-xl border border-reward/30 leading-tight">
                    📲 <strong>Su iOS Safari:</strong> per ricevere notifiche push, aggiungi Raccoonary alla Schermata Home (tasto Condividi ➔ Aggiungi a schermata Home).
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Manage Tana (Vocabulary) */}
          <div className="p-4 rounded-2xl bg-ground border border-line/30 space-y-3 flex flex-col justify-between">
            <div>
              <div className="font-extrabold text-xs text-ink uppercase tracking-wider">📦 {tr('settings.manageTanaTitle')}</div>
              <div className="text-xs text-ink/70 font-medium">{tr('settings.savedCount', { count: vocabItems.length, name: activeTargetLang.name })}</div>
            </div>
            <button
              onClick={() => setShowTanaManagerModal(true)}
              className="w-full py-2.5 px-3 rounded-xl bg-surface hover:bg-primary hover:text-on-primary text-ink text-xs font-bold font-display transition-all cursor-pointer border border-line/30"
            >
              {tr('settings.openTanaManager', { count: vocabItems.length })}
            </button>
          </div>
        </div>

        {/* Reset Progress for active profile */}
        <div className="p-4 rounded-2xl bg-bad-soft/30 border border-bad/40 space-y-2">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-extrabold text-xs text-bad-ink uppercase tracking-wider">⚠️ {tr('settings.resetProfileTitle', { name: activeTargetLang.name })}</div>
              <div className="text-xs text-ink/70 font-medium">
                {tr('settings.resetProfileSub')}
              </div>
            </div>
            <button
              onClick={() => setShowResetModal(true)}
              className="py-2 px-3 rounded-xl bg-bad hover:bg-bad text-white text-xs font-bold font-display shadow-xs transition-all cursor-pointer"
            >
              Reset {activeTargetLang.name}
            </button>
          </div>
        </div>
      </section>

      {/* ==================== 4. STRUMENTI ADMIN ==================== */}
      {isAdmin && (
        <section className="bento-card space-y-3 border-2 border-reward/50 bg-reward/5">
          <div className="flex items-center justify-between border-b border-reward/20 pb-2">
            <h2 className="text-xs font-extrabold font-display uppercase tracking-wider text-reward-ink flex items-center gap-1.5">
              <span>🛠️</span> 4. Strumenti Admin
            </h2>
            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-reward text-on-reward">
              Riservato Admin
            </span>
          </div>
          <p className="text-xs text-ink/80 font-medium leading-relaxed">
            Strumenti avanzati di collaudo per l'amministratore. Effettua il reset dei dati di test del profilo attivo oppure simula il primissimo accesso di un nuovo utente.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              onClick={() => {
                setAdminConfirmInput('');
                setShowAdminResetModal(true);
              }}
              className="py-3 px-4 rounded-2xl bg-reward hover:bg-reward/90 text-on-reward font-extrabold font-display text-xs sm:text-sm shadow-xs transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              <span>🔄</span> Reset dati test admin
            </button>
            <button
              onClick={() => {
                setSimulateNewUserConfirmInput('');
                setShowSimulateNewUserModal(true);
              }}
              className="py-3 px-4 rounded-2xl bg-bad hover:bg-bad text-white font-extrabold font-display text-xs sm:text-sm shadow-xs transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              <span>🚀</span> Simula nuovo utente (reset totale)
            </button>
          </div>
        </section>
      )}

      {/* ==================== MODALS ==================== */}

      {/* Modal: Add New Language Profile */}
      {showAddLangModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-surface text-ink rounded-3xl p-6 max-w-sm w-full space-y-4 text-center border-2 border-line shadow-2xl">
            <Mascot pose="happy" size={90} />
            <h3 className="text-lg font-extrabold font-display text-ink">Aggiungi una nuova lingua</h3>
            <p className="text-xs text-ink/80 leading-relaxed">
              Scegli la lingua che desideri iniziare a studiare:
            </p>

            <div className="space-y-2 max-h-60 overflow-y-auto text-left pr-1">
              {availableLanguagesToAdd.length > 0 ? (
                availableLanguagesToAdd.map((lang) => (
                  <button
                    key={lang.code}
                    onClick={() => {
                      setShowAddLangModal(false);
                      onAddNewLanguage(lang.code);
                    }}
                    className="w-full p-3 rounded-2xl bg-ground hover:bg-primary hover:text-on-primary border border-line/30 text-xs font-bold text-ink flex items-center justify-between transition-all cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <span className="text-base">{lang.flag}</span>
                      <span>{lang.name}</span>
                    </span>
                    <span className="font-extrabold">+</span>
                  </button>
                ))
              ) : (
                <div className="p-4 text-xs font-bold text-moss-ink text-center">
                  Hai già aggiunto tutte le lingue disponibili! 🌟
                </div>
              )}
            </div>

            <button
              onClick={() => setShowAddLangModal(false)}
              className="w-full py-3 rounded-2xl bg-ground text-ink/80 hover:text-ink font-bold text-xs cursor-pointer border border-line/30"
            >
              Annulla
            </button>
          </div>
        </div>
      )}

      {/* Modal: Delete Language Profile Confirmation */}
      {langToDelete && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-surface text-ink rounded-3xl p-6 max-w-sm w-full space-y-4 text-center border-2 border-bad shadow-2xl">
            <Mascot pose="thinking" size={90} />
            <h3 className="text-lg font-extrabold font-display text-ink">
              Eliminare la lingua {TARGET_LANGUAGES.find((l) => l.code === langToDelete)?.name || langToDelete}?
            </h3>
            <p className="text-xs text-ink/80 leading-relaxed">
              ⚠️ <strong>Azione irreversibile:</strong> verranno cancellate definitivamente tutte le parole salvate in tana, la grammatica, le letture e i test di livello per il profilo <strong>{TARGET_LANGUAGES.find((l) => l.code === langToDelete)?.name || langToDelete}</strong>.
            </p>

            <div className="flex gap-2 pt-2">
              <button
                disabled={isDeletingLang}
                onClick={() => setLangToDelete(null)}
                className="flex-1 py-3 rounded-2xl bg-ground text-ink/80 font-bold text-xs cursor-pointer border border-line/30"
              >
                Annulla
              </button>
              <button
                disabled={isDeletingLang}
                onClick={confirmDeleteLanguageProfile}
                className="flex-1 py-3 rounded-2xl bg-bad text-white font-bold text-xs disabled:opacity-50 cursor-pointer"
              >
                {isDeletingLang ? 'Eliminazione...' : 'Sì, elimina profilo'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Tana Manager Drawer / Dialog */}
      {showTanaManagerModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-surface text-ink rounded-3xl p-6 max-w-xl w-full max-h-[85vh] overflow-y-auto space-y-4 border-2 border-line">
            <div className="flex items-center justify-between border-b border-line/30 pb-3">
              <h3 className="text-base font-extrabold font-display text-ink">
                Gestione Tana — {activeTargetLang.name} {activeTargetLang.flag}
              </h3>
              <button
                onClick={() => setShowTanaManagerModal(false)}
                className="w-8 h-8 rounded-full bg-ground text-ink font-bold text-xs shadow-xs border border-line/30 cursor-pointer flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            {/* Export buttons inside Tana Manager */}
            <div className="grid grid-cols-2 gap-2 pb-2">
              <button
                onClick={handleExportCsv}
                className="py-2.5 px-3 rounded-xl bg-ground border border-line/30 text-xs font-bold text-ink hover:bg-primary hover:text-on-primary transition-all cursor-pointer"
              >
                Esporta CSV 📊
              </button>
              <button
                onClick={handleExportJson}
                className="py-2.5 px-3 rounded-xl bg-ground border border-line/30 text-xs font-bold text-ink hover:bg-primary hover:text-on-primary transition-all cursor-pointer"
              >
                Esporta JSON 📁
              </button>
            </div>

            <TanaManager
              vocabItems={vocabItems}
              exerciseErrors={exerciseErrors}
              onDeleteItem={onDeleteItem}
              onDeleteExerciseError={onDeleteExerciseError}
            />
          </div>
        </div>
      )}

      {/* Modal: iOS PWA Installation Guidance */}
      {showIosPwaModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-surface text-ink rounded-3xl p-6 max-w-sm w-full space-y-4 text-center border-2 border-line/40 shadow-xl">
            <Mascot pose="reading" size={90} />
            <h3 className="text-lg font-extrabold font-display text-ink">
              Aggiungi alla Schermata Home 📲
            </h3>
            <p className="text-xs text-ink/80 leading-relaxed text-left bg-ground p-3 rounded-2xl border border-line/30 space-y-2">
              <span>Su iPhone e iPad, per ricevere le notifiche push quotidiane di Raccoonary:</span>
              <br />
              <strong>1.</strong> Tocca il tasto <strong>Condividi</strong> in basso in Safari (l'icona quadrata con la freccia in su ⬆️).
              <br />
              <strong>2.</strong> Scorri verso il basso e seleziona <strong>"Aggiungi a schermata Home"</strong> ➕.
              <br />
              <strong>3.</strong> Apri Raccoonary dall'icona sulla Home per attivare i promemoria!
            </p>

            <button
              onClick={() => setShowIosPwaModal(false)}
              className="btn-zucca w-full py-3 text-xs font-black"
            >
              Ho capito 🦝
            </button>
          </div>
        </div>
      )}

      {/* Modal: Active Profile Reset Confirmation */}
      {showResetModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-surface text-ink rounded-3xl p-6 max-w-sm w-full space-y-4 text-center border-2 border-bad">
            <Mascot pose="thinking" size={90} />
            <h3 className="text-lg font-extrabold font-display text-ink">
              Reset profilo {activeTargetLang.name}?
            </h3>
            <p className="text-xs text-ink/80 leading-relaxed">
              Questa azione cancellerà tutte le parole in tana, la grammatica e i test solo per la lingua <strong>{activeTargetLang.name}</strong>. Gli altri profili lingua rimarranno intatti.
            </p>

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setShowResetModal(false)}
                className="flex-1 py-3 rounded-2xl bg-ground text-ink/80 font-bold text-xs cursor-pointer border border-line/30"
              >
                Annulla
              </button>
              <button
                onClick={() => {
                  setShowResetModal(false);
                  onResetData();
                }}
                className="flex-1 py-3 rounded-2xl bg-bad text-white font-bold text-xs cursor-pointer"
              >
                Sì, cancella {activeTargetLang.name}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Admin Reset Confirmation */}
      {showAdminResetModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-surface text-ink rounded-3xl p-6 max-w-sm w-full space-y-4 text-center border-2 border-reward">
            <Mascot pose="thinking" size={90} />
            <h3 className="text-lg font-extrabold font-display text-ink">
              Reset Completo Dati Admin
            </h3>
            <p className="text-xs text-ink/80 leading-relaxed">
              Azzeramento distruttivo per test admin. Verranno eliminati tutti i documenti di vocaboli, grammatica, letture e test di livello su Firestore e in locale.
            </p>
            <p className="text-xs font-bold text-ink">
              Digita <span className="text-bad-ink font-mono underline">RESET</span> per confermare:
            </p>
            <input
              type="text"
              value={adminConfirmInput}
              onChange={(e) => setAdminConfirmInput(e.target.value)}
              placeholder="Scrivi RESET..."
              className="w-full p-3 rounded-xl bg-ground border-2 border-line/30 focus:border-reward focus:outline-none text-center font-bold text-sm text-ink"
            />

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => {
                  setShowAdminResetModal(false);
                  setAdminConfirmInput('');
                }}
                className="flex-1 py-3 rounded-2xl bg-ground text-ink/80 font-bold text-xs cursor-pointer border border-line/30"
              >
                Annulla
              </button>
              <button
                disabled={adminConfirmInput.trim() !== 'RESET'}
                onClick={() => {
                  setShowAdminResetModal(false);
                  setAdminConfirmInput('');
                  if (onAdminResetData) {
                    onAdminResetData();
                  }
                }}
                className="flex-1 py-3 rounded-2xl bg-bad text-white font-bold text-xs disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                Conferma Reset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Simulate New User Total Reset */}
      {showSimulateNewUserModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-surface text-ink rounded-3xl p-6 max-w-sm w-full space-y-4 text-center border-2 border-bad shadow-2xl">
            <Mascot pose="thinking" size={90} />
            <h3 className="text-lg font-extrabold font-display text-ink">
              Simula Nuovo Utente (Reset Totale)
            </h3>
            <p className="text-xs text-ink/80 leading-relaxed">
              🚨 <strong>Azione distruttiva:</strong> Verrà eliminato l'intero documento <code className="bg-bad-soft text-bad-ink px-1 rounded font-bold border border-bad">users/{user.userId}</code> e tutte le sottocollezioni collegate. L'app verrà riavviata al primissimo accesso (nome, lingua, onboarding e tour Rocky).
            </p>
            <p className="text-xs font-bold text-ink">
              Digita <span className="text-bad-ink font-mono underline">RESET</span> per confermare:
            </p>
            <input
              type="text"
              value={simulateNewUserConfirmInput}
              onChange={(e) => setSimulateNewUserConfirmInput(e.target.value)}
              placeholder="Scrivi RESET..."
              className="w-full p-3 rounded-xl bg-ground border-2 border-line/30 focus:border-bad focus:outline-none text-center font-bold text-sm text-ink"
            />

            <div className="flex gap-2 pt-2">
              <button
                disabled={isSimulatingNewUser}
                onClick={() => {
                  setShowSimulateNewUserModal(false);
                  setSimulateNewUserConfirmInput('');
                }}
                className="flex-1 py-3 rounded-2xl bg-ground text-ink/80 font-bold text-xs cursor-pointer border border-line/30"
              >
                Annulla
              </button>
              <button
                disabled={simulateNewUserConfirmInput.trim() !== 'RESET' || isSimulatingNewUser}
                onClick={async () => {
                  setIsSimulatingNewUser(true);
                  if (onAdminSimulateNewUser) {
                    await onAdminSimulateNewUser();
                  }
                }}
                className="flex-1 py-3 rounded-2xl bg-bad text-white font-bold text-xs disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSimulatingNewUser ? 'Eliminazione...' : 'Conferma Reset'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
