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

/** Main navigation, placed where the thumb is. Replaces the hamburger drawer. */
export const BottomNav: React.FC<BottomNavProps> = ({ currentTab, onSelectTab, dueCount }) => {
  return (
    <nav
      aria-label="Navigazione principale"
      className="fixed bottom-0 inset-x-0 z-40 bg-surface/95 backdrop-blur border-t border-edge pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="max-w-xl mx-auto grid grid-cols-5">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = currentTab === id;
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => onSelectTab(id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full h-16 flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
                  active ? 'text-primary' : 'text-muted hover:text-ink'
                }`}
              >
                <span className={`relative flex items-center justify-center h-7 w-12 rounded-full transition-colors ${active ? 'bg-primary/12' : ''}`}>
                  <Icon className="w-[22px] h-[22px]" strokeWidth={active ? 2.4 : 2} />
                  {id === 'memorize' && dueCount > 0 && (
                    <span className="absolute -top-1 right-0 min-w-[18px] h-[18px] px-1 rounded-full bg-reward text-on-reward text-[11px] font-bold flex items-center justify-center tabular-nums">
                      {dueCount > 99 ? '99+' : dueCount}
                    </span>
                  )}
                </span>
                <span className={`text-[11px] leading-none ${active ? 'font-bold' : 'font-medium'}`}>{label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};
