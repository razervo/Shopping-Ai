import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Plus,
  ReceiptText,
  ScanSearch,
  Share2,
  ShoppingBasket,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  Bill,
  PantryQueueItem,
  ShoppingItem,
  ShoppingList,
  ShoppingSession,
  UserProfile,
  WhatsAppContact,
} from '../types';
import { TRIP_WORKFLOW_LABELS } from '../types';
import { formatDateShort, formatINR, guessCategory, todayISO } from '../lib/units';
import { fromPantryQueue } from '../lib/shareList';
import { deriveTripWorkflowStatus, isBillExcluded } from '../lib/validation';
import { validateSavedBillMath } from '../lib/billMath';
import { getTripWorkflowTone, STATUS_TONE_CLASSES } from '../lib/statusTheme';
import { StatusBadge } from './StatusBadge';
import { CoachTipBanner } from './CoachTipBanner';
import { ShareListSheet } from './ShareListSheet';

function addDaysISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function getCountdownLabel(isoDate?: string): string | null {
  if (!isoDate) return null;
  const today = new Date(`${todayISO()}T00:00:00`);
  const target = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const diffDays = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return 'Shopping today';
  if (diffDays === 1) return 'Shopping tomorrow';
  if (diffDays > 1) return `Shopping in ${diffDays} days`;
  return `Planned ${Math.abs(diffDays)}d ago`;
}

