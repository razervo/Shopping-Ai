// Persistent 30-day Trash bin for deleted shopping trips (per-user in localStorage).
// Zero Firestore schema changes required; automatically prunes entries older than 30 days.

import type { DeletedTripSnapshot } from './db';

export const TRASH_RETENTION_DAYS = 30;
export const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface TrashedTripSnapshot extends DeletedTripSnapshot {
  deletedAt: number;
  expiresAt: number;
}

const TRASH_KEY_PREFIX = 'shopping_hisab_trash_v1:';

export function pruneExpiredTrash(items: TrashedTripSnapshot[], now = Date.now()): TrashedTripSnapshot[] {
  return items
    .filter((entry) => entry?.session?.id && (entry.expiresAt || 0) > now)
    .sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0))
    .slice(0, 40);
}

export function loadTrashedTrips(uid?: string | null): TrashedTripSnapshot[] {
  if (!uid || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${TRASH_KEY_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as TrashedTripSnapshot[];
    if (!Array.isArray(parsed)) return [];
    const pruned = pruneExpiredTrash(parsed);
    if (pruned.length !== parsed.length) {
      saveTrashedTrips(uid, pruned);
    }
    return pruned;
  } catch {
    return [];
  }
}

export function saveTrashedTrips(uid: string | null | undefined, items: TrashedTripSnapshot[]): void {
  if (!uid || typeof localStorage === 'undefined') return;
  try {
    const pruned = pruneExpiredTrash(items);
    localStorage.setItem(`${TRASH_KEY_PREFIX}${uid}`, JSON.stringify(pruned));
  } catch {
    // Ignore quota limits gracefully
  }
}

export function wrapDeletedTripForTrash(snapshot: DeletedTripSnapshot, now = Date.now()): TrashedTripSnapshot {
  return {
    ...snapshot,
    deletedAt: now,
    expiresAt: now + TRASH_RETENTION_MS,
  };
}

export function getDaysRemainingInTrash(expiresAt: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((expiresAt - now) / (24 * 60 * 60 * 1000)));
}
