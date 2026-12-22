import {
  type ActualPurchase,
  type Bill,
  type EstimateVersion,
  type LocalQuote,
  type PantryQueueItem,
  type PriceHistoryEntry,
  type ShoppingItem,
  type ShoppingList,
  type ShoppingSession,
  type UserProfile,
  type WhatsAppContact,
} from '../types';
import { computeTripAccountingPaise, fromPaise } from './money';
import { makeItemKey, makeSafeId, normalizePrice, todayISO } from './units';

export const GUEST_USER_UID = 'local_guest';
const GUEST_MODE_FLAG_KEY = 'shopping_hisab_guest_mode_v1';
const WORKSPACE_IDB_NAME = 'shopping_hisab_workspace_v1';
const STORE_WORKSPACES = 'workspaces';

export interface DriveWorkspaceSnapshot {
  schemaVersion: 1;
  updatedAtMs: number;
  userEmail: string;
  profile: UserProfile | null;
  lists: ShoppingList[];
  items: ShoppingItem[];
  sessions: ShoppingSession[];
  bills: Bill[];
  priceHistory: PriceHistoryEntry[];
  localQuotes: LocalQuote[];
  estimateVersions: EstimateVersion[];
  purchasesBySession: Record<string, ActualPurchase[]>;
  pantryQueue?: PantryQueueItem[];
  whatsappContacts?: WhatsAppContact[];
}

export interface StoredWorkspaceRecord {
  uid: string;
  snapshot: DriveWorkspaceSnapshot;
  pendingDriveSync: boolean;
  lastDriveSyncMs: number;
  driveDataFileId: string;
}

