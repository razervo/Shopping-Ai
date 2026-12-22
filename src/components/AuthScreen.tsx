import React from 'react';
import {
  ReceiptText,
  TrendingDown,
  Mic,
  ShieldCheck,
  Loader2,
  HardDrive,
  LogOut,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import heroGroceries from '../assets/images/hero_indian_groceries_1797657752894.jpg';
import { BrandLogo, BrandWordmark } from './BrandLogo';

interface AuthScreenProps {
  onSignIn: () => void;
  onSignOut?: () => void;
  onOpenLegal: (tab: 'privacy' | 'terms') => void;
  loading: boolean;
  loadingLabel?: string;
  error: string | null;
  mode?: 'signin' | 'reconnect';
  reconnectEmail?: string;
}

const FEATURES = [
  {
    icon: HardDrive,
    title: 'Your own Google Drive storage',
    desc: 'Every list, trip, bill, price history, and receipt photo saves privately in your own 15 GB Google Drive.',
  },
  {
    icon: Mic,
    title: 'Voice, bulk & photo list scanning',
    desc: 'Speak or paste “atta 5kg, chini 2 kilo, aloo 3kg” — instant offline parsing with zero wait.',
  },
  {
    icon: ReceiptText,
    title: 'Bill scanning & smart cross-check',
    desc: 'Photograph kirana or supermarket bills, catch ±₹1 math issues, and auto-update items in one tap.',
  },
  {
    icon: TrendingDown,
    title: 'Normalized ₹ price history',
    desc: 'Compare ₹50 per 500 g against ₹95 per kg across shops so you always spot real savings.',
  },
];

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onSignIn,
  onSignOut,
  onOpenLegal,
  loading,
  loadingLabel,
  error,
  mode = 'signin',
  reconnectEmail,
}) => {
  const isReconnect = mode === 'reconnect';

  return (
    <div className="min-h-screen bg-[#F4F6F9] dark:bg-[#0D1218] flex flex-col lg:grid lg:grid-cols-12">
      {/* Left Brand & Lively Animated Welcome Wallpaper Panel (visible on mobile & desktop) */}
      <div className="relative lg:col-span-7 flex flex-col justify-between overflow-hidden min-h-[380px] sm:min-h-[430px] lg:min-h-screen bg-[#074335]">
        {/* Layer 1: Lively breathing Ken Burns fresh groceries photograph */}
        <img
          src={heroGroceries}
          alt="Fresh Indian household groceries including basmati rice, toor dal, onions, tomatoes, and coriander"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover sm-ken-burns"
        />

        {/* Layer 2: Multi-wave emerald-mint & warm-gold drifting aurora */}
        <div
          aria-hidden="true"
          className="absolute -top-24 -right-16 w-[320px] sm:w-[460px] h-[320px] sm:h-[460px] rounded-full bg-[radial-gradient(circle,rgba(25,181,140,0.68)_0%,rgba(10,92,72,0)_70%)] blur-2xl sm-ambient-a pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-24 -left-16 w-[300px] sm:w-[440px] h-[300px] sm:h-[440px] rounded-full bg-[radial-gradient(circle,rgba(242,169,59,0.52)_0%,rgba(10,92,72,0)_70%)] blur-2xl sm-ambient-b pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute top-1/3 left-1/4 w-[240px] sm:w-[360px] h-[240px] sm:h-[360px] rounded-full bg-[radial-gradient(circle,rgba(95,209,182,0.42)_0%,rgba(10,92,72,0)_70%)] blur-2xl sm-ambient-c pointer-events-none"
        />

        {/* Measured readability scrim (>= 4.5:1 contrast across all motion frames) */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#04261E]/95 via-[#063A2E]/60 to-[#06362B]/44" />

        {/* Subtle twinkling ambient sparkles across wallpaper */}
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="sm-sparkle-1 pointer-events-none absolute top-16 right-8 sm:top-24 sm:right-20 w-5 h-5 sm:w-6 sm:h-6 text-[#FFD166] drop-shadow-[0_0_8px_rgba(255,214,102,0.8)]"
        >
          <path
            d="M12 1.5L14.6 9.4L22.5 12L14.6 14.6L12 22.5L9.4 14.6L1.5 12L9.4 9.4L12 1.5Z"
            fill="currentColor"
          />
        </svg>
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="sm-sparkle-2 pointer-events-none absolute bottom-36 right-12 sm:bottom-44 sm:right-32 w-4 h-4 text-[#A8F0DC] drop-shadow-[0_0_6px_rgba(168,240,220,0.75)]"
        >
          <path
            d="M12 1.5L14.6 9.4L22.5 12L14.6 14.6L12 22.5L9.4 14.6L1.5 12L9.4 9.4L12 1.5Z"
            fill="currentColor"
          />
        </svg>

        {/* Animated 3D Glossy Brand Logo Lockup */}
        <div className="relative z-10 p-5 sm:p-10 flex items-center gap-3.5">
          <BrandLogo animated className="w-12 h-12 sm:w-14 sm:h-14" />
          <BrandWordmark tone="dark" size="lg" animatedSparkle showSlogan />
        </div>

        {/* Layer 3: Compact floating preview cards — VISIBLE on both mobile AND desktop */}
        <div
          aria-hidden="true"
          className="relative z-10 flex sm:flex-col items-stretch sm:items-end gap-2.5 sm:gap-3.5 px-5 sm:px-10 py-2 sm:my-auto overflow-x-auto no-scrollbar pointer-events-none"
        >
          <div className="sm-float-1 rounded-2xl bg-white/14 backdrop-blur-md border border-white/22 px-3.5 py-2.5 sm:px-4 sm:py-3 text-white shadow-xl shadow-black/20 min-w-[148px] sm:max-w-[235px] sm:self-end shrink-0">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#A8F0DC]">
              <TrendingDown className="w-3.5 h-3.5 shrink-0" />
              Monthly savings
            </div>
            <p className="text-base sm:text-xl font-extrabold tabular-nums mt-0.5 whitespace-nowrap">
              ₹1,240 saved
            </p>
            <p className="text-[11px] text-white/75 hidden sm:block">vs planned estimate</p>
          </div>

          <div className="sm-float-2 rounded-2xl bg-white/14 backdrop-blur-md border border-white/22 px-3.5 py-2.5 sm:px-4 sm:py-2.5 text-white shadow-xl shadow-black/20 min-w-[152px] sm:max-w-[250px] sm:self-end sm:mr-8 shrink-0">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-[#F2A93B]/28 text-[#FFD166] flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold leading-snug whitespace-nowrap">Bill verified</p>
                <p className="text-[11px] text-white/75 tabular-nums whitespace-nowrap">18 items checked</p>
              </div>
            </div>
          </div>

          <div className="sm-float-3 rounded-2xl bg-white/14 backdrop-blur-md border border-white/22 px-3.5 py-2.5 sm:px-4 sm:py-2.5 text-white shadow-xl shadow-black/20 min-w-[156px] sm:max-w-[240px] sm:self-end sm:mr-2 shrink-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap">
              <Sparkles className="w-3.5 h-3.5 text-[#FFD166] shrink-0" />
              <span>Atta 5kg, milk 2L</span>
            </div>
            <p className="text-[11px] text-[#A8F0DC] mt-0.5 whitespace-nowrap">Voice parsed in 1 tap</p>
          </div>
        </div>

        {/* Hero Headline & Slogan */}
        <div className="relative z-10 p-5 sm:p-10 max-w-xl">
          <p className="text-xs font-semibold text-[#A8F0DC] mb-1.5">
            Smart Grocery Planner &amp; Receipt Tracker
          </p>
          <h1 className="text-3xl sm:text-5xl font-extrabold text-white leading-[1.08] tracking-tight mb-2.5 [text-wrap:balance]">
            Shop fast, shop smart.
          </h1>
          <p className="text-sm sm:text-base text-white/88 leading-relaxed max-w-md">
            Plan lists in seconds, send to WhatsApp in 1 tap, verify every bill, and back up privately in your own Google Drive.
          </p>
        </div>
      </div>

      {/* Right Sign-In / Mandatory Drive Gate Panel */}
      <div className="lg:col-span-5 flex flex-col justify-center p-6 sm:p-12 lg:p-14 sm-fade-up">
        <div className="max-w-md w-full mx-auto">
          <h2 className="text-2xl font-extrabold tracking-tight text-[#111827] dark:text-[#F3F6FA] mb-2">
            {isReconnect ? 'Reconnect Google Drive' : 'Welcome to ShopMint'}
          </h2>
          <p className="text-sm text-[#5B6472] dark:text-[#9CA7B5] mb-6 leading-relaxed">
            {isReconnect ? (
              <>
                Your Google Drive session for{' '}
                <strong className="text-[#111827] dark:text-[#F3F6FA]">
                  {reconnectEmail || 'your account'}
                </strong>{' '}
                needs permission again to keep your lists, bills, and receipts backed up safely.
              </>
            ) : (
              'Sign in with Google and allow Google Drive access so every list, bill, and receipt is saved securely in your own private Drive folder.'
            )}
          </p>

          <div className="space-y-3">
            <button
              type="button"
              onClick={onSignIn}
              disabled={loading}
              className="w-full min-h-[52px] px-6 py-3 rounded-2xl bg-[#0A5C48] hover:bg-[#074335] active:scale-[0.99] text-white font-bold text-base flex items-center justify-center gap-3 shadow-md shadow-[#0A5C48]/20 transition-all disabled:opacity-60 cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  {loadingLabel || (isReconnect ? 'Reconnecting Drive…' : 'Connecting Google & Drive…')}
                </>
              ) : (
                <>
                  {isReconnect ? (
                    <HardDrive className="w-5 h-5" />
                  ) : (
                    <span className="w-6 h-6 rounded-full bg-white text-[#0A5C48] font-extrabold text-sm flex items-center justify-center">
                      G
                    </span>
                  )}
                  {isReconnect ? 'Reconnect Google Drive' : 'Continue with Google & Drive'}
                </>
              )}
            </button>

            {isReconnect && onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                disabled={loading}
                className="w-full min-h-[46px] px-5 py-2.5 rounded-2xl bg-white dark:bg-[#151C25] hover:bg-[#F4F6F9] dark:hover:bg-[#1C2632] text-[#111827] dark:text-[#F3F6FA] border border-[#111827]/12 dark:border-white/12 font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <LogOut className="w-4 h-4 text-[#5B6472] dark:text-[#9CA7B5]" />
                Sign out / Switch account
              </button>
            )}
          </div>

          <p className="mt-3 text-xs text-[#5B6472] dark:text-[#9CA7B5] leading-relaxed">
            Google Drive permission is required to use ShopMint. Check the Google Drive box when prompted.
          </p>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-xl bg-red-50 border border-red-200 dark:bg-red-500/15 dark:border-red-400/30 text-red-900 dark:text-red-200 p-3.5 text-sm leading-snug space-y-1.5"
            >
              {error.includes('access_denied') || error.includes('403') ? (
                <>
                  <p className="font-bold">Google Drive approval needed (Error 403)</p>
                  <p className="text-xs leading-relaxed">
                    Please tap <strong>Continue with Google &amp; Drive</strong> again and allow the Google Drive permission checkbox to continue.
                  </p>
                </>
              ) : (
                <p>{error}</p>
              )}
            </div>
          )}

          <div className="mt-8 pt-7 border-t border-[#111827]/10 dark:border-white/10 space-y-4">
            {FEATURES.map(({ icon: Icon, title, desc }) => (
              <div key={title} className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-white dark:bg-[#151C25] text-[#0A5C48] dark:text-[#5FD1B6] flex items-center justify-center shrink-0 shadow-sm">
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA]">
                    {title}
                  </h3>
                  <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] leading-relaxed mt-0.5">
                    {desc}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-7 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B6472] dark:text-[#9CA7B5]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6] shrink-0" />
              Only accesses files created by this app
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenLegal('privacy')}
                className="underline hover:text-[#0A5C48] dark:hover:text-[#5FD1B6] cursor-pointer"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => onOpenLegal('terms')}
                className="underline hover:text-[#0A5C48] dark:hover:text-[#5FD1B6] cursor-pointer"
              >
                Terms
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
