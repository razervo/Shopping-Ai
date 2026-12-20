// Individual item-level Estimated vs Actual comparison engine with normalized unit-price math

import type { ActualPurchase, Bill, ItemStatus, ShoppingItem } from '../types';
import { toPaise, fromPaise } from './money';

export type ItemComparisonBadge =
  | 'under_estimate'
  | 'over_estimate'
  | 'equal'
  | 'partial'
  | 'not_purchased'
  | 'unavailable'
  | 'pending'
  | 'no_estimate';

export interface ItemComparisonRow {
  id: string;
  name: string;
  substituteName?: string;
  unit: string;
  category: string;
  status: ItemStatus;
  shopName: string;
  linkedBillShop?: string;
  linkedBillId?: string;
  plannedQuantity: number;
  estimatedUnitPrice: number;
  estimatedTotal: number;
  purchasedQuantity: number;
  actualUnitPrice: number;
  actualTotal: number;
  // Raw total difference (only strictly meaningful when plannedQty === purchasedQty)
  rawTotalDifference: number | null;
  // True when planned quantity != purchased quantity (or partial purchase)
  quantitiesDiffer: boolean;
  // Normalized unit-price comparison when both unit prices exist (> 0)
  unitPriceDifference: number | null;
  unitPriceDiffPercent: number | null;
  // Equivalent estimate for the purchased quantity (estUnitPrice * purchasedQty)
  normalizedEstimatedForPurchasedQty: number | null;
  // Difference comparing equivalent quantities (actualTotal - normalizedEstimatedForPurchasedQty)
  comparableDifference: number | null;
  badge: ItemComparisonBadge;
  badgeLabel: string;
  explanation: string;
}

export interface TripComparisonSummary {
  rows: ItemComparisonRow[];
  totalEstimated: number;
  totalActual: number;
  // Sum of negative comparable differences (positive number representing money saved)
  totalSavings: number;
  // Sum of positive comparable differences (positive number representing overspending)
  totalOverspending: number;
  // Net actual - estimated across comparable bought items
  netDifference: number;
  // Trip-wide raw actual - total estimated (including unbought items in estimate)
  rawTripDifference: number;
  overBudgetCount: number;
  underBudgetCount: number;
  equalCount: number;
  partialCount: number;
  notPurchasedCount: number;
  unavailableCount: number;
  noEstimateCount: number;
  pendingCount: number;
}

function buildLinkedBillMap(bills: Bill[] | undefined): Map<string, { billId: string; shopName: string }> {
  const map = new Map<string, { billId: string; shopName: string }>();
  if (!bills) return map;
  for (const b of bills) {
    if (b.status === 'duplicate' || b.status === 'void' || b.status === 'excluded' || b.includedInActual === false) {
      continue;
    }
    for (const li of b.lineItems || []) {
      if (li.matchedItemId && !map.has(li.matchedItemId)) {
        map.set(li.matchedItemId, { billId: b.id, shopName: b.shopName || 'Store' });
      }
    }
  }
  return map;
}

