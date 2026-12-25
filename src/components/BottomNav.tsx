import React from 'react';
import { Home, ShoppingBasket, History, BarChart3, User, ScanSearch } from 'lucide-react';
import type { NavTab } from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import { BrandLogo, BrandWordmark } from './BrandLogo';

interface BottomNavProps {
  activeTab: NavTab;
  onChange: (tab: NavTab) => void;
  pendingCount: number;
  hasActiveTrip?: boolean;
  onOpenProductLens?: () => void;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'shopping', label: 'Trips', icon: ShoppingBasket },
  { id: 'history', label: 'History', icon: History },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'profile', label: 'Profile', icon: User },
];

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onChange,
  pendingCount,
  hasActiveTrip = false,
  onOpenProductLens,
}) => {
  return (
    <>
      {/* Desktop Top Bar — 3-zone contract: Wordmark | 5 Nav Links | Actions */}
      <header className="hidden lg:flex sticky top-0 z-30 h-16 bg-white/94 dark:bg-[#111720]/94 backdrop-blur-md border-b border-[#111827]/7 dark:border-white/8">
        <div className="max-w-7xl w-full mx-auto px-8 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onChange('home')}
            className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight text-[#0A5C48] dark:text-[#5FD1B6] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BrandLogo animated className="w-8 h-8 shrink-0" />
            <BrandWordmark tone="auto" size="md" />
          </button>

          <nav className="flex items-center gap-7" aria-label="Primary navigation">
            {NAV_ITEMS.map(({ id, label }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChange(id)}
                  className={`relative py-2 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'text-[#0A5C48] dark:text-[#5FD1B6]'
                      : 'text-[#5B6472] dark:text-[#9CA7B5] hover:text-[#111827] dark:hover:text-white'
                  }`}
                >
                  {label}
                  {active && (
                    <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full bg-[#0A5C48] dark:bg-[#5FD1B6]" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton variant="compact" />
            {onOpenProductLens && (
              <button
                type="button"
                onClick={onOpenProductLens}
                title="Scan product with ShopMint Lens"
                aria-label="Scan product with ShopMint Lens"
                className="w-10 h-10 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-500/15 dark:hover:bg-sky-500/25 border border-sky-200/80 dark:border-sky-400/30 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              >
                <ScanSearch className="w-[18px] h-[18px]" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onChange('shopping')}
              className="px-4 py-2 min-h-[40px] rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              {hasActiveTrip ? 'Continue Trip' : 'Start Trip'}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Tab Bar — consistent 5 sections: Home, Trips, History, Reports, Profile */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/96 dark:bg-[#151C25]/96 backdrop-blur-md border-t border-[#111827]/8 dark:border-white/8 pb-safe"
      >
        <div className="grid grid-cols-5 items-center h-16 px-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            const showCount = id === 'shopping' && !active && pendingCount > 0;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onChange(id)}
                className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors cursor-pointer ${
                  active
                    ? 'text-[#0A5C48] dark:text-[#5FD1B6]'
                    : 'text-[#5B6472] dark:text-[#9CA7B5]'
                }`}
              >
                <Icon className="w-[21px] h-[21px]" />
                <span
                  className={`text-[10px] leading-none mt-1 tracking-tight ${
                    active ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {label}
                </span>
                {showCount && (
                  <span className="absolute top-1.5 right-3 min-w-[16px] h-4 px-1 rounded-full bg-[#E05A16] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {pendingCount > 99 ? '99+' : pendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
