// Consistent, accessible semantic status colors (WCAG-conscious, light & dark mode).
// Always pair with a readable text label and icon — never rely on color alone.

import type { BillStatus, ItemStatus, TripWorkflowStatus } from '../types';

export type StatusTone = 'pending' | 'completed' | 'error' | 'in_progress' | 'not_started';

export const STATUS_TONE_CLASSES: Record<
  StatusTone,
  {
    badge: string;
    surface: string;
    border: string;
    text: string;
    icon: string;
  }
> = {
  // Amber — Pending / Needs Action
  pending: {
    badge:
      'bg-amber-100 text-amber-900 border border-amber-300/80 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-400/35',
    surface:
      'bg-amber-50 border border-amber-200 dark:bg-amber-500/10 dark:border-amber-400/25',
    border: 'border-amber-300 dark:border-amber-400/40',
    text: 'text-amber-900 dark:text-amber-200',
    icon: 'text-amber-700 dark:text-amber-300',
  },
  // Green — Completed / Verified
  completed: {
    badge:
      'bg-emerald-100 text-emerald-900 border border-emerald-300/80 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-400/35',
    surface:
      'bg-emerald-50 border border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-400/25',
    border: 'border-emerald-300 dark:border-emerald-400/40',
    text: 'text-emerald-900 dark:text-emerald-200',
    icon: 'text-emerald-700 dark:text-emerald-300',
  },
  // Red — Error / Calculation Mismatch
  error: {
    badge:
      'bg-red-100 text-red-900 border border-red-300/80 dark:bg-red-500/20 dark:text-red-200 dark:border-red-400/35',
    surface:
      'bg-red-50 border border-red-200 dark:bg-red-500/10 dark:border-red-400/25',
    border: 'border-red-300 dark:border-red-400/40',
    text: 'text-red-900 dark:text-red-200',
    icon: 'text-red-700 dark:text-red-300',
  },
  // Blue — In Progress
  in_progress: {
    badge:
      'bg-blue-100 text-blue-900 border border-blue-300/80 dark:bg-blue-500/20 dark:text-blue-200 dark:border-blue-400/35',
    surface:
      'bg-blue-50 border border-blue-200 dark:bg-blue-500/10 dark:border-blue-400/25',
    border: 'border-blue-300 dark:border-blue-400/40',
    text: 'text-blue-900 dark:text-blue-200',
    icon: 'text-blue-700 dark:text-blue-300',
  },
  // Neutral Grey — Not Started / Excluded
  not_started: {
    badge:
      'bg-slate-100 text-slate-700 border border-slate-300/80 dark:bg-slate-700/40 dark:text-slate-200 dark:border-slate-500/40',
    surface:
      'bg-slate-50 border border-slate-200 dark:bg-slate-800/50 dark:border-slate-700',
    border: 'border-slate-300 dark:border-slate-600',
    text: 'text-slate-700 dark:text-slate-200',
    icon: 'text-slate-500 dark:text-slate-400',
  },
};

export function getTripWorkflowTone(
  status: TripWorkflowStatus,
  hasMathError = false,
): StatusTone {
  if (hasMathError && status !== 'completed') return 'error';
  switch (status) {
    case 'completed':
    case 'ready_to_finish':
      return 'completed';
    case 'draft':
      return 'not_started';
    case 'list_incomplete':
    case 'bills_need_review':
      return 'pending';
    case 'ready_for_estimate':
    case 'estimate_reviewed':
    case 'shopping_in_progress':
      return 'in_progress';
    default:
      return 'not_started';
  }
}

export function getBillStatusTone(
  status: BillStatus,
  mathStatus?: 'passed' | 'mismatch',
): StatusTone {
  if (status === 'duplicate' || status === 'void' || status === 'excluded') {
    return 'not_started';
  }
  if (status === 'needs_correction' || status === 'failed' || mathStatus === 'mismatch') {
    return 'error';
  }
  if (status === 'verified') {
    return 'completed';
  }
  if (status === 'pending_review' || status === 'unverified' || status === 'uploaded') {
    return 'pending';
  }
  return 'pending';
}

export function getItemStatusTone(status: ItemStatus, missingDetails = false): StatusTone {
  if (missingDetails) return 'pending';
  switch (status) {
    case 'purchased':
    case 'substituted':
      return 'completed';
    case 'partial':
      return 'in_progress';
    case 'pending':
      return 'pending';
    case 'unavailable':
    case 'not_purchased':
      return 'not_started';
    default:
      return 'not_started';
  }
}