function buildRow(params: {
  id: string;
  name: string;
  substituteName?: string;
  unit: string;
  category: string;
  status: ItemStatus;
  shopName: string;
  linkedBill?: { billId: string; shopName: string };
  plannedQuantity: number;
  estimatedUnitPrice: number;
  estimatedTotal: number;
  purchasedQuantity: number;
  actualUnitPrice: number;
  actualTotal: number;
}): ItemComparisonRow {
  const plannedQty = Math.max(0, Number(params.plannedQuantity) || 0);
  const estTotalPaise = toPaise(params.estimatedTotal);
  const estUnitPaise =
    toPaise(params.estimatedUnitPrice) ||
    (plannedQty > 0 && estTotalPaise > 0 ? Math.round(estTotalPaise / plannedQty) : 0);

  const purchasedQty = Math.max(0, Number(params.purchasedQuantity) || 0);
  const actTotalPaise = toPaise(params.actualTotal);
  const actUnitPaise =
    toPaise(params.actualUnitPrice) ||
    (purchasedQty > 0 && actTotalPaise > 0 ? Math.round(actTotalPaise / purchasedQty) : 0);

  const estimatedUnitPrice = fromPaise(estUnitPaise);
  const estimatedTotal = fromPaise(estTotalPaise || (plannedQty > 0 ? Math.round(estUnitPaise * plannedQty) : 0));
  const actualUnitPrice = fromPaise(actUnitPaise);
  const actualTotal = fromPaise(actTotalPaise);

  const isBought =
    params.status === 'purchased' || params.status === 'partial' || params.status === 'substituted';

  // Non-purchased statuses: never treat as ₹0 savings or zero-cost purchases without explanation
  if (params.status === 'not_purchased') {
    return {
      ...params,
      linkedBillId: params.linkedBill?.billId,
      linkedBillShop: params.linkedBill?.shopName,
      plannedQuantity: plannedQty,
      estimatedUnitPrice,
      estimatedTotal,
      purchasedQuantity: 0,
      actualUnitPrice: 0,
      actualTotal: 0,
      rawTotalDifference: null,
      quantitiesDiffer: false,
      unitPriceDifference: null,
      unitPriceDiffPercent: null,
      normalizedEstimatedForPurchasedQty: null,
      comparableDifference: null,
      badge: 'not_purchased',
      badgeLabel: 'Not Purchased',
      explanation:
        estimatedTotal > 0
          ? `Planned ${plannedQty} ${params.unit} (est. ₹${estimatedTotal.toFixed(2)}) was not bought. Excluded from unit savings so it is not falsely treated as a ₹0 purchase.`
          : 'Marked not purchased for this trip.',
    };
  }

  if (params.status === 'unavailable') {
    return {
      ...params,
      linkedBillId: params.linkedBill?.billId,
      linkedBillShop: params.linkedBill?.shopName,
      plannedQuantity: plannedQty,
      estimatedUnitPrice,
      estimatedTotal,
      purchasedQuantity: 0,
      actualUnitPrice: 0,
      actualTotal: 0,
      rawTotalDifference: null,
      quantitiesDiffer: false,
      unitPriceDifference: null,
      unitPriceDiffPercent: null,
      normalizedEstimatedForPurchasedQty: null,
      comparableDifference: null,
      badge: 'unavailable',
      badgeLabel: 'Unavailable',
      explanation:
        estimatedTotal > 0
          ? `Out of stock at the shop. Planned estimate of ₹${estimatedTotal.toFixed(2)} is not counted as ₹0 spent.`
          : 'Item was unavailable at the shop.',
    };
  }

  if (!isBought) {
    return {
      ...params,
      linkedBillId: params.linkedBill?.billId,
      linkedBillShop: params.linkedBill?.shopName,
      plannedQuantity: plannedQty,
      estimatedUnitPrice,
      estimatedTotal,
      purchasedQuantity: 0,
      actualUnitPrice: 0,
      actualTotal: 0,
      rawTotalDifference: null,
      quantitiesDiffer: false,
      unitPriceDifference: null,
      unitPriceDiffPercent: null,
      normalizedEstimatedForPurchasedQty: null,
      comparableDifference: null,
      badge: 'pending',
      badgeLabel: 'Pending',
      explanation: 'Purchase has not been recorded yet.',
    };
  }

  // Bought items (purchased, partial, substituted)
  const quantitiesDiffer =
    plannedQty > 0 && purchasedQty > 0 && Math.abs(plannedQty - purchasedQty) > 0.0001;

  if (estUnitPaise === 0 && estTotalPaise === 0) {
    return {
      ...params,
      linkedBillId: params.linkedBill?.billId,
      linkedBillShop: params.linkedBill?.shopName,
      plannedQuantity: plannedQty,
      estimatedUnitPrice: 0,
      estimatedTotal: 0,
      purchasedQuantity: purchasedQty,
      actualUnitPrice,
      actualTotal,
      rawTotalDifference: null,
      quantitiesDiffer,
      unitPriceDifference: null,
      unitPriceDiffPercent: null,
      normalizedEstimatedForPurchasedQty: null,
      comparableDifference: null,
      badge: 'no_estimate',
      badgeLabel: params.status === 'partial' ? 'Partially Purchased' : 'No Estimate',
      explanation: `No estimate was recorded for this item. Actual spent: ₹${actualTotal.toFixed(2)} for ${purchasedQty} ${params.unit}.`,
    };
  }

  // Compare equivalent quantities using unit rate whenever quantities differ or partial purchase
  const normalizedEstPaise =
    quantitiesDiffer || params.status === 'partial'
      ? Math.round(estUnitPaise * purchasedQty)
      : toPaise(estimatedTotal);
  const comparableDiffPaise = actTotalPaise - normalizedEstPaise;
  const rawTotalDiffPaise = actTotalPaise - toPaise(estimatedTotal);

  const unitDiffPaise =
    estUnitPaise > 0 && actUnitPaise > 0 ? actUnitPaise - estUnitPaise : null;
  const unitPriceDiffPercent =
    estUnitPaise > 0 && unitDiffPaise !== null
      ? Number(((unitDiffPaise / estUnitPaise) * 100).toFixed(1))
      : null;

  let badge: ItemComparisonBadge;
  let badgeLabel: string;
  if (Math.abs(comparableDiffPaise) <= 1) {
    badge = 'equal';
    badgeLabel = params.status === 'partial' ? 'Partial · Same Rate' : 'Equal to Estimate';
  } else if (comparableDiffPaise > 1) {
    badge = 'over_estimate';
    badgeLabel = params.status === 'partial' ? 'Partial · Over Rate' : 'Over Estimate';
  } else {
    badge = 'under_estimate';
    badgeLabel = params.status === 'partial' ? 'Partial · Under Rate' : 'Under Estimate';
  }

  const diffRupees = fromPaise(comparableDiffPaise);
  const diffStr = `${diffRupees > 0 ? '+' : diffRupees < 0 ? '-' : ''}₹${Math.abs(diffRupees).toFixed(2)}`;
  const unitLabel = params.unit || 'unit';

  let explanation: string;
  if (quantitiesDiffer || params.status === 'partial') {
    explanation = `Planned ${plannedQty} ${unitLabel} @ ₹${estimatedUnitPrice.toFixed(2)} (est. ₹${estimatedTotal.toFixed(2)}), bought ${purchasedQty} ${unitLabel} @ ₹${actualUnitPrice.toFixed(2)} (spent ₹${actualTotal.toFixed(2)}). Normalized estimate for ${purchasedQty} ${unitLabel} = ₹${fromPaise(normalizedEstPaise).toFixed(2)} → ${diffStr} (${diffRupees > 0 ? 'higher rate' : diffRupees < 0 ? 'savings' : 'same rate'}).`;
  } else {
    explanation = `Actual ₹${actualTotal.toFixed(2)} − Estimate ₹${estimatedTotal.toFixed(2)} = ${diffStr} (${diffRupees > 0 ? 'overspending' : diffRupees < 0 ? 'savings' : 'exact match'}).`;
  }

  return {
    ...params,
    linkedBillId: params.linkedBill?.billId,
    linkedBillShop: params.linkedBill?.shopName,
    plannedQuantity: plannedQty,
    estimatedUnitPrice,
    estimatedTotal,
    purchasedQuantity: purchasedQty,
    actualUnitPrice,
    actualTotal,
    rawTotalDifference: fromPaise(rawTotalDiffPaise),
    quantitiesDiffer,
    unitPriceDifference: unitDiffPaise !== null ? fromPaise(unitDiffPaise) : null,
    unitPriceDiffPercent,
    normalizedEstimatedForPurchasedQty: fromPaise(normalizedEstPaise),
    comparableDifference: diffRupees,
    badge,
    badgeLabel,
    explanation,
  };
}

