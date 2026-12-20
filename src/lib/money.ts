// Integer-paise monetary helpers and Indian receipt amount parsing

export function toPaise(rupees: number | null | undefined): number {
  const n = Number(rupees);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100);
}

export function fromPaise(paise: number | null | undefined): number {
  const n = Number(paise);
  if (!Number.isFinite(n)) return 0;
  return Number((n / 100).toFixed(2));
}

export function calculateLineTotalPaise(quantity: number, unitPricePaise: number): number {
  if (!Number.isFinite(quantity) || quantity < 0) return 0;
  if (!Number.isFinite(unitPricePaise) || unitPricePaise < 0) return 0;
  return Math.round(quantity * Math.round(unitPricePaise));
}

/**
 * Parses Indian currency strings like "₹1,250.50", "Rs. 45/-", "INR 899".
 */
export function parseReceiptMoney(value: unknown): number | null {
  if (value == null || String(value).trim() === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  let normalized = String(value).trim();
  if (normalized.endsWith('/-')) {
    normalized = normalized.slice(0, -2);
  }
  normalized = normalized
    .toUpperCase()
    .replaceAll('INR', '')
    .replaceAll('RS.', '')
    .replaceAll('RS', '')
    .replaceAll('₹', '')
    .replaceAll(',', '')
    .replace(/\s+/g, '');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export interface BillReconciliationResult {
  lineTotalPaise: number;
  expectedFromLinesPaise: number;
  billTotalPaise: number;
  differencePaise: number;
  hasDiscrepancy: boolean;
}

/**
 * Reconciles line-item totals against a printed final payable bill total using integer paise.
 * Line rows explain the bill total and are never added to the bill total a second time.
 */
export function reconcileBillPaise(input: {
  lineRowTotalsRupees: number[];
  taxRupees: number;
  discountRupees: number;
  otherChargesRupees: number;
  roundOffRupees?: number;
  adjustmentsRupees?: number;
  taxInclusive?: boolean;
  billTotalRupees: number;
  subtotalRupees?: number;
  tolerancePaise?: number;
}): BillReconciliationResult {
  const lineTotalPaise = input.lineRowTotalsRupees.reduce((sum, val) => sum + toPaise(val), 0);
  const taxPaise = input.taxInclusive ? 0 : toPaise(input.taxRupees);
  const discountPaise = toPaise(input.discountRupees);
  const otherPaise = toPaise(input.otherChargesRupees);
  const roundOffPaise = Number.isFinite(Number(input.roundOffRupees))
    ? Math.round(Number(input.roundOffRupees) * 100)
    : 0;
  const adjustmentsPaise = Number.isFinite(Number(input.adjustmentsRupees))
    ? Math.round(Number(input.adjustmentsRupees) * 100)
    : 0;
  const billTotalPaise = toPaise(input.billTotalRupees);
  const basePaise =
    lineTotalPaise > 0 ? lineTotalPaise : toPaise(input.subtotalRupees ?? 0);

  const expectedFromLinesPaise = Math.max(
    0,
    basePaise + taxPaise + otherPaise + adjustmentsPaise + roundOffPaise - discountPaise,
  );
  const differencePaise = billTotalPaise > 0 ? billTotalPaise - expectedFromLinesPaise : 0;
  // Household-friendly Indian retail rounding tolerance: ±₹1.00 (100 paise) by default
  const tolerance =
    input.tolerancePaise !== undefined && Number.isFinite(input.tolerancePaise) && input.tolerancePaise >= 0
      ? Math.round(input.tolerancePaise)
      : 100;
  const hasDiscrepancy = billTotalPaise > 0 && Math.abs(differencePaise) > tolerance;

  return {
    lineTotalPaise,
    expectedFromLinesPaise,
    billTotalPaise,
    differencePaise,
    hasDiscrepancy,
  };
}

export interface ShopAccountingSummary {
  shopName: string;
  billCount: number;
  verifiedCount: number;
  needsActionCount: number;
  verifiedTotalPaise: number;
  excludedCount: number;
}

export interface TripAccountingBreakdown {
  estimatedTotalPaise: number;
  verifiedBillTotalPaise: number;
  includedBillTotalPaise: number;
  matchedBillItemsPaise: number;
  unmatchedBillAmountPaise: number;
  unbilledItemTotalPaise: number;
  purchasedLinesTotalPaise: number;
  totalDiscountsPaise: number;
  totalTaxPaise: number;
  totalOtherChargesPaise: number;
  totalRoundOffPaise: number;
  totalAdjustmentsPaise: number;
  calculatedActualPaise: number;
  shopsBreakdown: ShopAccountingSummary[];
}

/**
 * Prevents double-counting between included bill totals and the individual purchased items
 * that belong to those bills. Items without a matched bill contribute separately.
 */
export function computeTripAccountingPaise(input: {
  items: Array<{
    id: string;
    excludedFromEstimate: boolean;
    estimatedTotal: number;
    actualTotal: number;
    status: string;
  }>;
  bills: Array<{
    shopName?: string;
    totalAmount: number;
    tax: number;
    discount: number;
    otherCharges?: number;
    roundOff?: number;
    adjustments?: number;
    status: string;
    includedInActual?: boolean;
    lineItems: Array<{ matchedItemId?: string; totalPrice?: number }>;
  }>;
}): TripAccountingBreakdown {
  const estimatedTotalPaise = input.items
    .filter((i) => !i.excludedFromEstimate)
    .reduce((sum, i) => sum + toPaise(i.estimatedTotal), 0);

  const isExcluded = (b: { status: string; includedInActual?: boolean }) =>
    b.includedInActual === false ||
    b.status === 'duplicate' ||
    b.status === 'void' ||
    b.status === 'excluded';

  const activeBills = input.bills.filter((b) => !isExcluded(b));
  const verifiedBills = activeBills.filter((b) => b.status === 'verified');
  const verifiedBillTotalPaise = verifiedBills.reduce((sum, b) => sum + toPaise(b.totalAmount), 0);
  const includedBillTotalPaise = activeBills.reduce((sum, b) => sum + toPaise(b.totalAmount), 0);
  const totalDiscountsPaise = verifiedBills.reduce((sum, b) => sum + toPaise(b.discount), 0);
  const totalTaxPaise = verifiedBills.reduce((sum, b) => sum + toPaise(b.tax), 0);
  const totalOtherChargesPaise = verifiedBills.reduce((sum, b) => sum + toPaise(b.otherCharges || 0), 0);
  const totalRoundOffPaise = verifiedBills.reduce(
    (sum, b) => sum + (Number.isFinite(Number(b.roundOff)) ? Math.round(Number(b.roundOff) * 100) : 0),
    0,
  );
  const totalAdjustmentsPaise = verifiedBills.reduce(
    (sum, b) => sum + (Number.isFinite(Number(b.adjustments)) ? Math.round(Number(b.adjustments) * 100) : 0),
    0,
  );

  const billedItemIds = new Set<string>();
  let matchedBillLinesPaise = 0;
  for (const b of verifiedBills) {
    for (const li of b.lineItems || []) {
      if (li.matchedItemId) {
        billedItemIds.add(li.matchedItemId);
        matchedBillLinesPaise += toPaise(li.totalPrice || 0);
      }
    }
  }

  const boughtItems = input.items.filter(
    (i) => i.status === 'purchased' || i.status === 'partial' || i.status === 'substituted',
  );
  const purchasedLinesTotalPaise = boughtItems.reduce((sum, i) => sum + toPaise(i.actualTotal), 0);
  const matchedBillItemsPaise = boughtItems
    .filter((i) => billedItemIds.has(i.id))
    .reduce((sum, i) => sum + toPaise(i.actualTotal), 0);
  const unbilledItemTotalPaise = boughtItems
    .filter((i) => !billedItemIds.has(i.id))
    .reduce((sum, i) => sum + toPaise(i.actualTotal), 0);

  // Unmatched bill amount = verified bill grand totals minus matched line totals (captures extra bill items, tax, round-off)
  const unmatchedBillAmountPaise = Math.max(0, verifiedBillTotalPaise - matchedBillLinesPaise);

  // Never count unverified bills as confirmed amounts; never double-count matched items
  const calculatedActualPaise =
    verifiedBillTotalPaise > 0
      ? verifiedBillTotalPaise + unbilledItemTotalPaise
      : purchasedLinesTotalPaise;

  // Per-shop bill breakdown
  const shopMap = new Map<string, ShopAccountingSummary>();
  for (const b of input.bills) {
    const label = (b.shopName || 'Store').trim() || 'Store';
    const key = label.toLowerCase();
    const cur = shopMap.get(key) || {
      shopName: label,
      billCount: 0,
      verifiedCount: 0,
      needsActionCount: 0,
      verifiedTotalPaise: 0,
      excludedCount: 0,
    };
    cur.billCount += 1;
    if (isExcluded(b)) {
      cur.excludedCount += 1;
    } else if (b.status === 'verified') {
      cur.verifiedCount += 1;
      cur.verifiedTotalPaise += toPaise(b.totalAmount);
    } else {
      cur.needsActionCount += 1;
    }
    shopMap.set(key, cur);
  }

  return {
    estimatedTotalPaise,
    verifiedBillTotalPaise,
    includedBillTotalPaise,
    matchedBillItemsPaise,
    unmatchedBillAmountPaise,
    unbilledItemTotalPaise,
    purchasedLinesTotalPaise,
    totalDiscountsPaise,
    totalTaxPaise,
    totalOtherChargesPaise,
    totalRoundOffPaise,
    totalAdjustmentsPaise,
    calculatedActualPaise,
    shopsBreakdown: Array.from(shopMap.values()).sort((a, b) => b.verifiedTotalPaise - a.verifiedTotalPaise),
  };
}

export function retailerSearchLinks(productName: string, postalCode?: string) {
  const q = String(productName ?? '').trim();
  const encoded = encodeURIComponent(q);
  const locSuffix = postalCode && /^\d{6}$/.test(postalCode) ? ` ${postalCode}` : '';
  const encodedLoc = encodeURIComponent(`${q}${locSuffix}`.trim());
  if (!encoded) return [];
  return [
    { retailer: 'BigBasket', url: `https://www.bigbasket.com/ps/?q=${encoded}` },
    { retailer: 'JioMart', url: `https://www.jiomart.com/search/${encoded}` },
    { retailer: 'Amazon India', url: `https://www.amazon.in/s?k=${encoded}` },
    { retailer: 'Google Shopping', url: `https://www.google.com/search?tbm=shop&q=${encodedLoc}` },
  ];
}