export function isGuestModeSelected(): boolean {
  try {
    return localStorage.getItem(GUEST_MODE_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

export function setGuestModeSelected(enabled: boolean): void {
  try {
    if (enabled) {
      localStorage.setItem(GUEST_MODE_FLAG_KEY, '1');
    } else {
      localStorage.removeItem(GUEST_MODE_FLAG_KEY);
    }
  } catch {
    // Ignore storage unavailability
  }
}

export function createDefaultGuestProfile(): UserProfile {
  return {
    ownerId: GUEST_USER_UID,
    displayName: 'Household',
    email: '',
    photoURL: '',
    currency: 'INR',
    preferredUnits: 'metric',
    language: 'en',
    theme: 'light',
    monthlyBudget: 12000,
    defaultShop: '',
  };
}

function sanitizeValue<T>(val: T): T {
  if (val === null || val === undefined) return val;
  if (typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeValue(item)) as unknown as T;
  }
  const maybeTs = val as { toMillis?: () => number; seconds?: number };
  if (typeof maybeTs.toMillis === 'function') {
    return maybeTs.toMillis() as unknown as T;
  }
  if (typeof maybeTs.seconds === 'number' && Object.keys(val).length <= 2) {
    return (maybeTs.seconds * 1000) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (v !== undefined && typeof v !== 'function') {
      out[k] = sanitizeValue(v);
    }
  }
  return out as T;
}

export function extractTimestampMs(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object') {
    const obj = val as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return 0;
}

export function buildWorkspaceSnapshot(params: {
  userEmail?: string;
  updatedAtMs?: number;
  profile: UserProfile | null;
  lists: ShoppingList[];
  items: ShoppingItem[];
  sessions: ShoppingSession[];
  bills: Bill[];
  priceHistory: PriceHistoryEntry[];
  localQuotes: LocalQuote[];
  estimateVersions: EstimateVersion[];
  purchasesBySession: Record<string, ActualPurchase[]>;
  pantryQueue?: PantryQueueItem[];
  whatsappContacts?: WhatsAppContact[];
}): DriveWorkspaceSnapshot {
  return sanitizeValue({
    schemaVersion: 1,
    updatedAtMs: params.updatedAtMs ?? Date.now(),
    userEmail: params.userEmail || params.profile?.email || '',
    profile: params.profile,
    lists: params.lists,
    items: params.items,
    sessions: params.sessions,
    bills: params.bills,
    priceHistory: params.priceHistory,
    localQuotes: params.localQuotes,
    estimateVersions: params.estimateVersions,
    purchasesBySession: params.purchasesBySession,
    pantryQueue: params.pantryQueue || [],
    whatsappContacts: params.whatsappContacts || [],
  });
}

function mergeById<T extends { id: string; updatedAt?: unknown }>(
  primary: T[] | undefined,
  secondary: T[] | undefined,
): T[] {
  const map = new Map<string, T>();
  for (const item of Array.isArray(secondary) ? secondary : []) {
    if (item && item.id) map.set(item.id, item);
  }
  for (const item of Array.isArray(primary) ? primary : []) {
    if (!item || !item.id) continue;
    const prev = map.get(item.id);
    if (!prev) {
      map.set(item.id, item);
      continue;
    }
    const tPrimary = extractTimestampMs(item.updatedAt);
    const tPrev = extractTimestampMs(prev.updatedAt);
    map.set(item.id, tPrev > tPrimary ? prev : item);
  }
  return Array.from(map.values());
}

/**
 * Deterministic merge between local IndexedDB workspace and Google Drive JSON backup.
 * Retains records from both sides, preferring whichever side updated each record more recently
 * and preserving completed trip status when merging sessions.
 */
export function mergeWorkspaceSnapshots(
  local: DriveWorkspaceSnapshot | null,
  remote: DriveWorkspaceSnapshot | null,
): DriveWorkspaceSnapshot | null {
  if (!local && !remote) return null;
  if (!local) return sanitizeValue(remote);
  if (!remote) return sanitizeValue(local);

  const localIsNewer = (local.updatedAtMs || 0) >= (remote.updatedAtMs || 0);
  const newer = localIsNewer ? local : remote;
  const older = localIsNewer ? remote : local;

  const mergedSessions = mergeById(newer.sessions || [], older.sessions || []).map((s) => {
    const alt = (older.sessions || []).find((o) => o.id === s.id);
    if (alt?.status === 'completed' && s.status !== 'completed') return alt;
    return s;
  });
  mergedSessions.sort((a, b) => (b.tripDate || '').localeCompare(a.tripDate || ''));

  const mergedLists = mergeById(newer.lists || [], older.lists || []).sort(
    (a, b) => (a.sortOrder || 0) - (b.sortOrder || 0),
  );

  const mergedBills = mergeById(newer.bills || [], older.bills || []).sort((a, b) =>
    (b.purchaseDate || '').localeCompare(a.purchaseDate || ''),
  );

  const purchasesBySession: Record<string, ActualPurchase[]> = {
    ...(older.purchasesBySession || {}),
  };
  for (const [sid, list] of Object.entries(newer.purchasesBySession || {})) {
    const existing = purchasesBySession[sid] || [];
    purchasesBySession[sid] = mergeById(list, existing);
  }

  return sanitizeValue({
    schemaVersion: 1,
    updatedAtMs: Math.max(local.updatedAtMs || 0, remote.updatedAtMs || 0),
    userEmail: newer.userEmail || older.userEmail || '',
    profile: newer.profile
      ? { ...(older.profile || {}), ...newer.profile }
      : older.profile || null,
    lists: mergedLists,
    items: mergeById(newer.items || [], older.items || []),
    sessions: mergedSessions,
    bills: mergedBills,
    priceHistory: mergeById(
      newer.priceHistory as Array<PriceHistoryEntry & { updatedAt?: unknown }>,
      older.priceHistory as Array<PriceHistoryEntry & { updatedAt?: unknown }>,
    ),
    localQuotes: mergeById(
      newer.localQuotes as Array<LocalQuote & { updatedAt?: unknown }>,
      older.localQuotes as Array<LocalQuote & { updatedAt?: unknown }>,
    ),
    estimateVersions: mergeById(
      newer.estimateVersions as Array<EstimateVersion & { updatedAt?: unknown }>,
      older.estimateVersions as Array<EstimateVersion & { updatedAt?: unknown }>,
    ),
    purchasesBySession,
    pantryQueue: mergeById(newer.pantryQueue || [], older.pantryQueue || []),
    whatsappContacts: mergeById(newer.whatsappContacts || [], older.whatsappContacts || []),
  });
}

function openWorkspaceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(WORKSPACE_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_WORKSPACES)) {
        db.createObjectStore(STORE_WORKSPACES, { keyPath: 'uid' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadWorkspaceFromIDB(uid: string): Promise<StoredWorkspaceRecord | null> {
  if (!uid || typeof indexedDB === 'undefined') return null;
  try {
    const db = await openWorkspaceDb();
    return await new Promise<StoredWorkspaceRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_WORKSPACES, 'readonly');
      const req = tx.objectStore(STORE_WORKSPACES).get(uid);
      req.onsuccess = () => resolve((req.result as StoredWorkspaceRecord) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveWorkspaceToIDB(record: StoredWorkspaceRecord): Promise<void> {
  if (!record.uid || typeof indexedDB === 'undefined') return;
  try {
    const db = await openWorkspaceDb();
    const cleanRecord: StoredWorkspaceRecord = {
      ...record,
      snapshot: sanitizeValue(record.snapshot),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_WORKSPACES, 'readwrite');
      tx.objectStore(STORE_WORKSPACES).put(cleanRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('Could not persist workspace in IndexedDB:', err);
  }
}

export async function clearWorkspaceFromIDB(uid: string): Promise<void> {
  if (!uid || typeof indexedDB === 'undefined') return;
  try {
    const db = await openWorkspaceDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_WORKSPACES, 'readwrite');
      tx.objectStore(STORE_WORKSPACES).delete(uid);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Pure client-side trip completion calculator matching Firebase batch semantics
 * so IndexedDB + Google Drive users get identical purchase snapshots, price history,
 * integer-paise trip totals, and item resets with zero Firestore writes.
 */
export function computeCompletedTripLocal(
  uid: string,
  session: ShoppingSession,
  tripItems: ShoppingItem[],
  opts: {
    finalActualTotal: number;
    finalAdjustmentNote: string;
    billCount: number;
    unverifiedBillCount: number;
    sessionBills?: Bill[];
    resetPurchasedItems?: boolean;
  },
): {
  completedSession: ShoppingSession;
  purchases: ActualPurchase[];
  newPriceHistory: PriceHistoryEntry[];
  resetItemIds: string[];
} {
  const purchasedItems = tripItems.filter(
    (i) => i.status === 'purchased' || i.status === 'partial' || i.status === 'substituted',
  );
  const pendingItems = tripItems.filter((i) => i.status === 'pending' || i.status === 'unavailable');

  const accounting = computeTripAccountingPaise({
    items: tripItems,
    bills: opts.sessionBills || [],
  });
  const estimatedTotal = fromPaise(accounting.estimatedTotalPaise);
  const calculatedActualTotal = fromPaise(accounting.calculatedActualPaise);
  const finalActualTotal = Number(Math.max(0, Number(opts.finalActualTotal) || 0).toFixed(2));
  const savingsOrOverspend = Number((estimatedTotal - finalActualTotal).toFixed(2));
  const shopNames = Array.from(
    new Set([
      ...purchasedItems.map((i) => i.shopName.trim()).filter(Boolean),
      ...(opts.sessionBills || [])
        .filter((b) => b.includedInActual !== false && b.status !== 'duplicate' && b.status !== 'void')
        .map((b) => b.shopName.trim())
        .filter(Boolean),
    ]),
  ).slice(0, 30);

  const nowMs = Date.now();
  const purchases: ActualPurchase[] = [];
  const newPriceHistory: PriceHistoryEntry[] = [];
  const resetItemIds: string[] = [];

  for (const item of tripItems) {
    const isBought =
      item.status === 'purchased' || item.status === 'partial' || item.status === 'substituted';
    const qtyUsed = item.actualQuantity > 0 ? item.actualQuantity : item.quantity;

    purchases.push({
      id: `pur_${item.id}`.slice(0, 120),
      ownerId: uid,
      sessionId: session.id,
      sourceItemId: item.id,
      itemName: item.name,
      category: item.category,
      plannedQuantity: item.quantity,
      quantityPurchased: isBought ? qtyUsed : 0,
      unit: item.unit,
      estimatedUnitPrice: item.estimatedUnitPrice,
      estimatedTotal: item.estimatedTotal,
      unitPrice: isBought ? item.actualUnitPrice : 0,
      totalPrice: isBought ? item.actualTotal : 0,
      shopName: item.shopName,
      status: item.status,
      substituteName: item.substituteName,
      notes: item.notes,
      createdAt: nowMs,
      updatedAt: nowMs,
    });

    if (isBought && item.actualTotal > 0 && qtyUsed > 0) {
      const norm = normalizePrice(item.actualTotal, qtyUsed, item.unit);
      newPriceHistory.push({
        id: `ph_${session.id}_${item.id}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120),
        ownerId: uid,
        itemKey: makeItemKey(item.substituteName || item.name),
        itemName: item.substituteName || item.name,
        category: item.category,
        originalQuantity: qtyUsed,
        originalUnit: item.unit,
        originalTotal: item.actualTotal,
        baseUnit: norm.baseUnit,
        pricePerBaseUnit: norm.pricePerBaseUnit,
        shopName: item.shopName,
        sessionId: session.id,
        purchasedDate: session.tripDate || todayISO(),
        createdAt: nowMs,
      });
    }

    if (opts.resetPurchasedItems !== false && isBought) {
      resetItemIds.push(item.id);
    }
  }

  const completedSession: ShoppingSession = {
    ...session,
    status: 'completed',
    stage: 4,
    shopNames,
    estimatedTotal,
    calculatedActualTotal,
    finalActualTotal,
    finalAdjustmentNote: opts.finalAdjustmentNote.slice(0, 300),
    purchasedCount: purchasedItems.length,
    pendingCount: pendingItems.length,
    billCount: opts.billCount,
    unverifiedBillCount: opts.unverifiedBillCount,
    savingsOrOverspend,
    completedAtMs: nowMs,
    updatedAt: nowMs,
  };

  return {
    completedSession,
    purchases,
    newPriceHistory,
    resetItemIds,
  };
}

export function isWorkspaceNonEmpty(s: DriveWorkspaceSnapshot | null | undefined): boolean {
  if (!s) return false;
  return (
    (s.lists?.length || 0) > 0 ||
    (s.items?.length || 0) > 0 ||
    (s.sessions?.length || 0) > 0 ||
    (s.bills?.length || 0) > 0 ||
    (s.localQuotes?.length || 0) > 0 ||
    (s.priceHistory?.length || 0) > 0
  );
}

export function createLocalEntityId(prefix: string): string {
  return makeSafeId(prefix);
}
