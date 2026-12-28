import React from 'react';
import { House, Layers, Compass, Languages, UserRound } from 'lucide-react';

export type NavTab =
  | 'home'
  | 'translator'
  | 'settings'
  | 'memorize'
  | 'grammar'
  | 'pronunciation'
  | 'reading'
  | 'scenarios'
  | 'import'
  | 'pathway';

interface BottomNavProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  dueCount: number;
}

const TABS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }> = [
  { id: 'home', label: 'Oggi', icon: House },
  { id: 'memorize', label: 'Ripasso', icon: Layers },
  { id: 'pathway', label: 'Percorso', icon: Compass },
  { id: 'translator', label: 'Traduttore', icon: Languages },
  { id: 'settings', label: 'Profilo', icon: UserRound },
];

// The sections opened from «Oggi» belong to it: its tab stays lit while you are in one of them.
const HOME_SECTIONS: NavTab[] = ['home', 'grammar', 'reading', 'scenarios', 'import', 'pronunciation'];

/**
 * Main navigation. On a phone it sits at the bottom, where the thumb is; from tablet width up it moves to the
 * left edge (icons with a label under them), and on a computer it opens into a full side menu.
 */
export const BottomNav: React.FC<BottomNavProps> = ({ currentTab, onSelectTab, dueCount }) => {
  return (
    <nav
      aria-label="Navigazione principale"
      className="fixed z-40 bg-surface/95 backdrop-blur border-edge bottom-0 inset-x-0 border-t pb-[env(safe-area-inset-bottom)] md:inset-y-0 md:right-auto md:w-[calc(5.5rem+env(safe-area-inset-left))] md:pl-[env(safe-area-inset-left)] md:border-t-0 md:border-r md:pb-0 md:flex md:flex-col md:overflow-y-auto xl:w-[calc(15rem+env(safe-area-inset-left))]"
    >
      <div className="hidden md:flex [@media(max-height:520px)]:hidden! items-center gap-3 h-20 px-5 xl:px-6 justify-center xl:justify-start shrink-0">
        <img src="/icons/icon-192.png" alt="" className="w-11 h-11 rounded-[14px]" />
        <span className="hidden xl:block text-xl font-bold tracking-tight">Raccoonary</span>
      </div>
      <ul className="max-w-xl mx-auto grid grid-cols-5 md:max-w-none md:mx-0 md:flex md:flex-col md:gap-1 md:px-2 md:pt-2 xl:px-3">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = currentTab === id || (id === 'home' && HOME_SECTIONS.includes(currentTab));
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => onSelectTab(id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full h-16 flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors md:rounded-2xl [@media(max-height:520px)]:md:h-14 xl:h-12 xl:flex-row xl:justify-start xl:gap-3 xl:px-3 ${
                  active ? 'text-primary xl:bg-primary/10' : 'text-muted hover:text-ink md:hover:bg-ink/5'
                }`}
              >
                <span className={`relative flex items-center justify-center h-7 w-12 rounded-full transition-colors xl:w-7 ${active ? 'bg-primary/12 xl:bg-transparent' : ''}`}>
                  <Icon className="w-[22px] h-[22px]" strokeWidth={active ? 2.4 : 2} />
                  {id === 'memorize' && dueCount > 0 && (
                    <span className="absolute -top-1 right-0 min-w-[18px] h-[18px] px-1 rounded-full bg-reward text-on-reward text-[11px] font-bold flex items-center justify-center tabular-nums xl:hidden">
                      {dueCount > 99 ? '99+' : dueCount}
                    </span>
                  )}
                </span>
                <span className={`text-[11px] leading-none xl:text-base xl:flex-1 xl:text-left ${active ? 'font-bold' : 'font-medium'}`}>{label}</span>
                {id === 'memorize' && dueCount > 0 && (
                  <span className="hidden xl:flex min-w-6 h-6 px-1.5 rounded-full bg-reward text-on-reward text-xs font-bold items-center justify-center tabular-nums">
                    {dueCount > 99 ? '99+' : dueCount}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};