function summarizeRows(rows: ItemComparisonRow[]): TripComparisonSummary {
  let totalEstPaise = 0;
  let totalActPaise = 0;
  let totalSavingsPaise = 0;
  let totalOverspendingPaise = 0;
  let overBudgetCount = 0;
  let underBudgetCount = 0;
  let equalCount = 0;
  let partialCount = 0;
  let notPurchasedCount = 0;
  let unavailableCount = 0;
  let noEstimateCount = 0;
  let pendingCount = 0;

  for (const r of rows) {
    totalEstPaise += toPaise(r.estimatedTotal);
    if (r.status === 'purchased' || r.status === 'partial' || r.status === 'substituted') {
      totalActPaise += toPaise(r.actualTotal);
    }
    if (r.status === 'partial') partialCount += 1;
    if (r.status === 'not_purchased') notPurchasedCount += 1;
    if (r.status === 'unavailable') unavailableCount += 1;
    if (r.status === 'pending') pendingCount += 1;

    if (r.badge === 'no_estimate') {
      noEstimateCount += 1;
    } else if (r.comparableDifference !== null) {
      const dPaise = Math.round(r.comparableDifference * 100);
      if (dPaise > 1) {
        totalOverspendingPaise += dPaise;
        overBudgetCount += 1;
      } else if (dPaise < -1) {
        totalSavingsPaise += Math.abs(dPaise);
        underBudgetCount += 1;
      } else {
        equalCount += 1;
      }
    }
  }

  return {
    rows,
    totalEstimated: fromPaise(totalEstPaise),
    totalActual: fromPaise(totalActPaise),
    totalSavings: fromPaise(totalSavingsPaise),
    totalOverspending: fromPaise(totalOverspendingPaise),
    netDifference: fromPaise(totalOverspendingPaise - totalSavingsPaise),
    rawTripDifference: fromPaise(totalActPaise - totalEstPaise),
    overBudgetCount,
    underBudgetCount,
    equalCount,
    partialCount,
    notPurchasedCount,
    unavailableCount,
    noEstimateCount,
    pendingCount,
  };
}

