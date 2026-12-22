import React, { useState } from 'react';
import { Download, Share, PlusSquare, X, Sparkles } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { BrandLogo } from './BrandLogo';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'compact' }) => {
  const { canPromptInstall, isIos, isInstalled, triggerInstall } = usePWAInstall();
  const [showIosModal, setShowIosModal] = useState(false);

  if (isInstalled || (!canPromptInstall && !isIos)) {
    return null;
  }

  const handleClick = async () => {
    if (canPromptInstall) {
      await triggerInstall();
    } else if (isIos) {
      setShowIosModal(true);
    }
  };

  return (
    <>
      {variant === 'compact' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[#0A5C48]/10 hover:bg-[#0A5C48]/16 dark:bg-[#5FD1B6]/15 text-[#0A5C48] dark:text-[#5FD1B6] text-xs font-semibold cursor-pointer shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Install App
        </button>
      ) : (
        <div className="bg-gradient-to-br from-[#063B2F] via-[#042B22] to-[#01221B] text-white rounded-3xl p-5 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-[#5FD1B6]/20">
          <div className="flex items-start gap-3.5">
            <BrandLogo animated className="w-12 h-12 shrink-0" />
            <div>
              <h2 className="text-base font-bold text-white inline-flex items-center gap-1.5">
                Install ShopMint App
                <Sparkles className="w-3.5 h-3.5 text-[#FFD166] shrink-0" />
              </h2>
              <p className="text-xs text-[#A8F0DC] mt-0.5 leading-relaxed">
                Add to your home screen for instant emerald launch &amp; offline grocery access.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleClick()}
            className="min-h-[44px] px-5 rounded-xl bg-[#FFD166] hover:bg-[#F5C14A] text-[#04261E] text-xs font-extrabold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer shadow-sm"
          >
            <Download className="w-4 h-4" />
            Install App
          </button>
        </div>
      )}

      {showIosModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Install on iPhone or iPad"
            className="w-full sm:max-w-md bg-[#FAF6F0] dark:bg-[#151E1B] rounded-t-3xl sm:rounded-3xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1A2421] dark:text-[#F4F1EA]">
                Install ShopMint on iOS
              </h3>
              <button
                type="button"
                onClick={() => setShowIosModal(false)}
                aria-label="Close"
                className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-[#5C6B66]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <ol className="space-y-3 text-xs text-[#1A2421] dark:text-[#E5EBF3]">
              <li className="flex items-center gap-2.5 bg-white dark:bg-[#1E2A26] p-3 rounded-xl">
                <Share className="w-4 h-4 text-[#0F5C4C] shrink-0" />
                <span>
                  1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                </span>
              </li>
              <li className="flex items-center gap-2.5 bg-white dark:bg-[#1E2A26] p-3 rounded-xl">
                <PlusSquare className="w-4 h-4 text-[#0F5C4C] shrink-0" />
                <span>
                  2. Scroll down and tap <strong>Add to Home Screen</strong>.
                </span>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIosModal(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#0F5C4C] text-white text-sm font-semibold cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
