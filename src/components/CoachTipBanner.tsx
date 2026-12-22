import React from 'react';
import { Lightbulb, X, ArrowRight, Check } from 'lucide-react';

export interface CoachTipConfig {
  step: number;
  totalSteps: number;
  title: string;
  body: string;
  actionLabel?: string;
}

interface CoachTipBannerProps {
  tip: CoachTipConfig | null;
  onNext: () => void;
  onSkip: () => void;
}

/**
 * Compact, anchored coach tooltip card for first-time users.
 * Appears directly beside/below key controls without blocking the screen.
 */
export const CoachTipBanner: React.FC<CoachTipBannerProps> = ({
  tip,
  onNext,
  onSkip,
}) => {
  if (!tip) return null;
  const isLast = tip.step >= tip.totalSteps;

  return (
    <div
      role="status"
      aria-live="polite"
      className="relative rounded-2xl bg-[#0A5C48] dark:bg-[#163A32] text-white p-4 shadow-lg shadow-[#0A5C48]/20 border border-white/15"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-[#F2A93B]/20 text-[#FFD166] flex items-center justify-center shrink-0 mt-0.5">
            <Lightbulb className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-white/75 tracking-wide">
              Quick tip {tip.step} of {tip.totalSteps}
            </p>
            <h3 className="text-sm font-bold text-white leading-snug mt-0.5">
              {tip.title}
            </h3>
            <p className="text-xs text-white/85 leading-relaxed mt-1">
              {tip.body}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onSkip}
          aria-label="Dismiss tips"
          className="min-h-[36px] min-w-[36px] -mr-1 -mt-1 rounded-lg flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center justify-between gap-3 mt-3.5 pt-3 border-t border-white/12">
        <button
          type="button"
          onClick={onSkip}
          className="text-xs font-semibold text-white/75 hover:text-white min-h-[36px] px-2 cursor-pointer"
        >
          Skip tips
        </button>
        <button
          type="button"
          onClick={onNext}
          className="min-h-[38px] px-4 rounded-xl bg-white text-[#0A5C48] hover:bg-[#F4F6F9] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          {tip.actionLabel || (isLast ? 'Got it' : 'Next tip')}
          {isLast ? <Check className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
};
