import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  ReceiptText,
  ShoppingBasket,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { Bill, ShoppingItem, ShoppingList, ShoppingSession, UserProfile } from '../types';
import { TRIP_WORKFLOW_LABELS } from '../types';
import { formatDateShort, formatINR } from '../lib/units';
import { deriveTripWorkflowStatus, isBillExcluded } from '../lib/validation';
import { validateSavedBillMath } from '../lib/billMath';
import { getTripWorkflowTone, STATUS_TONE_CLASSES } from '../lib/statusTheme';
import { StatusBadge } from './StatusBadge';

interface HomeViewProps {
  profile: UserProfile | null;
  lists: ShoppingList[];
  items: ShoppingItem[];
  bills: Bill[];
  activeSession: ShoppingSession | null;
  completedSessions: ShoppingSession[];
  onStartOrContinueTrip: () => void;
  onOpenHistory: () => void;
  onOpenSession: (session: ShoppingSession) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  profile,
  lists,
  items,
  bills,
  activeSession,
  completedSessions,
  onStartOrContinueTrip,
  onOpenHistory,
  onOpenSession,
}) => {
  const now = new Date();
  const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const monthName = now.toLocaleDateString('en-IN', { month: 'long' });

  const monthlyTrips = completedSessions.filter((s) => s.tripDate.startsWith(monthPrefix));
  const monthlySpend = monthlyTrips.reduce((sum, s) => sum + s.finalActualTotal, 0);
  const monthlyEstimated = monthlyTrips.reduce((sum, s) => sum + s.estimatedTotal, 0);
  const monthlyBudget = profile?.monthlyBudget || 12000;
  const budgetPct = monthlyBudget > 0 ? Math.min(100, Math.round((monthlySpend / monthlyBudget) * 100)) : 0;
  const budgetRemaining = monthlyBudget - monthlySpend;

  const netVariance = completedSessions.reduce((sum, s) => sum + s.savingsOrOverspend, 0);
  const pendingItems = items.filter((i) => i.status === 'pending').length;
  const incompleteItems = items.filter(
    (i) => !i.name.trim() || !(Number(i.quantity) > 0) || !i.unit.trim(),
  ).length;
  const includedBills = bills.filter((b) => !isBillExcluded(b));
  const mismatchedBills = includedBills.filter(
    (b) => b.status === 'needs_correction' || validateSavedBillMath(b).status === 'mismatch',
  ).length;
  const unverifiedBills = includedBills.filter(
    (b) =>
      b.status !== 'needs_correction' &&
      validateSavedBillMath(b).status === 'passed' &&
      (b.status === 'pending_review' || b.status === 'unverified' || b.status === 'uploaded'),
  ).length;

  const totalPendingTasks = pendingItems + incompleteItems + unverifiedBills + mismatchedBills;

  const activeTripItems = activeSession
    ? items.filter(
        (i) =>
          activeSession.selectedListIds.length === 0 ||
          activeSession.selectedListIds.includes(i.listId),
      )
    : [];
  const activeTripBills = activeSession
    ? bills.filter((b) => b.sessionId === activeSession.id)
    : [];
  const activeTripHasMathError = activeTripBills.some(
    (b) => !isBillExcluded(b) && (b.status === 'needs_correction' || validateSavedBillMath(b).status === 'mismatch'),
  );
  const workflowStatus = deriveTripWorkflowStatus({
    session: activeSession,
    tripItems: activeTripItems,
    sessionBills: activeTripBills,
  });
  const activeTone = getTripWorkflowTone(workflowStatus, activeTripHasMathError);

  const firstName = (profile?.displayName || 'there').split(' ')[0];
  const localityLabel = [profile?.locality, profile?.postalCode].filter(Boolean).join(' · ');

  const ringRadius = 32;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (budgetPct / 100) * ringCircumference;

  return (
    <div className="space-y-6">
      {/* Simple greeting */}
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#111827] dark:text-[#F3F6FA]">
          Hi, {firstName}
        </h1>
        <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5">
          {monthName} grocery overview
          {localityLabel ? ` · ${localityLabel}` : ''}
        </p>
      </div>

      {/* Single dominant primary action card */}
      <section className="rounded-3xl bg-gradient-to-br from-[#0A5C48] via-[#084C3B] to-[#06382C] text-white p-6 sm:p-7 shadow-lg shadow-[#0A5C48]/18">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {activeSession ? (
                <>
                  <StatusBadge
                    tone={activeTone}
                    label={activeTripHasMathError ? 'Bill mismatch' : TRIP_WORKFLOW_LABELS[workflowStatus]}
                    size="sm"
                    iconVariant={activeTone === 'pending' ? 'alert' : 'default'}
                  />
                  <span className="text-xs font-medium text-white/80">
                    Stage {activeSession.stage} of 4
                  </span>
                </>
              ) : (
                <StatusBadge tone="not_started" label="No active trip" size="sm" />
              )}
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-balance">
              {activeSession ? activeSession.title : 'Ready for your next grocery trip?'}
            </h2>
            {activeSession && (
              <p className="text-xs text-white/80 tabular-nums">
                {formatDateShort(activeSession.tripDate)} · {activeTripItems.length} item
                {activeTripItems.length === 1 ? '' : 's'} · {activeTripBills.length} bill
                {activeTripBills.length === 1 ? '' : 's'}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onStartOrContinueTrip}
            className="min-h-[50px] px-6 rounded-xl bg-white text-[#0A5C48] hover:bg-[#F1F5F9] text-sm font-extrabold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            {activeSession ? 'Continue Your Shopping Trip' : 'Start a Shopping Trip'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* Focused Summary Grid: Monthly spending, Estimated vs Actual, Pending Work */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
        {/* Monthly spending */}
        <div className="super-card rounded-3xl p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5]">
              {monthName} spending
            </p>
            <p className="text-2xl font-extrabold tabular-nums text-[#111827] dark:text-[#F3F6FA] mt-1">
              {formatINR(monthlySpend)}
            </p>
            <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-1 tabular-nums">
              {budgetRemaining >= 0
                ? `${formatINR(budgetRemaining)} left of ${formatINR(monthlyBudget)}`
                : `${formatINR(Math.abs(budgetRemaining))} over ${formatINR(monthlyBudget)}`}
            </p>
          </div>
          <div className="relative w-[72px] h-[72px] shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 80 80" className="w-[72px] h-[72px] -rotate-90" aria-hidden="true">
              <circle cx="40" cy="40" r={ringRadius} fill="none" stroke="rgba(10,92,72,0.12)" strokeWidth="7" />
              <circle
                cx="40"
                cy="40"
                r={ringRadius}
                fill="none"
                stroke={budgetPct >= 100 ? '#DC2626' : budgetPct >= 85 ? '#D97706' : '#059669'}
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
              />
            </svg>
            <span className="absolute text-xs font-extrabold tabular-nums text-[#111827] dark:text-[#F3F6FA]">
              {budgetPct}%
            </span>
          </div>
        </div>

        {/* Estimated vs Actual */}
        <div className="super-card rounded-3xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5]">
              Estimated vs actual
            </p>
            {netVariance >= 0 ? (
              <TrendingDown className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <TrendingUp className="w-4 h-4 text-red-600 dark:text-red-400" />
            )}
          </div>
          <p className="text-2xl font-extrabold tabular-nums text-[#111827] dark:text-[#F3F6FA] mt-1">
            {netVariance >= 0
              ? `Saved ${formatINR(netVariance)}`
              : `Over ${formatINR(Math.abs(netVariance))}`}
          </p>
          <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-1 tabular-nums">
            {monthlyTrips.length > 0
              ? `${monthName}: Est. ${formatINR(monthlyEstimated)} · Actual ${formatINR(monthlySpend)}`
              : completedSessions.length > 0
              ? `Across ${completedSessions.length} completed trip${completedSessions.length === 1 ? '' : 's'}`
              : 'Complete a trip to compare budget vs spend'}
          </p>
        </div>

        {/* Pending work — distinctly highlighted in amber/red */}
        <button
          type="button"
          onClick={onStartOrContinueTrip}
          className={`rounded-3xl p-5 flex flex-col justify-between text-left cursor-pointer transition-shadow hover:shadow-md ${
            mismatchedBills > 0
              ? STATUS_TONE_CLASSES.error.surface
              : totalPendingTasks > 0
              ? STATUS_TONE_CLASSES.pending.surface
              : 'super-card'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <p className={`text-xs font-bold ${
              mismatchedBills > 0
                ? STATUS_TONE_CLASSES.error.text
                : totalPendingTasks > 0
                ? STATUS_TONE_CLASSES.pending.text
                : 'text-[#5B6472] dark:text-[#9CA7B5]'
            }`}>
              Pending work
            </p>
            {mismatchedBills > 0 ? (
              <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-300" />
            ) : totalPendingTasks > 0 ? (
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-300" />
            ) : (
              <ShoppingBasket className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            )}
          </div>
          <p className="text-2xl font-extrabold tabular-nums text-[#111827] dark:text-[#F3F6FA] mt-1">
            {totalPendingTasks === 0
              ? 'All caught up'
              : `${totalPendingTasks} pending task${totalPendingTasks === 1 ? '' : 's'}`}
          </p>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {mismatchedBills > 0 && (
              <StatusBadge tone="error" label="Bill mismatch" count={mismatchedBills} />
            )}
            {incompleteItems > 0 && (
              <StatusBadge tone="pending" label="Missing details" count={incompleteItems} iconVariant="alert" />
            )}
            {unverifiedBills > 0 && (
              <StatusBadge tone="pending" label="Bills to verify" count={unverifiedBills} />
            )}
            {pendingItems > 0 && (
              <StatusBadge tone="in_progress" label="Pending items" count={pendingItems} />
            )}
            {totalPendingTasks === 0 && (
              <StatusBadge tone="completed" label={`${lists.length} list${lists.length === 1 ? '' : 's'} ready`} />
            )}
          </div>
        </button>
      </div>

      {/* Recent Completed Trips */}
      <section>
        <div className="flex items-center justify-between mb-3 px-0.5">
          <h2 className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA]">
            Recent completed trips
          </h2>
          {completedSessions.length > 0 && (
            <button
              type="button"
              onClick={onOpenHistory}
              className="text-xs font-semibold text-[#0A5C48] dark:text-[#5FD1B6] min-h-[36px] px-2 cursor-pointer"
            >
              View all in History
            </button>
          )}
        </div>

        {completedSessions.length === 0 ? (
          <div className="super-card rounded-3xl p-6 text-center">
            <p className="text-sm font-semibold text-[#111827] dark:text-[#F3F6FA]">
              No completed trips yet
            </p>
            <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-1">
              Tap Start a Shopping Trip above to plan, estimate, shop, and save your first trip.
            </p>
          </div>
        ) : (
          <div className="super-card rounded-3xl divide-y divide-[#111827]/6 dark:divide-white/7 overflow-hidden">
            {completedSessions.slice(0, 5).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onOpenSession(s)}
                className="w-full px-4 sm:px-5 py-3.5 min-h-[64px] flex items-center gap-3.5 text-left hover:bg-[#F9FAFB] dark:hover:bg-[#1B2430] transition-colors cursor-pointer"
              >
                <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <ReceiptText className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA] truncate">
                      {s.title}
                    </p>
                    <StatusBadge tone="completed" label="Completed" />
                  </div>
                  <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5 truncate">
                    {formatDateShort(s.tripDate)} · {s.purchasedCount} item{s.purchasedCount === 1 ? '' : 's'}
                    {s.shopNames.length > 0 ? ` · ${s.shopNames[0]}` : ''}
                  </p>
                </div>
                <div className="text-right shrink-0 flex items-center gap-2">
                  <div>
                    <p className="text-sm font-extrabold tabular-nums text-[#111827] dark:text-[#F3F6FA]">
                      {formatINR(s.finalActualTotal)}
                    </p>
                    {s.savingsOrOverspend !== 0 && (
                      <p
                        className={`text-[11px] font-semibold tabular-nums ${
                          s.savingsOrOverspend > 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-300'
                        }`}
                      >
                        {s.savingsOrOverspend > 0
                          ? `Saved ${formatINR(s.savingsOrOverspend)}`
                          : `Over ${formatINR(Math.abs(s.savingsOrOverspend))}`}
                      </p>
                    )}
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#5B6472]" />
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