export function compareShoppingItems(
  items: ShoppingItem[],
  bills?: Bill[],
): TripComparisonSummary {
  const linkedMap = buildLinkedBillMap(bills);
  const rows = items.map((item) =>
    buildRow({
      id: item.id,
      name: item.name,
      substituteName: item.substituteName,
      unit: item.unit,
      category: item.category,
      status: item.status,
      shopName: item.shopName || linkedMap.get(item.id)?.shopName || '',
      linkedBill: linkedMap.get(item.id),
      plannedQuantity: item.quantity,
      estimatedUnitPrice: item.estimatedUnitPrice,
      estimatedTotal: item.excludedFromEstimate ? 0 : item.estimatedTotal,
      purchasedQuantity: item.actualQuantity,
      actualUnitPrice: item.actualUnitPrice,
      actualTotal: item.actualTotal,
    }),
  );
  return summarizeRows(rows);
}

export function compareActualPurchases(
  purchases: ActualPurchase[],
  bills?: Bill[],
): TripComparisonSummary {
  const linkedMap = buildLinkedBillMap(bills);
  const rows = purchases.map((p) => {
    const linked = p.sourceItemId ? linkedMap.get(p.sourceItemId) : undefined;
    return buildRow({
      id: p.id,
      name: p.itemName,
      substituteName: p.substituteName,
      unit: p.unit,
      category: p.category,
      status: p.status,
      shopName: p.shopName || linked?.shopName || '',
      linkedBill: linked,
      plannedQuantity: p.plannedQuantity,
      estimatedUnitPrice: p.estimatedUnitPrice,
      estimatedTotal: p.estimatedTotal,
      purchasedQuantity: p.quantityPurchased,
      actualUnitPrice: p.unitPrice,
      actualTotal: p.totalPrice,
    });
  });
  return summarizeRows(rows);
}
