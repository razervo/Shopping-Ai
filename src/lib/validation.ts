import {
  STANDARD_UNITS,
  type Bill,
  type ItemStatus,
  type ShoppingItem,
  type ShoppingSession,
  type TripWorkflowStatus,
  type UserProfile,
} from '../types';
import { validateSavedBillMath } from './billMath';

export interface FieldValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

// -------------------- PROFILE --------------------

export function isValidIndianPin(pin: string): boolean {
  const cleaned = pin.replace(/\D/g, '');
  return /^[1-9][0-9]{5}$/.test(cleaned);
}

export function isProfileSetupComplete(profile: UserProfile | null | undefined): boolean {
  if (!profile) return false;
  return isValidIndianPin(profile.postalCode || '') && Boolean((profile.locality || '').trim());
}

export function validateProfileLocation(input: {
  postalCode: string;
  locality: string;
  phone?: string;
}): FieldValidationResult {
  const errors: Record<string, string> = {};
  const cleanedPin = input.postalCode.replace(/\D/g, '');

  if (!cleanedPin) {
    errors.postalCode = 'Enter your 6-digit Indian PIN code to compare local grocery prices.';
  } else if (cleanedPin.length !== 6 || !/^[1-9][0-9]{5}$/.test(cleanedPin)) {
    errors.postalCode = 'PIN code must be exactly 6 digits (e.g. 560038).';
  }

  if (!input.locality.trim()) {
    errors.locality = 'Enter your locality, neighbourhood, or nearest market.';
  }

  if (input.phone && input.phone.trim()) {
    const digits = input.phone.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 13) {
      errors.phone = 'Enter a valid 10-digit mobile number or leave it blank.';
    }
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

// -------------------- TRIP --------------------

export function validateTripForm(input: {
  title: string;
  tripDate: string;
}): FieldValidationResult {
  const errors: Record<string, string> = {};
  if (!input.title.trim()) {
    errors.title = 'Enter a trip name (e.g. Monthly Grocery or Weekly Shopping).';
  }
  if (!input.tripDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.tripDate)) {
    errors.tripDate = 'Choose a valid shopping date.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

// -------------------- ITEMS --------------------

export function isStandardUnit(unit: string): boolean {
  const u = unit.trim().toLowerCase();
  return STANDARD_UNITS.some((std) => std === u);
}

export function getItemMissingFields(item: {
  name: string;
  quantity: number | null | undefined;
  unit: string | null | undefined;
}): string[] {
  const missing: string[] = [];
  if (!item.name || !item.name.trim()) missing.push('name');
  if (item.quantity === null || item.quantity === undefined || !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0) {
    missing.push('quantity');
  }
  if (!item.unit || !item.unit.trim()) missing.push('unit');
  return missing;
}

export function isItemComplete(item: Pick<ShoppingItem, 'name' | 'quantity' | 'unit'>): boolean {
  return getItemMissingFields(item).length === 0;
}

export function validateListForEstimate(items: ShoppingItem[]): {
  ready: boolean;
  completeItems: ShoppingItem[];
  incompleteItems: ShoppingItem[];
  message: string | null;
} {
  const completeItems = items.filter(isItemComplete);
  const incompleteItems = items.filter((i) => !isItemComplete(i));

  if (items.length === 0) {
    return {
      ready: false,
      completeItems,
      incompleteItems,
      message: 'Add at least one item before continuing to Estimate.',
    };
  }
  if (incompleteItems.length > 0) {
    return {
      ready: false,
      completeItems,
      incompleteItems,
      message: `Complete or remove ${incompleteItems.length} item${incompleteItems.length === 1 ? '' : 's'} marked Needs Details before continuing.`,
    };
  }
  return {
    ready: true,
    completeItems,
    incompleteItems,
    message: null,
  };
}

/**
 * Computes a deterministic signature of item names, quantities, units, and exclusions
 * so editing an item after estimating automatically marks the estimate Outdated.
 */
export function computeItemsSignature(items: ShoppingItem[]): string {
  const rows = [...items]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(
      (i) =>
        `${i.id}:${i.name.trim().toLowerCase()}:${Number(i.quantity) || 0}:${(i.unit || '').trim().toLowerCase()}:${i.excludedFromEstimate ? 0 : 1}`,
    );
  const joined = rows.join('|');
  // Compact hash so it stays safely under the 1200-char Firestore rule cap
  let h1 = 0xdeadbeef ^ joined.length;
  let h2 = 0x41c6ce57 ^ joined.length;
  for (let i = 0; i < joined.length; i++) {
    const ch = joined.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `v1_${items.length}_${(h2 >>> 0).toString(36)}_${(h1 >>> 0).toString(36)}`;
}

// -------------------- ESTIMATE --------------------

export function isEstimateOutdated(
  session: ShoppingSession | null,
  tripItems: ShoppingItem[],
): boolean {
  if (!session) return false;
  if (session.estimateOutdated) return true;
  if (!session.estimateReviewed && !session.estimateSkipped) return false;
  if (!session.estimateItemsSignature) return false;
  return session.estimateItemsSignature !== computeItemsSignature(tripItems);
}

export function validateEstimateReady(
  session: ShoppingSession | null,
  tripItems: ShoppingItem[],
): {
  ready: boolean;
  pricedCount: number;
  unpricedCount: number;
  unavailableCount: number;
  excludedCount: number;
  outdated: boolean;
  message: string | null;
} {
  const included = tripItems.filter((i) => !i.excludedFromEstimate);
  const pricedCount = included.filter((i) => i.estimatedTotal > 0 || i.estimatedUnitPrice > 0).length;
  const unavailableCount = included.filter((i) => Boolean(i.priceUnavailable)).length;
  const unpricedCount = included.filter(
    (i) => (i.estimatedTotal <= 0 && i.estimatedUnitPrice <= 0) && !i.priceUnavailable,
  ).length;
  const excludedCount = tripItems.filter((i) => i.excludedFromEstimate).length;
  const outdated = isEstimateOutdated(session, tripItems);

  if (tripItems.length === 0) {
    return {
      ready: false,
      pricedCount,
      unpricedCount,
      unavailableCount,
      excludedCount,
      outdated,
      message: 'Add at least one item in Plan before estimating.',
    };
  }
  if (included.length === 0 && !session?.estimateSkipped) {
    return {
      ready: false,
      pricedCount,
      unpricedCount,
      unavailableCount,
      excludedCount,
      outdated,
      message: 'Include at least one item or choose Skip estimation for this trip.',
    };
  }
  const listValid = validateListForEstimate(tripItems);
  if (!listValid.ready) {
    return {
      ready: false,
      pricedCount,
      unpricedCount,
      unavailableCount,
      excludedCount,
      outdated,
      message: listValid.message,
    };
  }
  return {
    ready: true,
    pricedCount,
    unpricedCount,
    unavailableCount,
    excludedCount,
    outdated,
    message: null,
  };
}

// -------------------- PURCHASE (STAGE 3) --------------------

export function isBoughtStatus(status: ItemStatus): boolean {
  return status === 'purchased' || status === 'partial' || status === 'substituted';
}

export function isItemFinalStatus(status: ItemStatus): boolean {
  return status !== 'pending';
}

export function getMatchedBillLineIds(sessionBills: Bill[]): Set<string> {
  const matched = new Set<string>();
  for (const b of sessionBills) {
    if (b.status === 'duplicate' || b.status === 'void' || b.status === 'excluded' || b.includedInActual === false) {
      continue;
    }
    for (const li of b.lineItems || []) {
      if (li.matchedItemId) matched.add(li.matchedItemId);
    }
  }
  return matched;
}

export function validateItemPurchase(
  item: ShoppingItem,
  matchedBillIds: Set<string>,
): { valid: boolean; reason: string | null } {
  if (item.status === 'pending') {
    return { valid: false, reason: 'Choose Purchased, Partial, Unavailable, Not Purchased, or Substitute.' };
  }
  if (item.status === 'unavailable' || item.status === 'not_purchased') {
    return { valid: true, reason: null };
  }
  if (item.status === 'substituted' && !item.substituteName.trim()) {
    return { valid: false, reason: 'Enter the replacement product name.' };
  }
  const hasQty = Number(item.actualQuantity) > 0;
  const hasAmount = Number(item.actualTotal) > 0 || matchedBillIds.has(item.id);
  if (!hasQty) {
    return { valid: false, reason: 'Enter actual quantity purchased.' };
  }
  if (!hasAmount) {
    return { valid: false, reason: 'Enter actual ₹ amount or match a bill line.' };
  }
  return { valid: true, reason: null };
}

export function validateShoppingStage(
  tripItems: ShoppingItem[],
  sessionBills: Bill[],
): {
  ready: boolean;
  pendingCount: number;
  invalidPurchased: Array<{ item: ShoppingItem; reason: string }>;
  purchasedCount: number;
  unavailableCount: number;
  notPurchasedCount: number;
  message: string | null;
} {
  const matchedBillIds = getMatchedBillLineIds(sessionBills);
  const pendingCount = tripItems.filter((i) => i.status === 'pending').length;
  const purchasedCount = tripItems.filter((i) => isBoughtStatus(i.status)).length;
  const unavailableCount = tripItems.filter((i) => i.status === 'unavailable').length;
  const notPurchasedCount = tripItems.filter((i) => i.status === 'not_purchased').length;

  const invalidPurchased: Array<{ item: ShoppingItem; reason: string }> = [];
  for (const item of tripItems) {
    if (item.status === 'pending') continue;
    const check = validateItemPurchase(item, matchedBillIds);
    if (!check.valid && check.reason) {
      invalidPurchased.push({ item, reason: check.reason });
    }
  }

  if (tripItems.length === 0) {
    return {
      ready: false,
      pendingCount,
      invalidPurchased,
      purchasedCount,
      unavailableCount,
      notPurchasedCount,
      message: 'Add items to this trip in Plan before completing shopping.',
    };
  }
  if (pendingCount > 0) {
    return {
      ready: false,
      pendingCount,
      invalidPurchased,
      purchasedCount,
      unavailableCount,
      notPurchasedCount,
      message: `Mark all remaining items (${pendingCount} pending) as Purchased, Partial, Unavailable, Not Purchased, or Substituted.`,
    };
  }
  if (invalidPurchased.length > 0) {
    return {
      ready: false,
      pendingCount,
      invalidPurchased,
      purchasedCount,
      unavailableCount,
      notPurchasedCount,
      message: `Fix actual quantity or ₹ amount for ${invalidPurchased.length} item${invalidPurchased.length === 1 ? '' : 's'} before continuing.`,
    };
  }
  return {
    ready: true,
    pendingCount,
    invalidPurchased,
    purchasedCount,
    unavailableCount,
    notPurchasedCount,
    message: null,
  };
}

// -------------------- BILLS (STAGE 4) --------------------

export function isBillExcluded(bill: Pick<Bill, 'status' | 'includedInActual'>): boolean {
  return (
    bill.status === 'duplicate' ||
    bill.status === 'void' ||
    bill.status === 'excluded' ||
    bill.includedInActual === false
  );
}

export function validateBillForSave(input: {
  shopName: string;
  purchaseDate: string;
  totalAmount: number;
  lineCount: number;
  status: Bill['status'];
  hasDiscrepancy: boolean;
  varianceLevel?: 'match' | 'rounding' | 'minor' | 'major';
  mathDifference?: number;
}): FieldValidationResult {
  const errors: Record<string, string> = {};
  if (!input.shopName.trim()) {
    errors.shopName = 'Enter the shop or store name.';
  }
  if (!input.purchaseDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.purchaseDate)) {
    errors.purchaseDate = 'Enter a valid bill date.';
  }
  if (input.status !== 'duplicate' && input.status !== 'void' && input.status !== 'excluded') {
    if (!(Number(input.totalAmount) > 0) && input.lineCount === 0) {
      errors.totalAmount = 'Enter the total amount paid (₹) or add at least one item.';
    }
    const isMajor =
      input.varianceLevel !== undefined ? input.varianceLevel === 'major' : input.hasDiscrepancy;
    if (input.status === 'verified' && isMajor) {
      const diffTxt =
        input.mathDifference !== undefined
          ? ` (off by ${input.mathDifference > 0 ? '+' : ''}₹${input.mathDifference.toFixed(2)})`
          : '';
      errors.totalAmount = `Big difference in total${diffTxt}. Check the total paid against the bill photo, or tap Save for review.`;
    }
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateBillsForCompletion(sessionBills: Bill[]): {
  ready: boolean;
  verifiedBills: Bill[];
  needsReviewBills: Bill[];
  needsCorrectionBills: Bill[];
  excludedBills: Bill[];
  missingTotalBills: Bill[];
  message: string | null;
} {
  const excludedBills = sessionBills.filter(isBillExcluded);
  const activeBills = sessionBills.filter((b) => !isBillExcluded(b));
  const missingTotalBills = activeBills.filter((b) => !(Number(b.totalAmount) > 0));
  const needsCorrectionBills = activeBills.filter((b) => {
    if (b.status === 'needs_correction') return true;
    const math = validateSavedBillMath(b);
    if (math.varianceLevel === 'major') return true;
    return Boolean(b.discrepancyFlag && b.status !== 'verified');
  });
  const verifiedBills = activeBills.filter(
    (b) => b.status === 'verified' && !needsCorrectionBills.some((c) => c.id === b.id),
  );
  const needsReviewBills = activeBills.filter(
    (b) => b.status !== 'verified' && !needsCorrectionBills.some((c) => c.id === b.id),
  );

  if (missingTotalBills.length > 0) {
    return {
      ready: false,
      verifiedBills,
      needsReviewBills,
      needsCorrectionBills,
      excludedBills,
      missingTotalBills,
      message: `${missingTotalBills.length} included bill${missingTotalBills.length === 1 ? ' is' : 's are'} missing a final ₹ total. Correct or exclude before finishing.`,
    };
  }
  if (needsCorrectionBills.length > 0) {
    return {
      ready: false,
      verifiedBills,
      needsReviewBills,
      needsCorrectionBills,
      excludedBills,
      missingTotalBills,
      message: `${needsCorrectionBills.length} bill${needsCorrectionBills.length === 1 ? ' has' : 's have'} a calculation mismatch. Correct and verify, or explicitly exclude before finishing.`,
    };
  }
  if (needsReviewBills.length > 0) {
    return {
      ready: false,
      verifiedBills,
      needsReviewBills,
      needsCorrectionBills,
      excludedBills,
      missingTotalBills,
      message: `${needsReviewBills.length} bill${needsReviewBills.length === 1 ? '' : 's'} still need review. Verify or exclude before finishing.`,
    };
  }
  return {
    ready: true,
    verifiedBills,
    needsReviewBills,
    needsCorrectionBills,
    excludedBills,
    missingTotalBills,
    message: null,
  };
}

// -------------------- 8-STATUS STATE MACHINE --------------------

export function deriveTripWorkflowStatus(params: {
  session: ShoppingSession | null;
  tripItems: ShoppingItem[];
  sessionBills: Bill[];
}): TripWorkflowStatus {
  const { session, tripItems, sessionBills } = params;
  if (!session) return 'draft';
  if (session.status === 'completed') return 'completed';

  const listCheck = validateListForEstimate(tripItems);
  if (tripItems.length === 0) return 'draft';
  if (!listCheck.ready) return 'list_incomplete';

  const outdated = isEstimateOutdated(session, tripItems);
  if (!session.estimateReviewed && !session.estimateSkipped) {
    return 'ready_for_estimate';
  }
  if (outdated) {
    return 'ready_for_estimate';
  }

  const shopCheck = validateShoppingStage(tripItems, sessionBills);
  if (session.stage <= 2) {
    return 'estimate_reviewed';
  }
  if (!shopCheck.ready) {
    return 'shopping_in_progress';
  }

  const billCheck = validateBillsForCompletion(sessionBills);
  if (!billCheck.ready) {
    return 'bills_need_review';
  }
  return 'ready_to_finish';
}

export function canEnterStage(params: {
  targetStage: number;
  session: ShoppingSession | null;
  tripItems: ShoppingItem[];
  sessionBills: Bill[];
}): { allowed: boolean; reason: string | null } {
  const { targetStage, session, tripItems, sessionBills } = params;
  if (targetStage <= 1) return { allowed: true, reason: null };
  if (!session) {
    return { allowed: false, reason: 'Create a trip first.' };
  }

  const listCheck = validateListForEstimate(tripItems);
  if (!listCheck.ready) {
    return { allowed: false, reason: listCheck.message };
  }
  if (targetStage === 2) return { allowed: true, reason: null };

  const estReady = Boolean(session.estimateReviewed || session.estimateSkipped) && !isEstimateOutdated(session, tripItems);
  if (!estReady) {
    return {
      allowed: false,
      reason: isEstimateOutdated(session, tripItems)
        ? 'Your list changed after estimating. Review or skip the updated estimate before shopping.'
        : 'Review your estimate (or choose Skip estimation) before starting shopping.',
    };
  }
  if (targetStage === 3) return { allowed: true, reason: null };

  const shopCheck = validateShoppingStage(tripItems, sessionBills);
  if (!shopCheck.ready) {
    return { allowed: false, reason: shopCheck.message };
  }
  return { allowed: true, reason: null };
}