const STAPLE_SHORTCUTS: Array<{ name: string; quantity: number; unit: string }> = [
  { name: 'Milk', quantity: 1, unit: 'litre' },
  { name: 'Atta', quantity: 5, unit: 'kg' },
  { name: 'Onion', quantity: 2, unit: 'kg' },
  { name: 'Cooking Oil', quantity: 1, unit: 'litre' },
  { name: 'Toor Dal', quantity: 1, unit: 'kg' },
  { name: 'Sugar', quantity: 1, unit: 'kg' },
  { name: 'Eggs', quantity: 1, unit: 'dozen' },
  { name: 'Tea', quantity: 250, unit: 'g' },
];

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
  coachTipStep?: number | null;
  onCoachNext?: () => void;
  onCoachSkip?: () => void;
  pantryQueue?: PantryQueueItem[];
  onAddPantryItem?: (input: {
    name: string;
    quantity: number;
    unit: string;
    category?: string;
    urgency?: 'urgent' | 'normal';
  }) => void;
  onTogglePantryUrgency?: (id: string) => void;
  onRemovePantryItem?: (id: string) => void;
  onClearPantryQueue?: () => void;
  onMovePantryQueueToTrip?: () => Promise<void> | void;
  onUpdateNextShopDate?: (isoDate: string) => void;
  whatsappContacts?: WhatsAppContact[];
  onAddWhatsAppContact?: (input: { name: string; phone: string }) => void;
  onDeleteWhatsAppContact?: (id: string) => void;
  onNotify?: (msg: string) => void;
  onOpenProductLens?: () => void;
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
  coachTipStep = null,
  onCoachNext,
  onCoachSkip,
  pantryQueue = [],
  onAddPantryItem,
  onTogglePantryUrgency,
  onRemovePantryItem,
  onClearPantryQueue,
  onMovePantryQueueToTrip,
  onUpdateNextShopDate,
  whatsappContacts = [],
  onAddWhatsAppContact,
  onDeleteWhatsAppContact,
  onNotify,
  onOpenProductLens,
}) => {
  const [quickItem, setQuickItem] = useState('');
  const [quickQty, setQuickQty] = useState('1');
  const [quickUnit, setQuickUnit] = useState('unit');
  const [quickUrgent, setQuickUrgent] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [movingQueue, setMovingQueue] = useState(false);
  const sortedNotes = [...pantryQueue].sort((a, b) => {
    const au = a.urgency === 'urgent' ? 0 : 1;
    const bu = b.urgency === 'urgent' ? 0 : 1;
    if (au !== bu) return au - bu;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
  const urgentNoteCount = sortedNotes.filter((n) => n.urgency === 'urgent').length;
  const countdownLabel = getCountdownLabel(profile?.nextShopTargetDate);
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

  // Only count "pending items" while a shopping trip is actively in progress.
  // Between trips, saved grocery lists act cleanly as reusable templates.
  const pendingItems = activeSession
    ? activeTripItems.filter((i) => i.status === 'pending').length
    : 0;
  const incompleteItems = activeSession
    ? activeTripItems.filter(
        (i) => !i.name.trim() || !(Number(i.quantity) > 0) || !i.unit.trim(),
      ).length
    : 0;
  // Only count bills belonging to the currently active shopping trip.
  // Completed trips live in History and must not keep Home stuck in "Pending".
  const includedBills = activeTripBills.filter((b) => !isBillExcluded(b));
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

  // Randomly cycling feature banner state
  const [featureIndex, setFeatureIndex] = useState(0);
  const [showStickyNote, setShowStickyNote] = useState(false);

  const featuresList = [
    { title: '✦ Smart WhatsApp Sharing', desc: 'Send formatted grocery lists and PNG cards directly to family or vendors.' },
    { title: '✦ Multi-Format Exports', desc: 'Download executive PDFs, multi-sheet Excel (.xlsx) workbooks, and UTF-8 CSVs.' },
    { title: '✦ Local Market Price Insights', desc: 'Compare prices across local shops with auto-scrambled market insights in ₹.' },
    { title: '✦ Smart Receipt OCR Scanner', desc: 'Attach bills, scan receipts, and auto-validate item totals and taxes instantly.' },
    { title: '✦ Seamless Google Drive Sync', desc: 'Secure cloud backups that restore your grocery history across devices and TWA launches.' },
  ];

  React.useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;
    const timer = window.setInterval(() => {
      setFeatureIndex((prev) => {
        let next = Math.floor(Math.random() * featuresList.length);
        if (next === prev) next = (prev + 1) % featuresList.length;
        return next;
      });
    }, 4500);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentFeature = featuresList[featureIndex];

  return (
    <div className="space-y-5 pb-24 lg:pb-8 sm-fade-up">
      {/* Randomly animated feature highlight card */}
      <div className="rounded-2xl bg-[#0A5C48]/10 dark:bg-[#5FD1B6]/10 border border-[#0A5C48]/25 dark:border-[#5FD1B6]/25 p-4 flex items-center justify-between gap-3">
        <div key={featureIndex} className="min-w-0 space-y-0.5 sm-feature-pop">
          <p className="text-xs font-extrabold text-[#0A5C48] dark:text-[#5FD1B6]">
            {currentFeature.title}
          </p>
          <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] leading-snug">
            {currentFeature.desc}
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            setFeatureIndex((prev) => {
              let next = Math.floor(Math.random() * featuresList.length);
              if (next === prev) next = (prev + 1) % featuresList.length;
              return next;
            })
          }
          className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-xs font-bold text-[#0A5C48] dark:text-[#5FD1B6] shadow-xs cursor-pointer whitespace-nowrap shrink-0 transition-colors"
        >
          Next tip
        </button>
      </div>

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

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
            {onOpenProductLens && (
              <button
                type="button"
                onClick={onOpenProductLens}
                className="min-h-[50px] px-4 rounded-xl bg-sky-500/25 hover:bg-sky-500/35 border border-sky-200/40 text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                title="Scan a product pack or MRP tag"
              >
                <ScanSearch className="w-4 h-4" />
                <span>Lens</span>
              </button>
            )}
            <button
              type="button"
              onClick={onStartOrContinueTrip}
              className={`min-h-[50px] px-6 rounded-xl bg-white text-[#0A5C48] hover:bg-[#F1F5F9] text-sm font-extrabold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                coachTipStep === 1 ? 'ring-4 ring-[#FFD166]/80 ring-offset-2 ring-offset-[#084C3B]' : ''
              }`}
            >
              {activeSession ? 'Continue Your Shopping Trip' : 'Start a Shopping Trip'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {coachTipStep === 1 && onCoachNext && onCoachSkip && (
        <CoachTipBanner
          tip={{
            step: 1,
            totalSteps: 4,
            title: 'Start or continue a shopping trip',
            body: 'Tap the button above to create a new trip—reuse a saved list template or start fresh in seconds.',
            actionLabel: 'Next: See Trip tips',
          }}
          onNext={onCoachNext}
          onSkip={onCoachSkip}
        />
      )}

      {/* Focused Summary Grid: Monthly spending, Estimated vs Actual, Pending Work */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
        {/* Monthly spending */}
        <div className="super-card rounded-3xl p-5 h-full min-h-[124px] flex items-center justify-between gap-4">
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
        <div className="super-card rounded-3xl p-5 h-full min-h-[124px] flex flex-col justify-between">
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
          className={`rounded-3xl p-5 h-full min-h-[124px] flex flex-col justify-between text-left cursor-pointer transition-shadow hover:shadow-md ${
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
              <span className="text-xs font-medium text-[#5B6472] dark:text-[#9CA7B5]">
                {lists.length > 0
                  ? `${lists.length} saved template${lists.length === 1 ? '' : 's'} ready · ${items.length} item${items.length === 1 ? '' : 's'}`
                  : 'Ready to start your next trip'}
              </span>
            )}
          </div>
        </button>
      </div>

      {/* Quick Low-Stock Running low note — Warm Amber Sticky-Note Card (collapsed by default) */}
      {onAddPantryItem && (
        <section className="rounded-3xl overflow-hidden bg-gradient-to-b from-[#FFFBEB] to-[#FEF5D1] dark:from-[#241D12] dark:to-[#1B160F] border border-amber-300/75 dark:border-amber-500/30 shadow-sm">
          {/* Top sticky-note ribbon toggle */}
          <button
            type="button"
            onClick={() => setShowStickyNote((v) => !v)}
            aria-expanded={showStickyNote}
            className="w-full px-5 sm:px-6 py-3 bg-amber-300/65 dark:bg-amber-500/25 border-b border-amber-300/70 dark:border-amber-400/25 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-amber-300/80 dark:hover:bg-amber-500/30 transition-colors"
          >
            <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-xs font-extrabold tracking-tight text-amber-950 dark:text-amber-200">
                Kitchen sticky note
              </span>
              <span className="text-[11px] font-semibold text-amber-900/85 dark:text-amber-200/85 tabular-nums">
                {sortedNotes.length > 0
                  ? `${sortedNotes.length} noted${urgentNoteCount > 0 ? ` · ${urgentNoteCount} urgent` : ''}${countdownLabel ? ` · ${countdownLabel}` : ''}`
                  : countdownLabel || 'Quick pantry reminder'}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-950 dark:text-amber-100 shrink-0">
              {showStickyNote ? 'Collapse' : 'Open'}
              {showStickyNote ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </span>
          </button>

          {showStickyNote && (
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold tracking-tight text-amber-950 dark:text-amber-50">
                  Running low note
                </h2>
                <p className="text-xs text-amber-900/75 dark:text-amber-200/75 mt-0.5 tabular-nums">
                  {sortedNotes.length > 0
                    ? 'Reminds you automatically when you start your next trip.'
                    : 'Jot items 3–7 days ahead. We’ll remind you when you start your next trip.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {sortedNotes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShareOpen(true)}
                    aria-label="Share or download running low note"
                    title="Share & download note"
                    className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3.5 rounded-xl bg-white/90 dark:bg-[#120F0A] hover:bg-white dark:hover:bg-[#2C2315] border border-amber-300/70 dark:border-amber-500/30 text-amber-950 dark:text-amber-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Share2 className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" />
                    <span className="hidden sm:inline">Share</span>
                  </button>
                )}
                {sortedNotes.length > 0 && onMovePantryQueueToTrip && (
                  <button
                    type="button"
                    disabled={movingQueue}
                    onClick={async () => {
                      setMovingQueue(true);
                      try {
                        await onMovePantryQueueToTrip();
                      } finally {
                        setMovingQueue(false);
                      }
                    }}
                    className="min-h-[40px] px-4 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {activeSession ? 'Move to trip' : 'Start trip'}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Optional 3-day / 7-day shopping reminder window */}
            {onUpdateNextShopDate && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-[11px] font-semibold text-amber-900/80 dark:text-amber-200/80 mr-1">
                  Next shop:
                </span>
                {[
                  { label: 'In 3 days', date: addDaysISO(3) },
                  { label: 'In 7 days', date: addDaysISO(7) },
                ].map((opt) => {
                  const selected = profile?.nextShopTargetDate === opt.date;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => onUpdateNextShopDate(selected ? '' : opt.date)}
                      className={`min-h-[34px] px-3 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                        selected
                          ? 'bg-amber-900 text-amber-50 dark:bg-amber-400 dark:text-amber-950'
                          : 'bg-white/75 dark:bg-[#120F0A]/80 text-amber-950 dark:text-amber-100 border border-amber-300/60 dark:border-amber-500/25 hover:bg-white dark:hover:bg-[#2C2315]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
                {profile?.nextShopTargetDate && (
                  <button
                    type="button"
                    onClick={() => onUpdateNextShopDate('')}
                    className="min-h-[34px] px-2 text-[11px] font-semibold text-amber-900/80 dark:text-amber-200/80 hover:text-[#C24A0E] cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = quickItem.trim();
                if (!trimmed) return;
                const qtyNum = Number(quickQty);
                onAddPantryItem({
                  name: trimmed,
                  quantity: Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 1,
                  unit: quickUnit === 'unit' ? 'piece' : quickUnit,
                  category: guessCategory(trimmed),
                  urgency: quickUrgent ? 'urgent' : 'normal',
                });
                setQuickItem('');
                setQuickQty('1');
                setQuickUrgent(false);
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input
                type="text"
                value={quickItem}
                onChange={(e) => setQuickItem(e.target.value)}
                placeholder="Add low-stock item (e.g. Coriander, Coffee)"
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-white/90 dark:bg-[#120F0A] border border-amber-300/60 dark:border-amber-500/25 text-sm font-medium text-[#111827] dark:text-amber-50 placeholder:text-amber-900/45 dark:placeholder:text-amber-200/40 focus:outline-none focus:ring-2 focus:ring-amber-500/45"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  inputMode="decimal"
                  min="0.1"
                  step="any"
                  value={quickQty}
                  onChange={(e) => setQuickQty(e.target.value)}
                  aria-label="Quantity"
                  className="w-20 min-h-[44px] px-3 rounded-xl bg-white/90 dark:bg-[#120F0A] border border-amber-300/60 dark:border-amber-500/25 text-sm font-semibold tabular-nums text-center text-[#111827] dark:text-amber-50 focus:outline-none focus:ring-2 focus:ring-amber-500/45"
                />
                <select
                  value={quickUnit}
                  onChange={(e) => setQuickUnit(e.target.value)}
                  aria-label="Unit"
                  className="min-h-[44px] px-3 rounded-xl bg-white/90 dark:bg-[#120F0A] border border-amber-300/60 dark:border-amber-500/25 text-xs font-semibold text-[#111827] dark:text-amber-50 focus:outline-none focus:ring-2 focus:ring-amber-500/45"
                >
                  <option value="unit">piece</option>
                  <option value="kg">kg</option>
                  <option value="g">g</option>
                  <option value="litre">litre</option>
                  <option value="packet">packet</option>
                  <option value="dozen">dozen</option>
                </select>
                <button
                  type="button"
                  onClick={() => setQuickUrgent((v) => !v)}
                  aria-pressed={quickUrgent}
                  className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                    quickUrgent
                      ? 'bg-[#E05A16] border-[#E05A16] text-white'
                      : 'bg-white/85 dark:bg-[#120F0A] border-amber-300/60 dark:border-amber-500/25 text-amber-950 dark:text-amber-100'
                  }`}
                >
                  {quickUrgent ? 'Urgent' : 'Next trip'}
                </button>
                <button
                  type="submit"
                  disabled={!quickItem.trim()}
                  className="min-h-[44px] px-4 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Add
                </button>
              </div>
            </form>

            {/* 1-tap staple shortcuts */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {STAPLE_SHORTCUTS.map((s) => {
                const alreadyQueued = pantryQueue.some(
                  (q) => q.name.trim().toLowerCase() === s.name.toLowerCase(),
                );
                return (
                  <button
                    key={s.name}
                    type="button"
                    disabled={alreadyQueued}
                    onClick={() =>
                      onAddPantryItem({
                        name: s.name,
                        quantity: s.quantity,
                        unit: s.unit,
                        category: guessCategory(s.name),
                      })
                    }
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer border ${
                      alreadyQueued
                        ? 'bg-[#0A5C48]/12 border-[#0A5C48]/25 text-[#0A5C48] dark:bg-[#5FD1B6]/15 dark:border-[#5FD1B6]/25 dark:text-[#5FD1B6] cursor-default'
                        : 'bg-white/75 dark:bg-[#120F0A]/80 border-amber-300/60 dark:border-amber-500/25 text-amber-950 dark:text-amber-100 hover:bg-white dark:hover:bg-[#2C2315]'
                    }`}
                  >
                    {alreadyQueued ? `${s.name} ✓` : `+ ${s.name}`}
                  </button>
                );
              })}
            </div>

            {sortedNotes.length > 0 && (
              <div className="divide-y divide-amber-400/35 dark:divide-amber-500/20">
                {sortedNotes.map((item) => {
                  const isUrgent = item.urgency === 'urgent';
                  return (
                    <div
                      key={item.id}
                      className="py-2.5 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-amber-950 dark:text-amber-50 truncate">
                          {item.name}
                        </p>
                        <p className="text-xs text-amber-900/75 dark:text-amber-200/75 tabular-nums">
                          {item.quantity} {item.unit} · {item.category}
                          {isUrgent && (
                            <span className="font-bold text-[#C24A0E] dark:text-[#FFB48C]">
                              {' '}
                              · Urgent
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {onTogglePantryUrgency && (
                          <button
                            type="button"
                            onClick={() => onTogglePantryUrgency(item.id)}
                            aria-label={`Mark ${item.name} as ${isUrgent ? 'next trip' : 'urgent'}`}
                            className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap border ${
                              isUrgent
                                ? 'bg-[#E05A16]/15 border-[#E05A16]/30 text-[#9B3E0E] dark:bg-[#E05A16]/25 dark:border-[#E05A16]/40 dark:text-[#FFB48C]'
                                : 'bg-white/75 dark:bg-[#120F0A]/80 border-amber-300/60 dark:border-amber-500/25 text-amber-950 dark:text-amber-100 hover:bg-white dark:hover:bg-[#2C2315]'
                            }`}
                          >
                            {isUrgent ? 'Urgent' : 'Next trip'}
                          </button>
                        )}
                        {onRemovePantryItem && (
                          <button
                            type="button"
                            onClick={() => onRemovePantryItem(item.id)}
                            aria-label={`Remove ${item.name}`}
                            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-amber-900/70 dark:text-amber-200/70 hover:text-[#C24A0E] hover:bg-white/70 dark:hover:bg-white/10 cursor-pointer shrink-0"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {onClearPantryQueue && sortedNotes.length > 1 && (
                  <div className="pt-2.5 flex justify-end">
                    <button
                      type="button"
                      onClick={onClearPantryQueue}
                      className="text-xs font-semibold text-amber-900/80 dark:text-amber-200/80 hover:text-[#C24A0E] min-h-[36px] px-2 cursor-pointer"
                    >
                      Clear note
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          )}
        </section>
      )}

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

      {/* Note-only share sheet for Running low */}
      <ShareListSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title={countdownLabel ? `Running Low Note · ${countdownLabel}` : 'Running Low Note'}
        mode="list"
        items={fromPantryQueue(sortedNotes)}
        contacts={whatsappContacts}
        onAddContact={onAddWhatsAppContact}
        onDeleteContact={onDeleteWhatsAppContact}
        onCopied={onNotify}
      />
    </div>
  );
};

