import React from 'react';
import { ReceiptText, TrendingDown, Mic, ShieldCheck, Loader2, HardDrive, LogOut } from 'lucide-react';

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
    <div className="min-h-screen bg-[#FAF6F0] dark:bg-[#111917] flex flex-col lg:grid lg:grid-cols-12">
      {/* Left Brand & Editorial Photo Panel */}
      <div className="relative lg:col-span-7 flex flex-col justify-between overflow-hidden min-h-[300px] lg:min-h-screen bg-[#0F5C4C]">
        <img
          src="/src/assets/images/hero_indian_groceries_1797657752894.jpg"
          alt="Fresh Indian household groceries including basmati rice, toor dal, onions, tomatoes, and coriander"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#09382E]/95 via-[#09382E]/55 to-[#09382E]/35" />

        <div className="relative z-10 p-6 sm:p-10 flex items-center gap-3">
          <img
            src="/src/assets/images/shopping_hisab_mark_1797657753377.jpg"
            alt="Shopping Hisab emblem"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-xl object-cover shadow-md"
          />
          <span className="text-xl font-bold tracking-tight text-white">Shopping Hisab</span>
        </div>

        <div className="relative z-10 p-6 sm:p-10 max-w-xl">
          <p className="text-sm font-medium text-[#FAF6F0]/80 mb-2">
            Indian Household Grocery Planner
          </p>
          <h1 className="text-3xl sm:text-5xl font-extrabold text-white leading-[1.1] tracking-tight mb-4 [text-wrap:balance]">
            Every rupee planned, every bill accounted for.
          </h1>
          <p className="text-base text-[#FAF6F0]/90 leading-relaxed max-w-md">
            Free for every household. All lists, budgets, and receipts stay backed up privately inside your own Google Drive.
          </p>
        </div>
      </div>

      {/* Right Sign-In / Mandatory Drive Gate Panel */}
      <div className="lg:col-span-5 flex flex-col justify-center p-6 sm:p-12 lg:p-16">
        <div className="max-w-md w-full mx-auto">
          <h2 className="text-2xl font-bold text-[#1A2421] dark:text-[#F4F1EA] mb-2">
            {isReconnect ? 'Reconnect Google Drive' : 'Welcome to Shopping Hisab'}
          </h2>
          <p className="text-sm text-[#5C6B66] dark:text-[#A3B3AE] mb-6 leading-relaxed">
            {isReconnect ? (
              <>
                Your Google Drive session for{' '}
                <strong className="text-[#1A2421] dark:text-[#F4F1EA]">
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
              className="w-full min-h-[52px] px-6 py-3 rounded-2xl bg-[#0F5C4C] hover:bg-[#0B463A] active:scale-[0.99] text-white font-semibold text-base flex items-center justify-center gap-3 shadow-sm transition-all disabled:opacity-60 cursor-pointer"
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
                    <span className="w-6 h-6 rounded-full bg-white text-[#0F5C4C] font-extrabold text-sm flex items-center justify-center">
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
                className="w-full min-h-[46px] px-5 py-2.5 rounded-2xl bg-white dark:bg-[#192320] hover:bg-[#EFE8DD] dark:hover:bg-[#22302B] text-[#1A2421] dark:text-[#F4F1EA] border border-[#1A2421]/12 dark:border-white/12 font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <LogOut className="w-4 h-4 text-[#5C6B66] dark:text-[#A3B3AE]" />
                Sign out / Switch account
              </button>
            )}
          </div>

          <p className="mt-3 text-xs text-[#5C6B66] dark:text-[#A3B3AE] leading-relaxed">
            Google Drive permission is required to use Shopping Hisab. Check the Google Drive box when prompted.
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

          <div className="mt-8 pt-7 border-t border-[#1A2421]/10 dark:border-white/10 space-y-4">
            {FEATURES.map(({ icon: Icon, title, desc }) => (
              <div key={title} className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-white dark:bg-[#192320] text-[#0F5C4C] dark:text-[#5FD1B6] flex items-center justify-center shrink-0 shadow-sm">
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#1A2421] dark:text-[#F4F1EA]">
                    {title}
                  </h3>
                  <p className="text-xs text-[#5C6B66] dark:text-[#A3B3AE] leading-relaxed mt-0.5">
                    {desc}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-7 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5C6B66] dark:text-[#A3B3AE]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#0F5C4C] dark:text-[#5FD1B6] shrink-0" />
              Only accesses files created by this app
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenLegal('privacy')}
                className="underline hover:text-[#0F5C4C] dark:hover:text-[#5FD1B6] cursor-pointer"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => onOpenLegal('terms')}
                className="underline hover:text-[#0F5C4C] dark:hover:text-[#5FD1B6] cursor-pointer"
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
