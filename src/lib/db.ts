import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  FIELD_LIMITS,
  type ActualPurchase,
  type AuditEvent,
  type Bill,
  type BillLineItem,
  type BillStatus,
  type EstimateVersion,
  type ItemStatus,
  type LocalQuote,
  type PriceConfidence,
  type PriceHistoryEntry,
  type PriceSource,
  type ShoppingItem,
  type ShoppingList,
  type ShoppingSession,
  type UserProfile,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';
import { computeTripAccountingPaise, fromPaise } from './money';
import { guessCategory, makeItemKey, makeSafeId, normalizePrice, todayISO } from './units';

const clip = (val: string, max: number) => String(val ?? '').trim().slice(0, max);
const num = (val: number, max = 10_000_000) => {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, max);
};

// -------------------- USER PROFILE --------------------

export async function getOrCreateUserProfile(user: {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const profile: UserProfile = {
      ownerId: user.uid,
      displayName: clip(user.displayName || user.email?.split('@')[0] || 'Household Member', FIELD_LIMITS.displayName) || 'Household',
      email: clip(user.email || '', 200),
      photoURL: clip(user.photoURL || '', 500),
      currency: 'INR',
      preferredUnits: 'metric',
      language: 'en',
      theme: 'light',
      monthlyBudget: 12000,
      defaultShop: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchLegacyUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'unavailable' || code === 'failed-precondition') {
      return null;
    }
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function updateUserProfile(
  uid: string,
  patch: Partial<
    Pick<
      UserProfile,
      | 'displayName'
      | 'phone'
      | 'profileNote'
      | 'preferredUnits'
      | 'language'
      | 'theme'
      | 'monthlyBudget'
      | 'defaultShop'
      | 'state'
      | 'district'
      | 'locality'
      | 'postalCode'
      | 'preferredMarket'
      | 'driveFolderId'
      | 'driveAccountEmail'
    >
  >,
): Promise<void> {
  const path = `users/${uid}`;
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.displayName !== undefined) clean.displayName = clip(patch.displayName, FIELD_LIMITS.displayName) || 'Household';
  if (patch.phone !== undefined) clean.phone = clip(patch.phone, 24);
  if (patch.profileNote !== undefined) clean.profileNote = clip(patch.profileNote, 300);
  if (patch.preferredUnits !== undefined) clean.preferredUnits = patch.preferredUnits;
  if (patch.language !== undefined) clean.language = patch.language;
  if (patch.theme !== undefined) clean.theme = patch.theme;
  if (patch.monthlyBudget !== undefined) clean.monthlyBudget = num(patch.monthlyBudget, 10_000_000);
  if (patch.defaultShop !== undefined) clean.defaultShop = clip(patch.defaultShop, FIELD_LIMITS.shopName);
  if (patch.state !== undefined) clean.state = clip(patch.state, 80);
  if (patch.district !== undefined) clean.district = clip(patch.district, 80);
  if (patch.locality !== undefined) clean.locality = clip(patch.locality, 120);
  if (patch.postalCode !== undefined) {
    const rawPin = String(patch.postalCode ?? '').replace(/\D/g, '').slice(0, 6);
    clean.postalCode = rawPin.length === 6 ? rawPin : '';
  }
  if (patch.preferredMarket !== undefined) clean.preferredMarket = clip(patch.preferredMarket, 120);
  if (patch.driveFolderId !== undefined) clean.driveFolderId = clip(patch.driveFolderId, 160);
  if (patch.driveAccountEmail !== undefined) clean.driveAccountEmail = clip(patch.driveAccountEmail, 200);
  try {
    await updateDoc(doc(db, 'users', uid), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// -------------------- SHOPPING LISTS --------------------

export async function fetchLists(uid: string): Promise<ShoppingList[]> {
  const path = `users/${uid}/lists`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('sortOrder', 'asc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<ShoppingList, 'id'>), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createList(
  uid: string,
  input: { name: string; category?: string; notes?: string; sortOrder?: number },
): Promise<ShoppingList> {
  const id = makeSafeId('list');
  const path = `users/${uid}/lists/${id}`;
  const payload = {
    ownerId: uid,
    name: clip(input.name, FIELD_LIMITS.listName) || 'Shopping List',
    category: clip(input.category || 'Grocery & Staples', FIELD_LIMITS.category),
    notes: clip(input.notes || '', FIELD_LIMITS.notes),
    sortOrder: num(input.sortOrder ?? Date.now() % 90000, 100000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, path), payload);
    return { ...payload, id };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateList(
  uid: string,
  listId: string,
  patch: Partial<Pick<ShoppingList, 'name' | 'category' | 'notes' | 'sortOrder'>>,
): Promise<void> {
  const path = `users/${uid}/lists/${listId}`;
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.name !== undefined) clean.name = clip(patch.name, FIELD_LIMITS.listName) || 'Shopping List';
  if (patch.category !== undefined) clean.category = clip(patch.category, FIELD_LIMITS.category);
  if (patch.notes !== undefined) clean.notes = clip(patch.notes, FIELD_LIMITS.notes);
  if (patch.sortOrder !== undefined) clean.sortOrder = num(patch.sortOrder, 100000);
  try {
    await updateDoc(doc(db, path), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteListAndItems(uid: string, listId: string, itemIds: string[]): Promise<void> {
  const path = `users/${uid}/lists/${listId}`;
  try {
    const batch = writeBatch(db);
    for (const itemId of itemIds) {
      batch.delete(doc(db, `users/${uid}/items/${itemId}`));
    }
    batch.delete(doc(db, path));
    await batch.commit();
    await logAuditEvent(uid, 'list_deleted', `Deleted list (${itemIds.length} items removed)`, listId);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function verifyListExists(uid: string, listId: string): Promise<boolean> {
  if (!uid || !listId || !/^[a-zA-Z0-9_-]{1,128}$/.test(listId)) return false;
  try {
    const snap = await getDoc(doc(db, `users/${uid}/lists/${listId}`));
    return snap.exists();
  } catch {
    return false;
  }
}

// -------------------- SHOPPING ITEMS --------------------

export async function fetchItems(uid: string): Promise<ShoppingItem[]> {
  const path = `users/${uid}/items`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(300));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<ShoppingItem, 'id'>), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createItem(
  uid: string,
  input: {
    listId: string;
    name: string;
    quantity: number;
    unit: string;
    brand?: string;
    category: string;
    notes?: string;
    estimatedUnitPrice?: number;
    priceSource?: PriceSource;
    priceConfidence?: PriceConfidence;
    excludedFromEstimate?: boolean;
    sessionId?: string;
    initialPurchase?: {
      status: ItemStatus;
      actualQuantity: number;
      actualUnitPrice: number;
      actualTotal: number;
      shopName: string;
      sessionId: string;
    };
  },
): Promise<ShoppingItem> {
  if (!input.listId || !/^[a-zA-Z0-9_-]{1,128}$/.test(input.listId)) {
    throw new Error('Create a shopping list first before adding items.');
  }
  const id = makeSafeId('item');
  const path = `users/${uid}/items/${id}`;
  const qty = num(input.quantity, 100000);
  const estUnit = num(input.estimatedUnitPrice ?? 0, 1_000_000);
  const ip = input.initialPurchase;
  const payload = {
    ownerId: uid,
    listId: input.listId,
    name: clip(input.name, FIELD_LIMITS.itemName) || 'Item',
    quantity: qty,
    unit: clip(input.unit ?? '', FIELD_LIMITS.unit),
    brand: clip(input.brand || '', 80),
    category: clip(input.category || 'Grocery & Staples', FIELD_LIMITS.category),
    notes: clip(input.notes || '', FIELD_LIMITS.notes),
    status: (ip?.status || 'pending') as ItemStatus,
    excludedFromEstimate: Boolean(input.excludedFromEstimate),
    priceUnavailable: false,
    estimatedUnitPrice: estUnit,
    estimatedTotal: Number((qty * estUnit).toFixed(2)),
    priceSource: (input.priceSource || (estUnit > 0 ? 'user' : 'none')) as PriceSource,
    priceConfidence: (input.priceConfidence || (estUnit > 0 ? 'high' : 'none')) as PriceConfidence,
    actualQuantity: ip ? num(ip.actualQuantity, 100000) : 0,
    actualUnitPrice: ip ? num(ip.actualUnitPrice, 1_000_000) : 0,
    actualTotal: ip ? num(ip.actualTotal, 10_000_000) : 0,
    shopName: ip ? clip(ip.shopName, FIELD_LIMITS.shopName) : '',
    substituteName: '',
    sessionId: clip(ip?.sessionId || input.sessionId || '', 128),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, path), payload);
    return { ...payload, id };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function createItemsBatch(
  uid: string,
  inputs: Array<{
    listId: string;
    name: string;
    quantity: number;
    unit: string;
    brand?: string;
    category: string;
    notes?: string;
  }>,
): Promise<ShoppingItem[]> {
  if (inputs.length === 0) return [];
  const path = `users/${uid}/items`;
  try {
    const batch = writeBatch(db);
    const created: ShoppingItem[] = [];
    for (const input of inputs.slice(0, 100)) {
      const id = makeSafeId('item');
      const qty = num(input.quantity, 100000);
      const payload = {
        ownerId: uid,
        listId: input.listId,
        name: clip(input.name, FIELD_LIMITS.itemName) || 'Item',
        quantity: qty,
        unit: clip(input.unit ?? '', FIELD_LIMITS.unit),
        brand: clip(input.brand || '', 80),
        category: clip(input.category || 'Grocery & Staples', FIELD_LIMITS.category),
        notes: clip(input.notes || '', FIELD_LIMITS.notes),
        status: 'pending' as ItemStatus,
        excludedFromEstimate: false,
        priceUnavailable: false,
        estimatedUnitPrice: 0,
        estimatedTotal: 0,
        priceSource: 'none' as PriceSource,
        priceConfidence: 'none' as PriceConfidence,
        actualQuantity: 0,
        actualUnitPrice: 0,
        actualTotal: 0,
        shopName: '',
        substituteName: '',
        sessionId: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(doc(db, `${path}/${id}`), payload);
      created.push({ ...payload, id });
    }
    await batch.commit();
    return created;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateItemDetails(
  uid: string,
  itemId: string,
  patch: Partial<Pick<ShoppingItem, 'name' | 'quantity' | 'unit' | 'brand' | 'category' | 'notes' | 'listId' | 'excludedFromEstimate'>>,
): Promise<void> {
  const path = `users/${uid}/items/${itemId}`;
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.name !== undefined) clean.name = clip(patch.name, FIELD_LIMITS.itemName) || 'Item';
  if (patch.quantity !== undefined) clean.quantity = num(patch.quantity, 100000);
  if (patch.unit !== undefined) clean.unit = clip(patch.unit, FIELD_LIMITS.unit);
  if (patch.brand !== undefined) clean.brand = clip(patch.brand, 80);
  if (patch.category !== undefined) clean.category = clip(patch.category, FIELD_LIMITS.category) || 'Other';
  if (patch.notes !== undefined) clean.notes = clip(patch.notes, FIELD_LIMITS.notes);
  if (patch.listId !== undefined) clean.listId = patch.listId;
  if (patch.excludedFromEstimate !== undefined) clean.excludedFromEstimate = Boolean(patch.excludedFromEstimate);
  try {
    await updateDoc(doc(db, path), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateItemEstimate(
  uid: string,
  itemId: string,
  patch: {
    estimatedUnitPrice: number;
    estimatedTotal: number;
    priceSource: PriceSource;
    priceConfidence: PriceConfidence;
    excludedFromEstimate?: boolean;
    priceUnavailable?: boolean;
  },
): Promise<void> {
  const path = `users/${uid}/items/${itemId}`;
  const clean: Record<string, unknown> = {
    estimatedUnitPrice: num(patch.estimatedUnitPrice, 1_000_000),
    estimatedTotal: num(patch.estimatedTotal, 10_000_000),
    priceSource: patch.priceSource,
    priceConfidence: patch.priceConfidence,
    updatedAt: serverTimestamp(),
  };
  if (patch.excludedFromEstimate !== undefined) {
    clean.excludedFromEstimate = Boolean(patch.excludedFromEstimate);
  }
  if (patch.priceUnavailable !== undefined) {
    clean.priceUnavailable = Boolean(patch.priceUnavailable);
  }
  try {
    await updateDoc(doc(db, path), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateItemPurchaseState(
  uid: string,
  itemId: string,
  patch: {
    status: ItemStatus;
    actualQuantity: number;
    actualUnitPrice: number;
    actualTotal: number;
    shopName: string;
    substituteName?: string;
    notes?: string;
    sessionId?: string;
  },
): Promise<void> {
  const path = `users/${uid}/items/${itemId}`;
  const clean: Record<string, unknown> = {
    status: patch.status,
    actualQuantity: num(patch.actualQuantity, 100000),
    actualUnitPrice: num(patch.actualUnitPrice, 1_000_000),
    actualTotal: num(patch.actualTotal, 10_000_000),
    shopName: clip(patch.shopName, FIELD_LIMITS.shopName),
    updatedAt: serverTimestamp(),
  };
  if (patch.substituteName !== undefined) clean.substituteName = clip(patch.substituteName, FIELD_LIMITS.itemName);
  if (patch.notes !== undefined) clean.notes = clip(patch.notes, FIELD_LIMITS.notes);
  if (patch.sessionId !== undefined) clean.sessionId = clip(patch.sessionId, 128);
  try {
    await updateDoc(doc(db, path), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteItem(uid: string, itemId: string): Promise<void> {
  const path = `users/${uid}/items/${itemId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// -------------------- SHOPPING SESSIONS (TRIPS) --------------------

export async function fetchSessions(uid: string): Promise<ShoppingSession[]> {
  const path = `users/${uid}/sessions`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('tripDate', 'desc'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<ShoppingSession, 'id'>), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createSession(
  uid: string,
  input: { title: string; selectedListIds: string[]; tripDate?: string; notes?: string },
): Promise<ShoppingSession> {
  const id = makeSafeId('trip');
  const path = `users/${uid}/sessions/${id}`;
  const payload = {
    ownerId: uid,
    title: clip(input.title, FIELD_LIMITS.sessionTitle) || 'Grocery Trip',
    status: 'planning' as const,
    stage: 1,
    selectedListIds: input.selectedListIds.slice(0, 50),
    shopNames: [] as string[],
    estimatedTotal: 0,
    calculatedActualTotal: 0,
    finalActualTotal: 0,
    finalAdjustmentNote: '',
    purchasedCount: 0,
    pendingCount: 0,
    billCount: 0,
    unverifiedBillCount: 0,
    savingsOrOverspend: 0,
    notes: clip(input.notes || '', FIELD_LIMITS.sessionNotes),
    completedAtMs: 0,
    tripDate: input.tripDate || todayISO(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, path), payload);
    return { ...payload, id };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateSessionProgress(
  uid: string,
  sessionId: string,
  patch: Partial<
    Pick<
      ShoppingSession,
      | 'title'
      | 'status'
      | 'stage'
      | 'selectedListIds'
      | 'shopNames'
      | 'estimatedTotal'
      | 'calculatedActualTotal'
      | 'purchasedCount'
      | 'pendingCount'
      | 'billCount'
      | 'unverifiedBillCount'
      | 'notes'
      | 'tripDate'
      | 'estimateReviewed'
      | 'estimateSkipped'
      | 'estimateOutdated'
      | 'estimateItemsSignature'
    >
  >,
): Promise<void> {
  const path = `users/${uid}/sessions/${sessionId}`;
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.title !== undefined) clean.title = clip(patch.title, FIELD_LIMITS.sessionTitle) || 'Grocery Trip';
  if (patch.status !== undefined && patch.status !== 'completed') clean.status = patch.status;
  if (patch.stage !== undefined) clean.stage = Math.min(4, Math.max(1, Number(patch.stage) || 1));
  if (patch.selectedListIds !== undefined) clean.selectedListIds = patch.selectedListIds.slice(0, 50);
  if (patch.shopNames !== undefined) clean.shopNames = patch.shopNames.filter(Boolean).slice(0, 30);
  if (patch.estimatedTotal !== undefined) clean.estimatedTotal = num(patch.estimatedTotal);
  if (patch.calculatedActualTotal !== undefined) clean.calculatedActualTotal = num(patch.calculatedActualTotal);
  if (patch.purchasedCount !== undefined) clean.purchasedCount = Math.floor(num(patch.purchasedCount, 5000));
  if (patch.pendingCount !== undefined) clean.pendingCount = Math.floor(num(patch.pendingCount, 5000));
  if (patch.billCount !== undefined) clean.billCount = Math.floor(num(patch.billCount, 500));
  if (patch.unverifiedBillCount !== undefined) clean.unverifiedBillCount = Math.floor(num(patch.unverifiedBillCount, 500));
  if (patch.notes !== undefined) clean.notes = clip(patch.notes, FIELD_LIMITS.sessionNotes);
  if (patch.tripDate !== undefined) clean.tripDate = clip(patch.tripDate, 32);
  if (patch.estimateReviewed !== undefined) clean.estimateReviewed = Boolean(patch.estimateReviewed);
  if (patch.estimateSkipped !== undefined) clean.estimateSkipped = Boolean(patch.estimateSkipped);
  if (patch.estimateOutdated !== undefined) clean.estimateOutdated = Boolean(patch.estimateOutdated);
  if (patch.estimateItemsSignature !== undefined) clean.estimateItemsSignature = clip(patch.estimateItemsSignature, 1200);
  try {
    await updateDoc(doc(db, path), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function completeTripAtomically(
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
): Promise<ShoppingSession> {
  const path = `users/${uid}/sessions/${session.id}`;
  const purchasedItems = tripItems.filter(
    (i) => i.status === 'purchased' || i.status === 'partial' || i.status === 'substituted',
  );
  const pendingItems = tripItems.filter((i) => i.status === 'pending' || i.status === 'unavailable');

  // Use integer-paise engine to prevent double-counting bill totals and matched item rows
  const accounting = computeTripAccountingPaise({
    items: tripItems,
    bills: opts.sessionBills || [],
  });
  const estimatedTotal = fromPaise(accounting.estimatedTotalPaise);
  const calculatedActualTotal = fromPaise(accounting.calculatedActualPaise);
  const finalActualTotal = Number(num(opts.finalActualTotal).toFixed(2));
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
  const completedAtMs = Date.now();

  try {
    const batch = writeBatch(db);

    // 1. Write immutable purchase snapshot records under session subcollection
    for (const item of tripItems) {
      const pId = `pur_${item.id}`.slice(0, 120);
      const isBought =
        item.status === 'purchased' || item.status === 'partial' || item.status === 'substituted';
      batch.set(doc(db, `${path}/purchases/${pId}`), {
        ownerId: uid,
        sessionId: session.id,
        sourceItemId: item.id,
        itemName: clip(item.name, FIELD_LIMITS.itemName),
        category: clip(item.category, FIELD_LIMITS.category),
        plannedQuantity: num(item.quantity, 100000),
        quantityPurchased: isBought ? num(item.actualQuantity || item.quantity, 100000) : 0,
        unit: clip(item.unit, FIELD_LIMITS.unit),
        estimatedUnitPrice: num(item.estimatedUnitPrice, 1_000_000),
        estimatedTotal: num(item.estimatedTotal),
        unitPrice: isBought ? num(item.actualUnitPrice, 1_000_000) : 0,
        totalPrice: isBought ? num(item.actualTotal) : 0,
        shopName: clip(item.shopName, FIELD_LIMITS.shopName),
        status: item.status,
        substituteName: clip(item.substituteName, FIELD_LIMITS.itemName),
        notes: clip(item.notes, FIELD_LIMITS.notes),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // 2. Append normalized price history for actually purchased items with positive price & qty
      if (isBought && item.actualTotal > 0 && (item.actualQuantity || item.quantity) > 0) {
        const qtyUsed = item.actualQuantity > 0 ? item.actualQuantity : item.quantity;
        const norm = normalizePrice(item.actualTotal, qtyUsed, item.unit);
        const phId = `ph_${session.id}_${item.id}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
        batch.set(doc(db, `users/${uid}/priceHistory/${phId}`), {
          ownerId: uid,
          itemKey: makeItemKey(item.substituteName || item.name),
          itemName: clip(item.substituteName || item.name, FIELD_LIMITS.itemName),
          category: clip(item.category, FIELD_LIMITS.category),
          originalQuantity: num(qtyUsed, 100000),
          originalUnit: clip(item.unit, FIELD_LIMITS.unit),
          originalTotal: num(item.actualTotal),
          baseUnit: norm.baseUnit,
          pricePerBaseUnit: num(norm.pricePerBaseUnit),
          shopName: clip(item.shopName, FIELD_LIMITS.shopName),
          sessionId: session.id,
          purchasedDate: session.tripDate || todayISO(),
          createdAt: serverTimestamp(),
        });
      }

      // 3. Reset purchased items back to pending for future trips while keeping pending items ready
      if (opts.resetPurchasedItems !== false && isBought) {
        batch.update(doc(db, `users/${uid}/items/${item.id}`), {
          status: 'pending',
          actualQuantity: 0,
          actualUnitPrice: 0,
          actualTotal: 0,
          shopName: '',
          substituteName: '',
          sessionId: '',
          updatedAt: serverTimestamp(),
        });
      }
    }

    // 4. Mark session permanently completed (terminal state locked in Firestore rules)
    batch.update(doc(db, path), {
      status: 'completed',
      stage: 4,
      shopNames,
      estimatedTotal,
      calculatedActualTotal,
      finalActualTotal,
      finalAdjustmentNote: clip(opts.finalAdjustmentNote, FIELD_LIMITS.notes),
      purchasedCount: purchasedItems.length,
      pendingCount: pendingItems.length,
      billCount: Math.floor(num(opts.billCount, 500)),
      unverifiedBillCount: Math.floor(num(opts.unverifiedBillCount, 500)),
      savingsOrOverspend,
      completedAtMs,
      notes: clip(session.notes, FIELD_LIMITS.sessionNotes),
      updatedAt: serverTimestamp(),
    });

    // 5. Log immutable audit event
    const auditId = makeSafeId('evt');
    batch.set(doc(db, `users/${uid}/auditEvents/${auditId}`), {
      ownerId: uid,
      eventType: 'trip_completed',
      summary: clip(`Completed "${session.title}" — actual ₹${finalActualTotal.toFixed(0)} vs est ₹${estimatedTotal.toFixed(0)}`, 240),
      refId: session.id,
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    return {
      ...session,
      status: 'completed',
      stage: 4,
      shopNames,
      estimatedTotal,
      calculatedActualTotal,
      finalActualTotal,
      finalAdjustmentNote: clip(opts.finalAdjustmentNote, FIELD_LIMITS.notes),
      purchasedCount: purchasedItems.length,
      pendingCount: pendingItems.length,
      billCount: opts.billCount,
      unverifiedBillCount: opts.unverifiedBillCount,
      savingsOrOverspend,
      completedAtMs,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchSessionPurchases(uid: string, sessionId: string): Promise<ActualPurchase[]> {
  const path = `users/${uid}/sessions/${sessionId}/purchases`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(300));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<ActualPurchase, 'id'>), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// -------------------- BILLS & RECEIPTS --------------------

export async function fetchBills(uid: string): Promise<Bill[]> {
  const path = `users/${uid}/bills`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('purchaseDate', 'desc'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<Bill, 'id'>), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveBillWithReceipt(
  uid: string,
  input: {
    sessionId: string;
    shopName: string;
    receiptNumber?: string;
    purchaseDate: string;
    subtotal: number;
    tax: number;
    discount: number;
    otherCharges?: number;
    roundOff?: number;
    adjustments?: number;
    taxInclusive?: boolean;
    totalAmount: number;
    status: BillStatus;
    includedInActual?: boolean;
    duplicateOfBillId?: string;
    driveFileId?: string;
    driveWebViewLink?: string;
    driveFolderId?: string;
    imageHash: string;
    lineItems: BillLineItem[];
    notes: string;
    discrepancyFlag: boolean;
    mathStatus?: 'passed' | 'mismatch';
    mathDifference?: number;
    ocrSnapshotJson?: string;
    verificationHistory?: Bill['verificationHistory'];
    receiptFile?: { fileName: string; mimeType: string; fileSize: number };
  },
): Promise<{ bill: Bill; receiptId: string }> {
  const billId = makeSafeId('bill');
  const receiptId = makeSafeId('rcpt');
  const itemsSum = Number(
    input.lineItems.reduce((sum, li) => sum + num(li.totalPrice), 0).toFixed(2),
  );
  const cleanLineItems = input.lineItems.slice(0, FIELD_LIMITS.billLineItems).map((li) => ({
    name: clip(li.name, FIELD_LIMITS.itemName),
    quantity: num(li.quantity, 100000),
    unit: clip(li.unit || 'piece', FIELD_LIMITS.unit),
    unitPrice: num(li.unitPrice, 1_000_000),
    ...(li.itemDiscount && Number(li.itemDiscount) > 0 ? { itemDiscount: num(li.itemDiscount, 1_000_000) } : {}),
    totalPrice: num(li.totalPrice, 10_000_000),
    category: clip(li.category || 'Grocery & Staples', FIELD_LIMITS.category),
    ...(li.matchedItemId ? { matchedItemId: clip(li.matchedItemId, 128) } : {}),
  }));

  const isExcludedStatus = input.status === 'duplicate' || input.status === 'void' || input.status === 'excluded';
  const includedInActual =
    input.includedInActual !== undefined ? Boolean(input.includedInActual && !isExcludedStatus) : !isExcludedStatus;

  const billPayload = {
    ownerId: uid,
    sessionId: clip(input.sessionId, 128),
    shopName: clip(input.shopName, FIELD_LIMITS.billShopName),
    receiptNumber: clip(input.receiptNumber || '', 80),
    purchaseDate: clip(input.purchaseDate || todayISO(), 32),
    subtotal: num(input.subtotal),
    tax: num(input.tax, 1_000_000),
    discount: num(input.discount, 1_000_000),
    otherCharges: num(input.otherCharges ?? 0, 1_000_000),
    roundOff: Math.max(-1000, Math.min(1000, Number.isFinite(Number(input.roundOff)) ? Number(input.roundOff) : 0)),
    adjustments: Math.max(-1_000_000, Math.min(1_000_000, Number.isFinite(Number(input.adjustments)) ? Number(input.adjustments) : 0)),
    taxInclusive: Boolean(input.taxInclusive),
    totalAmount: num(input.totalAmount),
    itemsSum,
    status: input.status,
    includedInActual,
    duplicateOfBillId: clip(input.duplicateOfBillId || '', 128),
    driveFileId: clip(input.driveFileId || '', 160),
    driveWebViewLink: clip(input.driveWebViewLink || '', 600),
    imageHash: clip(input.imageHash, 128),
    receiptId: input.receiptFile ? receiptId : '',
    lineItems: cleanLineItems,
    notes: clip(input.notes, FIELD_LIMITS.notes),
    discrepancyFlag: Boolean(input.discrepancyFlag),
    ...(input.mathStatus ? { mathStatus: input.mathStatus } : {}),
    ...(input.mathDifference !== undefined && Number.isFinite(Number(input.mathDifference))
      ? { mathDifference: Number(Number(input.mathDifference).toFixed(2)) }
      : {}),
    ...(input.ocrSnapshotJson ? { ocrSnapshotJson: clip(input.ocrSnapshotJson, 2000) } : {}),
    ...(input.verificationHistory && input.verificationHistory.length > 0
      ? { verificationHistory: input.verificationHistory.slice(-30) }
      : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, `users/${uid}/bills/${billId}`), billPayload);
    if (input.receiptFile) {
      const storageMode = input.driveFileId ? 'google_drive' : 'device_local';
      batch.set(doc(db, `users/${uid}/receipts/${receiptId}`), {
        ownerId: uid,
        billId,
        sessionId: clip(input.sessionId, 128),
        fileName: clip(input.receiptFile.fileName, 180) || 'receipt.jpg',
        mimeType: clip(input.receiptFile.mimeType, 64) || 'image/jpeg',
        fileSize: num(input.receiptFile.fileSize, 15_000_000),
        imageHash: clip(input.imageHash, 128) || 'manual',
        storageUrl: clip(input.driveWebViewLink || '', 800),
        driveFileId: clip(input.driveFileId || '', 160),
        driveFolderId: clip(input.driveFolderId || '', 160),
        storageMode,
        createdAt: serverTimestamp(),
      });
    }
    if (input.driveFileId) {
      const driveEvtId = makeSafeId('evt');
      batch.set(doc(db, `users/${uid}/auditEvents/${driveEvtId}`), {
        ownerId: uid,
        eventType: 'drive_upload',
        summary: clip(`Uploaded receipt from ${billPayload.shopName || 'Shop'} to personal Google Drive`, 240),
        refId: billId,
        createdAt: serverTimestamp(),
      });
    }
    if (input.status === 'verified') {
      const evtId = makeSafeId('evt');
      batch.set(doc(db, `users/${uid}/auditEvents/${evtId}`), {
        ownerId: uid,
        eventType: 'bill_verified',
        summary: clip(`Verified bill from ${billPayload.shopName || 'Shop'} for ₹${billPayload.totalAmount.toFixed(0)}`, 240),
        refId: billId,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return { bill: { ...billPayload, id: billId }, receiptId };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/bills/${billId}`);
  }
}

export async function updateBill(
  uid: string,
  billId: string,
  patch: Partial<
    Pick<
      Bill,
      | 'shopName'
      | 'receiptNumber'
      | 'purchaseDate'
      | 'subtotal'
      | 'tax'
      | 'discount'
      | 'otherCharges'
      | 'roundOff'
      | 'adjustments'
      | 'taxInclusive'
      | 'totalAmount'
      | 'itemsSum'
      | 'status'
      | 'includedInActual'
      | 'duplicateOfBillId'
      | 'driveFileId'
      | 'driveWebViewLink'
      | 'lineItems'
      | 'notes'
      | 'discrepancyFlag'
      | 'mathStatus'
      | 'mathDifference'
      | 'ocrSnapshotJson'
      | 'verificationHistory'
    >
  >,
): Promise<void> {
  const path = `users/${uid}/bills/${billId}`;
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.shopName !== undefined) clean.shopName = clip(patch.shopName, FIELD_LIMITS.billShopName);
  if (patch.receiptNumber !== undefined) clean.receiptNumber = clip(patch.receiptNumber, 80);
  if (patch.purchaseDate !== undefined) clean.purchaseDate = clip(patch.purchaseDate, 32);
  if (patch.subtotal !== undefined) clean.subtotal = num(patch.subtotal);
  if (patch.tax !== undefined) clean.tax = num(patch.tax, 1_000_000);
  if (patch.discount !== undefined) clean.discount = num(patch.discount, 1_000_000);
  if (patch.otherCharges !== undefined) clean.otherCharges = num(patch.otherCharges, 1_000_000);
  if (patch.roundOff !== undefined) {
    clean.roundOff = Math.max(-1000, Math.min(1000, Number.isFinite(Number(patch.roundOff)) ? Number(patch.roundOff) : 0));
  }
  if (patch.adjustments !== undefined) {
    clean.adjustments = Math.max(-1_000_000, Math.min(1_000_000, Number.isFinite(Number(patch.adjustments)) ? Number(patch.adjustments) : 0));
  }
  if (patch.taxInclusive !== undefined) clean.taxInclusive = Boolean(patch.taxInclusive);
  if (patch.totalAmount !== undefined) clean.totalAmount = num(patch.totalAmount);
  if (patch.itemsSum !== undefined) clean.itemsSum = num(patch.itemsSum);
  if (patch.status !== undefined) clean.status = patch.status;
  if (patch.includedInActual !== undefined) clean.includedInActual = Boolean(patch.includedInActual);
  if (patch.duplicateOfBillId !== undefined) clean.duplicateOfBillId = clip(patch.duplicateOfBillId, 128);
  if (patch.driveFileId !== undefined) clean.driveFileId = clip(patch.driveFileId, 160);
  if (patch.driveWebViewLink !== undefined) clean.driveWebViewLink = clip(patch.driveWebViewLink, 600);
  if (patch.lineItems !== undefined) clean.lineItems = patch.lineItems.slice(0, FIELD_LIMITS.billLineItems);
  if (patch.notes !== undefined) clean.notes = clip(patch.notes, FIELD_LIMITS.notes);
  if (patch.discrepancyFlag !== undefined) clean.discrepancyFlag = Boolean(patch.discrepancyFlag);
  if (patch.mathStatus !== undefined) clean.mathStatus = patch.mathStatus;
  if (patch.mathDifference !== undefined && Number.isFinite(Number(patch.mathDifference))) {
    clean.mathDifference = Number(Number(patch.mathDifference).toFixed(2));
  }
  if (patch.ocrSnapshotJson !== undefined) clean.ocrSnapshotJson = clip(patch.ocrSnapshotJson, 2000);
  if (patch.verificationHistory !== undefined) clean.verificationHistory = patch.verificationHistory.slice(-30);
  try {
    await updateDoc(doc(db, path), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteBill(uid: string, billId: string, receiptId?: string): Promise<void> {
  const path = `users/${uid}/bills/${billId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, path));
    if (receiptId) {
      batch.delete(doc(db, `users/${uid}/receipts/${receiptId}`));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteEmptySession(uid: string, sessionId: string): Promise<void> {
  const path = `users/${uid}/sessions/${sessionId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export interface DeletedTripSnapshot {
  session: ShoppingSession;
  purchases: ActualPurchase[];
  bills: Bill[];
  estimateVersions: EstimateVersion[];
  priceHistory: PriceHistoryEntry[];
  receiptIds: string[];
  deletedAtMs: number;
}

/**
 * Safely deletes an unfinished OR completed trip owned by `uid` along with its
 * associated purchases, estimate snapshots, bill docs, receipt metadata, and
 * trip-linked price history entries.
 * Never touches reusable shopping lists or original Google Drive files.
 */
export async function deleteTripCascade(
  uid: string,
  session: ShoppingSession,
): Promise<DeletedTripSnapshot> {
  if (!uid || session.ownerId !== uid) {
    throw new Error('You do not have permission to delete this trip.');
  }
  const sessionId = session.id;
  const sessionPath = `users/${uid}/sessions/${sessionId}`;

  try {
    const [purchasesSnap, billsSnap, receiptsSnap, estimatesSnap, priceSnap] = await Promise.all([
      getDocs(query(collection(db, `${sessionPath}/purchases`), where('ownerId', '==', uid), limit(500))),
      getDocs(query(collection(db, `users/${uid}/bills`), where('ownerId', '==', uid), where('sessionId', '==', sessionId), limit(200))),
      getDocs(query(collection(db, `users/${uid}/receipts`), where('ownerId', '==', uid), where('sessionId', '==', sessionId), limit(200))),
      getDocs(query(collection(db, `users/${uid}/estimateVersions`), where('ownerId', '==', uid), where('sessionId', '==', sessionId), limit(200))),
      getDocs(query(collection(db, `users/${uid}/priceHistory`), where('ownerId', '==', uid), where('sessionId', '==', sessionId), limit(400))),
    ]);

    const purchases = purchasesSnap.docs.map((d) => ({
      ...(d.data() as Omit<ActualPurchase, 'id'>),
      id: d.id,
    }));
    const bills = billsSnap.docs.map((d) => ({
      ...(d.data() as Omit<Bill, 'id'>),
      id: d.id,
    }));
    const estimateVersions = estimatesSnap.docs.map((d) => ({
      ...(d.data() as Omit<EstimateVersion, 'id'>),
      id: d.id,
    }));
    const priceHistory = priceSnap.docs.map((d) => ({
      ...(d.data() as Omit<PriceHistoryEntry, 'id'>),
      id: d.id,
    }));
    const receiptIds = receiptsSnap.docs.map((d) => d.id);

    const refsToDelete = [
      ...purchasesSnap.docs.map((d) => d.ref),
      ...billsSnap.docs.map((d) => d.ref),
      ...receiptsSnap.docs.map((d) => d.ref),
      ...estimatesSnap.docs.map((d) => d.ref),
      ...priceSnap.docs.map((d) => d.ref),
      doc(db, sessionPath),
    ];

    const chunkSize = 350;
    for (let i = 0; i < refsToDelete.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const ref of refsToDelete.slice(i, i + chunkSize)) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    await logAuditEvent(
      uid,
      'trip_deleted',
      `Deleted ${session.status === 'completed' ? 'completed' : 'unfinished'} trip "${session.title}" (${bills.length} bill${bills.length === 1 ? '' : 's'})`,
      sessionId,
    );

    return {
      session,
      purchases,
      bills,
      estimateVersions,
      priceHistory,
      receiptIds,
      deletedAtMs: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, sessionPath);
  }
}

/**
 * Restores a recently deleted trip snapshot for the owning user.
 * Honors Firestore rules by creating the session in an active state and
 * transitioning to 'completed' if the original trip was completed.
 */
export async function restoreDeletedTrip(
  uid: string,
  snapshot: DeletedTripSnapshot,
): Promise<void> {
  const { session, purchases, bills, estimateVersions, priceHistory } = snapshot;
  if (!uid || session.ownerId !== uid) {
    throw new Error('Cannot restore a trip belonging to another account.');
  }
  const sessionId = session.id;
  const sessionPath = `users/${uid}/sessions/${sessionId}`;
  const wasCompleted = session.status === 'completed';

  try {
    const initialStatus: ShoppingSession['status'] = wasCompleted
      ? 'shopping'
      : session.status === 'finishing'
      ? 'shopping'
      : session.status;

    const baseSession: Record<string, unknown> = {
      ownerId: uid,
      title: clip(session.title, FIELD_LIMITS.sessionTitle) || 'Restored Trip',
      status: initialStatus,
      stage: Math.min(4, Math.max(1, Number(session.stage) || 1)),
      selectedListIds: (session.selectedListIds || []).slice(0, 50),
      shopNames: (session.shopNames || []).slice(0, 30),
      estimatedTotal: num(session.estimatedTotal, 10_000_000),
      calculatedActualTotal: num(session.calculatedActualTotal, 10_000_000),
      finalActualTotal: wasCompleted ? 0 : num(session.finalActualTotal, 10_000_000),
      finalAdjustmentNote: clip(session.finalAdjustmentNote || '', 300),
      purchasedCount: Math.floor(num(session.purchasedCount, 5000)),
      pendingCount: Math.floor(num(session.pendingCount, 5000)),
      billCount: Math.floor(num(session.billCount, 500)),
      unverifiedBillCount: Math.floor(num(session.unverifiedBillCount, 500)),
      savingsOrOverspend:
        Number.isFinite(Number(session.savingsOrOverspend))
          ? Math.max(-10_000_000, Math.min(10_000_000, Number(session.savingsOrOverspend)))
          : 0,
      notes: clip(session.notes || '', FIELD_LIMITS.sessionNotes),
      completedAtMs: 0,
      tripDate: clip(session.tripDate || todayISO(), 32),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (session.estimateReviewed !== undefined) baseSession.estimateReviewed = Boolean(session.estimateReviewed);
    if (session.estimateSkipped !== undefined) baseSession.estimateSkipped = Boolean(session.estimateSkipped);
    if (session.estimateOutdated !== undefined) baseSession.estimateOutdated = Boolean(session.estimateOutdated);
    if (session.estimateItemsSignature !== undefined) {
      baseSession.estimateItemsSignature = clip(session.estimateItemsSignature, 1200);
    }

    await setDoc(doc(db, sessionPath), baseSession);

    const writes: Array<(b: ReturnType<typeof writeBatch>) => void> = [];

    for (const p of purchases) {
      writes.push((b) =>
        b.set(doc(db, `${sessionPath}/purchases/${p.id}`), {
          ownerId: uid,
          sessionId,
          sourceItemId: clip(p.sourceItemId || '', 128),
          itemName: clip(p.itemName, FIELD_LIMITS.itemName) || 'Item',
          category: clip(p.category || 'Other', FIELD_LIMITS.category),
          plannedQuantity: num(p.plannedQuantity, 100000),
          quantityPurchased: num(p.quantityPurchased, 100000),
          unit: clip(p.unit || 'piece', FIELD_LIMITS.unit),
          estimatedUnitPrice: num(p.estimatedUnitPrice, 1_000_000),
          estimatedTotal: num(p.estimatedTotal, 10_000_000),
          unitPrice: num(p.unitPrice, 1_000_000),
          totalPrice: num(p.totalPrice, 10_000_000),
          shopName: clip(p.shopName || '', FIELD_LIMITS.shopName),
          status: p.status,
          substituteName: clip(p.substituteName || '', FIELD_LIMITS.itemName),
          notes: clip(p.notes || '', FIELD_LIMITS.notes),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    }

    for (const bill of bills) {
      const payload: Record<string, unknown> = {
        ownerId: uid,
        sessionId: clip(bill.sessionId || sessionId, 128),
        shopName: clip(bill.shopName || '', FIELD_LIMITS.billShopName),
        purchaseDate: clip(bill.purchaseDate || todayISO(), 32),
        subtotal: num(bill.subtotal, 10_000_000),
        tax: num(bill.tax, 1_000_000),
        discount: num(bill.discount, 1_000_000),
        totalAmount: num(bill.totalAmount, 10_000_000),
        itemsSum: num(bill.itemsSum, 10_000_000),
        status: bill.status,
        imageHash: clip(bill.imageHash || '', 128),
        receiptId: clip(bill.receiptId || '', 128),
        lineItems: (bill.lineItems || []).slice(0, FIELD_LIMITS.billLineItems),
        notes: clip(bill.notes || '', FIELD_LIMITS.notes),
        discrepancyFlag: Boolean(bill.discrepancyFlag),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (bill.receiptNumber !== undefined) payload.receiptNumber = clip(bill.receiptNumber, 80);
      if (bill.otherCharges !== undefined) payload.otherCharges = num(bill.otherCharges, 1_000_000);
      if (bill.roundOff !== undefined) payload.roundOff = Math.max(-1000, Math.min(1000, Number(bill.roundOff) || 0));
      if (bill.adjustments !== undefined) payload.adjustments = Math.max(-1_000_000, Math.min(1_000_000, Number(bill.adjustments) || 0));
      if (bill.taxInclusive !== undefined) payload.taxInclusive = Boolean(bill.taxInclusive);
      if (bill.includedInActual !== undefined) payload.includedInActual = Boolean(bill.includedInActual);
      if (bill.duplicateOfBillId !== undefined) payload.duplicateOfBillId = clip(bill.duplicateOfBillId, 128);
      if (bill.driveFileId !== undefined) payload.driveFileId = clip(bill.driveFileId, 160);
      if (bill.driveWebViewLink !== undefined) payload.driveWebViewLink = clip(bill.driveWebViewLink, 600);
      if (bill.mathStatus !== undefined) payload.mathStatus = bill.mathStatus;
      if (bill.mathDifference !== undefined) payload.mathDifference = Number(Number(bill.mathDifference).toFixed(2));
      if (bill.ocrSnapshotJson !== undefined) payload.ocrSnapshotJson = clip(bill.ocrSnapshotJson, 2000);
      if (bill.verificationHistory !== undefined) payload.verificationHistory = bill.verificationHistory.slice(-30);
      writes.push((b) => b.set(doc(db, `users/${uid}/bills/${bill.id}`), payload));
    }

    for (const ev of estimateVersions) {
      writes.push((b) =>
        b.set(doc(db, `users/${uid}/estimateVersions/${ev.id}`), {
          ownerId: uid,
          sessionId: clip(ev.sessionId || sessionId, 128),
          label: clip(ev.label || 'Estimate snapshot', 100),
          totalEstimated: num(ev.totalEstimated, 10_000_000),
          itemCount: Math.floor(num(ev.itemCount, 5000)),
          sourceSummary: clip(ev.sourceSummary || '', 240),
          createdAt: serverTimestamp(),
        }),
      );
    }

    for (const ph of priceHistory) {
      writes.push((b) =>
        b.set(doc(db, `users/${uid}/priceHistory/${ph.id}`), {
          ownerId: uid,
          itemKey: clip(ph.itemKey, 100),
          itemName: clip(ph.itemName, FIELD_LIMITS.itemName),
          category: clip(ph.category, FIELD_LIMITS.category),
          originalQuantity: num(ph.originalQuantity, 100000),
          originalUnit: clip(ph.originalUnit, FIELD_LIMITS.unit),
          originalTotal: num(ph.originalTotal, 10_000_000),
          baseUnit: clip(ph.baseUnit, 32),
          pricePerBaseUnit: num(ph.pricePerBaseUnit, 10_000_000),
          shopName: clip(ph.shopName || '', FIELD_LIMITS.shopName),
          sessionId,
          purchasedDate: clip(ph.purchasedDate || todayISO(), 32),
          createdAt: serverTimestamp(),
        }),
      );
    }

    const chunkSize = 350;
    for (let i = 0; i < writes.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const fn of writes.slice(i, i + chunkSize)) fn(batch);
      await batch.commit();
    }

    if (wasCompleted) {
      await updateDoc(doc(db, sessionPath), {
        status: 'completed',
        stage: 4,
        shopNames: (session.shopNames || []).slice(0, 30),
        estimatedTotal: num(session.estimatedTotal, 10_000_000),
        calculatedActualTotal: num(session.calculatedActualTotal, 10_000_000),
        finalActualTotal: num(session.finalActualTotal, 10_000_000),
        finalAdjustmentNote: clip(session.finalAdjustmentNote || '', 300),
        purchasedCount: Math.floor(num(session.purchasedCount, 5000)),
        pendingCount: Math.floor(num(session.pendingCount, 5000)),
        billCount: Math.floor(num(session.billCount, 500)),
        unverifiedBillCount: Math.floor(num(session.unverifiedBillCount, 500)),
        savingsOrOverspend:
          Number.isFinite(Number(session.savingsOrOverspend))
            ? Math.max(-10_000_000, Math.min(10_000_000, Number(session.savingsOrOverspend)))
            : 0,
        completedAtMs: num(session.completedAtMs || Date.now(), 9999999999999),
        notes: clip(session.notes || '', FIELD_LIMITS.sessionNotes),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, sessionPath);
  }
}

export async function clearListItems(uid: string, itemIds: string[]): Promise<void> {
  if (itemIds.length === 0) return;
  try {
    const chunkSize = 400;
    for (let i = 0; i < itemIds.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const id of itemIds.slice(i, i + chunkSize)) {
        batch.delete(doc(db, `users/${uid}/items/${id}`));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/items`);
  }
}

export async function createQuickPurchaseSession(
  uid: string,
  input: {
    shopName: string;
    tripDate: string;
    totalAmount: number;
    notes?: string;
    items?: Array<{
      name: string;
      quantity: number;
      unit: string;
      totalPrice: number;
      category?: string;
    }>;
  },
): Promise<ShoppingSession> {
  const sessionId = makeSafeId('trip');
  const sessionPath = `users/${uid}/sessions/${sessionId}`;
  const cleanShop = clip(input.shopName, FIELD_LIMITS.shopName) || 'Local Shop';
  const cleanDate = clip(input.tripDate || todayISO(), 32);
  const total = num(input.totalAmount, 10_000_000);
  const cleanTitle = clip(`${cleanShop} purchase`, FIELD_LIMITS.sessionTitle) || 'Quick Purchase';
  const lineItems = (input.items || []).filter((it) => it.name.trim()).slice(0, 60);

  const initialPayload = {
    ownerId: uid,
    title: cleanTitle,
    status: 'shopping' as const,
    stage: 4,
    selectedListIds: [] as string[],
    shopNames: [cleanShop],
    estimatedTotal: total,
    calculatedActualTotal: total,
    finalActualTotal: 0,
    finalAdjustmentNote: '',
    purchasedCount: Math.max(1, lineItems.length),
    pendingCount: 0,
    billCount: 0,
    unverifiedBillCount: 0,
    savingsOrOverspend: 0,
    notes: clip(input.notes || 'Quick logged purchase', FIELD_LIMITS.sessionNotes),
    completedAtMs: 0,
    tripDate: cleanDate,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    // 1. Create active session (matches Firestore rules: create status in planning/estimating/shopping)
    await setDoc(doc(db, sessionPath), initialPayload);

    // 2. Write optional line items + price history + complete session atomically
    const batch = writeBatch(db);
    for (const it of lineItems) {
      const qty = Math.max(0.001, num(it.quantity, 100000));
      const lineTotal = num(it.totalPrice, 10_000_000);
      const unitPrice = Number((lineTotal / qty).toFixed(2));
      const pId = makeSafeId('pur');
      const category = clip(it.category || guessCategory(it.name), FIELD_LIMITS.category);
      batch.set(doc(db, `users/${uid}/sessions/${sessionId}/purchases/${pId}`), {
        ownerId: uid,
        sessionId,
        sourceItemId: '',
        itemName: clip(it.name, FIELD_LIMITS.itemName),
        category,
        plannedQuantity: qty,
        quantityPurchased: qty,
        unit: clip(it.unit || 'piece', FIELD_LIMITS.unit),
        estimatedUnitPrice: unitPrice,
        estimatedTotal: lineTotal,
        unitPrice,
        totalPrice: lineTotal,
        shopName: cleanShop,
        status: 'purchased',
        substituteName: '',
        notes: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (lineTotal > 0) {
        const norm = normalizePrice(lineTotal, qty, it.unit || 'piece');
        const phId = makeSafeId('ph');
        batch.set(doc(db, `users/${uid}/priceHistory/${phId}`), {
          ownerId: uid,
          itemKey: makeItemKey(it.name),
          itemName: clip(it.name, FIELD_LIMITS.itemName),
          category,
          originalQuantity: qty,
          originalUnit: clip(it.unit || 'piece', FIELD_LIMITS.unit),
          originalTotal: lineTotal,
          baseUnit: norm.baseUnit,
          pricePerBaseUnit: num(norm.pricePerBaseUnit, 10_000_000),
          shopName: cleanShop,
          sessionId,
          purchasedDate: cleanDate,
          createdAt: serverTimestamp(),
        });
      }
    }

    const completedAtMs = Date.now();
    batch.update(doc(db, sessionPath), {
      status: 'completed',
      stage: 4,
      shopNames: [cleanShop],
      estimatedTotal: total,
      calculatedActualTotal: total,
      finalActualTotal: total,
      finalAdjustmentNote: 'Quick logged past purchase',
      purchasedCount: Math.max(1, lineItems.length),
      pendingCount: 0,
      billCount: 0,
      unverifiedBillCount: 0,
      savingsOrOverspend: 0,
      completedAtMs,
      notes: clip(input.notes || 'Quick logged purchase', FIELD_LIMITS.sessionNotes),
      updatedAt: serverTimestamp(),
    });

    const evtId = makeSafeId('evt');
    batch.set(doc(db, `users/${uid}/auditEvents/${evtId}`), {
      ownerId: uid,
      eventType: 'trip_completed',
      summary: clip(`Logged quick purchase at ${cleanShop} — ₹${total.toFixed(0)}`, 240),
      refId: sessionId,
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    return {
      ...initialPayload,
      id: sessionId,
      status: 'completed',
      finalActualTotal: total,
      finalAdjustmentNote: 'Quick logged past purchase',
      completedAtMs,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, sessionPath);
  }
}

// -------------------- PRICE HISTORY --------------------

export async function fetchPriceHistory(uid: string): Promise<PriceHistoryEntry[]> {
  const path = `users/${uid}/priceHistory`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('purchasedDate', 'desc'),
      limit(400),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<PriceHistoryEntry, 'id'>), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// -------------------- LOCAL QUOTES (PRICE COMPARISON) --------------------

export async function fetchLocalQuotes(uid: string): Promise<LocalQuote[]> {
  const path = `users/${uid}/localQuotes`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('checkedDate', 'desc'),
      limit(200),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<LocalQuote, 'id'>), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createLocalQuote(
  uid: string,
  input: {
    itemName: string;
    quantity: number;
    unit: string;
    priceTotal: number;
    shopName: string;
    locality?: string;
    sourceUrl?: string;
    checkedDate?: string;
  },
): Promise<LocalQuote> {
  const id = makeSafeId('quote');
  const path = `users/${uid}/localQuotes/${id}`;
  const qty = Math.max(0.001, num(input.quantity, 100000));
  const priceTotal = num(input.priceTotal, 10_000_000);
  const norm = normalizePrice(priceTotal, qty, input.unit || 'piece');
  const payload = {
    ownerId: uid,
    itemKey: makeItemKey(input.itemName),
    itemName: clip(input.itemName, FIELD_LIMITS.itemName) || 'Item',
    quantity: qty,
    unit: clip(input.unit || 'piece', FIELD_LIMITS.unit),
    baseUnit: norm.baseUnit,
    priceTotal,
    pricePerBaseUnit: num(norm.pricePerBaseUnit, 10_000_000),
    shopName: clip(input.shopName, FIELD_LIMITS.shopName) || 'Local Shop',
    locality: clip(input.locality || '', 120),
    sourceUrl: clip(input.sourceUrl || '', 500),
    checkedDate: clip(input.checkedDate || todayISO(), 32),
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, path), payload);
    return { ...payload, id };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteLocalQuote(uid: string, quoteId: string): Promise<void> {
  const path = `users/${uid}/localQuotes/${quoteId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// -------------------- ESTIMATE VERSIONS --------------------

export async function fetchEstimateVersions(uid: string): Promise<EstimateVersion[]> {
  const path = `users/${uid}/estimateVersions`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<EstimateVersion, 'id'>), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveEstimateVersion(
  uid: string,
  input: {
    sessionId: string;
    label: string;
    totalEstimated: number;
    itemCount: number;
    sourceSummary: string;
  },
): Promise<EstimateVersion> {
  const id = makeSafeId('est');
  const path = `users/${uid}/estimateVersions/${id}`;
  const payload = {
    ownerId: uid,
    sessionId: clip(input.sessionId, 128),
    label: clip(input.label, 100) || 'Estimate snapshot',
    totalEstimated: num(input.totalEstimated, 10_000_000),
    itemCount: Math.floor(num(input.itemCount, 5000)),
    sourceSummary: clip(input.sourceSummary, 240),
    createdAt: serverTimestamp(),
  };
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, path), payload);
    const evtId = makeSafeId('evt');
    batch.set(doc(db, `users/${uid}/auditEvents/${evtId}`), {
      ownerId: uid,
      eventType: 'estimate_snapshot',
      summary: clip(`Saved estimate "${payload.label}" — ₹${payload.totalEstimated.toFixed(0)}`, 240),
      refId: id,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return { ...payload, id };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// -------------------- AUDIT EVENTS --------------------

export async function logAuditEvent(
  uid: string,
  eventType: AuditEvent['eventType'],
  summary: string,
  refId = '',
): Promise<void> {
  const id = makeSafeId('evt');
  const path = `users/${uid}/auditEvents/${id}`;
  try {
    await setDoc(doc(db, path), {
      ownerId: uid,
      eventType,
      summary: clip(summary, 240),
      refId: clip(refId, 128),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit log error
  }
}
