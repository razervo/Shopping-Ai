// Smart bill-to-trip cross-check engine:
// - Matches scanned bill line items to planned shopping items (fuzzy name + Hindi/English aliases)
// - Converts compatible units (g↔kg, ml↔litre, dozen↔piece) before comparing quantities
// - Tracks cumulative purchases across multiple bills for the same trip
// - Classifies each line as exact_match, qty_less, qty_more, unit_mismatch, or additional
// - Produces actionable defaults so the user can review/rectify before auto-updating Firestore

import type { Bill, BillLineItem, ItemStatus, ShoppingItem } from '../types';
import { guessCategory, normalizeUnitName } from './units';
import { isBillExcluded } from './validation';

export type CrossCheckCategory =
  | 'exact_match'
  | 'qty_less'
  | 'qty_more'
  | 'unit_mismatch'
  | 'additional';

export type CrossCheckAction =
  | 'update_purchased'
  | 'update_partial'
  | 'add_extra'
  | 'link_existing'
  | 'skip';

export interface CrossCheckLineResult {
  lineIndex: number;
  line: BillLineItem;
  category: CrossCheckCategory;
  matchedItem: ShoppingItem | null;
  matchConfidence: 'explicit' | 'exact' | 'alias' | 'fuzzy' | 'none';
  // Quantities converted into matchedItem's unit when convertible
  plannedQty: number;
  plannedUnit: string;
  billedQty: number;
  billedUnit: string;
  convertedBilledQty: number | null;
  priorBillsQty: number; // In matchedItem's unit (from other included bills on this trip)
  priorBillsTotal: number;
  priorBillShops: string[];
  projectedTotalQty: number | null; // priorBillsQty + convertedBilledQty
  qtyDifference: number | null; // projectedTotalQty - plannedQty (positive = extra, negative = short)
  duplicateRisk: boolean; // True if another bill on this trip already matched the exact same qty/item
  defaultAction: CrossCheckAction;
  message: string;
}

export interface CrossCheckSummary {
  rows: CrossCheckLineResult[];
  exactCount: number;
  qtyLessCount: number;
  qtyMoreCount: number;
  unitMismatchCount: number;
  additionalCount: number;
  duplicateRiskCount: number;
  stillPendingItems: ShoppingItem[];
  alreadyCoveredItems: ShoppingItem[];
  needsAttentionCount: number;
}

const TOKEN_ALIASES: Record<string, string> = {
  chawal: 'rice',
  chaval: 'rice',
  atta: 'atta',
  aata: 'atta',
  wheat: 'atta',
  gehu: 'atta',
  chini: 'sugar',
  cheeni: 'sugar',
  sakkar: 'sugar',
  aloo: 'potato',
  alu: 'potato',
  pyaz: 'onion',
  pyaaz: 'onion',
  kanda: 'onion',
  tamatar: 'tomato',
  doodh: 'milk',
  dudh: 'milk',
  dahi: 'curd',
  namak: 'salt',
  haldi: 'turmeric',
  dhania: 'coriander',
  dhaniya: 'coriander',
  adrak: 'ginger',
  lehsun: 'garlic',
  lahsun: 'garlic',
  tel: 'oil',
  nimbu: 'lemon',
  anda: 'eggs',
  ande: 'eggs',
  kela: 'banana',
  gajar: 'carrot',
  matar: 'peas',
  palak: 'spinach',
  gur: 'jaggery',
  gud: 'jaggery',
  chai: 'tea',
  dal: 'dal',
  daal: 'dal',
  toor: 'toor',
  arhar: 'toor',
  tur: 'toor',
  moong: 'moong',
  mung: 'moong',
  chana: 'chana',
  masoor: 'masoor',
  urad: 'urad',
  mirchi: 'chilli',
  mirch: 'chilli',
  bhindi: 'bhindi',
  gobhi: 'cauliflower',
  gobi: 'cauliflower',
  sabun: 'soap',
  maida: 'maida',
  sooji: 'rava',
  suji: 'rava',
  rava: 'rava',
  besan: 'besan',
  poha: 'poha',
  ltr: 'litre',
  liter: 'litre',
  kg: 'kg',
  gm: 'g',
  grm: 'g',
  pkt: 'packet',
  pcs: 'piece',
};

const STOP_WORDS = new Set([
  'the',
  'and',
  'of',
  'for',
  'with',
  'pack',
  'packet',
  'pouch',
  'bag',
  'bottle',
  'fresh',
  'best',
  'super',
  'gold',
  'premium',
  'regular',
  'loose',
  'branded',
  'rs',
  'mrp',
]);

function normalizeText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeName(raw: string): string[] {
  const tokens = normalizeText(raw)
    .split(' ')
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t) && !/^\d+$/.test(t));
  return tokens.map((t) => TOKEN_ALIASES[t] || t);
}

/**
 * Converts a quantity from `fromUnit` into `toUnit` if they belong to the same measurement family.
 * Returns null when units are incompatible (e.g. `kg` vs `packet`).
 */
export function convertQuantityBetweenUnits(
  qty: number,
  fromUnit: string,
  toUnit: string,
): number | null {
  if (!Number.isFinite(qty) || qty < 0) return null;
  const f = normalizeUnitName(fromUnit || 'piece');
  const t = normalizeUnitName(toUnit || 'piece');
  if (f === t) return Number(qty.toFixed(3));
  if (f === 'g' && t === 'kg') return Number((qty / 1000).toFixed(4));
  if (f === 'kg' && t === 'g') return Number((qty * 1000).toFixed(2));
  if (f === 'ml' && t === 'litre') return Number((qty / 1000).toFixed(4));
  if (f === 'litre' && t === 'ml') return Number((qty * 1000).toFixed(2));
  if (f === 'dozen' && t === 'piece') return Number((qty * 12).toFixed(2));
  if (f === 'piece' && t === 'dozen') return Number((qty / 12).toFixed(3));
  return null;
}

/**
 * Scores similarity between a scanned bill line item name and a planned shopping item name.
 */
export function scoreItemMatch(lineName: string, itemName: string): {
  score: number;
  kind: 'exact' | 'alias' | 'fuzzy' | 'none';
} {
  const normA = normalizeText(lineName);
  const normB = normalizeText(itemName);
  if (!normA || !normB) return { score: 0, kind: 'none' };
  if (normA === normB) return { score: 1, kind: 'exact' };

  const tokA = tokenizeName(lineName);
  const tokB = tokenizeName(itemName);
  if (tokA.length === 0 || tokB.length === 0) return { score: 0, kind: 'none' };

  const setA = new Set(tokA);
  const setB = new Set(tokB);

  const sortedA = [...setA].sort().join(' ');
  const sortedB = [...setB].sort().join(' ');
  if (sortedA === sortedB) return { score: 0.96, kind: 'alias' };

  let overlap = 0;
  for (const t of setB) {
    if (setA.has(t)) {
      overlap += 1;
      continue;
    }
    // Mild singular/plural or prefix match (e.g. "onion" vs "onions")
    if (t.length >= 4 && [...setA].some((a) => a.startsWith(t) || t.startsWith(a))) {
      overlap += 0.85;
    }
  }
  if (overlap === 0) return { score: 0, kind: 'none' };

  const recall = overlap / setB.size; // how much of the planned item name appears in the bill line
  const precision = overlap / setA.size;
  const f1 = (2 * recall * precision) / (recall + precision);

  // If the full planned name is present (e.g. bill "Tata Salt 1kg" vs plan "Salt"), high confidence
  if (recall >= 0.99) {
    return { score: Math.max(0.82, f1), kind: 'fuzzy' };
  }
  // If bill line is contained inside planned name (e.g. bill "Rice" vs plan "Basmati Rice"), moderate
  // Require strict overlap so "Rice" doesn't blindly hijack "Basmati Rice" over plain "Rice"
  if (f1 >= 0.6) {
    return { score: f1 * 0.92, kind: 'fuzzy' };
  }
  if (recall >= 0.5 && precision >= 0.5) {
    return { score: Math.max(0.55, f1), kind: 'fuzzy' };
  }
  return { score: 0, kind: 'none' };
}

/**
 * Matches a single bill line to the best planned ShoppingItem.
 * Respects an explicit `matchedItemId` first; falls back to alias/fuzzy scoring.
 */
export function matchBillLineToItem(
  line: Pick<BillLineItem, 'name' | 'matchedItemId'>,
  shoppingItems: ShoppingItem[],
  preferredPendingIds?: Set<string>,
): { item: ShoppingItem | null; confidence: 'explicit' | 'exact' | 'alias' | 'fuzzy' | 'none' } {
  if (line.matchedItemId) {
    const explicit = shoppingItems.find((si) => si.id === line.matchedItemId);
    if (explicit) return { item: explicit, confidence: 'explicit' };
  }

  let best: { item: ShoppingItem; score: number; kind: 'exact' | 'alias' | 'fuzzy' } | null = null;
  for (const si of shoppingItems) {
    const res = scoreItemMatch(line.name, si.name);
    if (res.kind === 'none' || res.score < 0.6) continue;
    // Slightly prefer still-pending items when two items share identical score (e.g. two Rice entries)
    const pendingBonus = preferredPendingIds?.has(si.id) ? 0.04 : 0;
    const totalScore = res.score + pendingBonus;
    if (!best || totalScore > best.score) {
      best = { item: si, score: totalScore, kind: res.kind };
    }
  }

  if (!best) return { item: null, confidence: 'none' };
  return { item: best.item, confidence: best.kind };
}

const QTY_TOLERANCE = 0.01;

function formatQty(val: number): string {
  const rounded = Math.round(val * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * Builds a complete cross-check summary for a scanned/saved bill against trip items
 * and all OTHER included bills already attached to the same trip.
 */
export function buildBillCrossCheck(params: {
  bill: Pick<Bill, 'id' | 'shopName' | 'lineItems'>;
  tripItems: ShoppingItem[];
  otherSessionBills: Bill[];
}): CrossCheckSummary {
  const { bill, tripItems, otherSessionBills } = params;
  const activeLines = (bill.lineItems || []).filter(
    (li) => (li.name || '').trim().length > 0 || (Number(li.totalPrice) || 0) > 0,
  );

  // Aggregate prior quantities/totals per matched item ID from OTHER included bills on this trip
  const priorByItemId = new Map<
    string,
    { qtyByUnit: Array<{ qty: number; unit: string }>; total: number; shops: Set<string> }
  >();
  for (const ob of otherSessionBills) {
    if (ob.id && bill.id && ob.id === bill.id) continue;
    if (isBillExcluded(ob)) continue;
    for (const li of ob.lineItems || []) {
      if (!li.matchedItemId) continue;
      const entry = priorByItemId.get(li.matchedItemId) || {
        qtyByUnit: [],
        total: 0,
        shops: new Set<string>(),
      };
      entry.qtyByUnit.push({ qty: Number(li.quantity) || 0, unit: li.unit || 'piece' });
      entry.total += Number(li.totalPrice) || 0;
      if (ob.shopName) entry.shops.add(ob.shopName);
      priorByItemId.set(li.matchedItemId, entry);
    }
  }

  const pendingIds = new Set(tripItems.filter((i) => i.status === 'pending').map((i) => i.id));
  // Track how much quantity THIS bill has already allocated to an item (handles duplicate lines on same bill)
  const inBillQtyByItemId = new Map<string, number>();
  const matchedItemIdsThisBill = new Set<string>();

  const rows: CrossCheckLineResult[] = activeLines.map((line, idx) => {
    const { item, confidence } = matchBillLineToItem(line, tripItems, pendingIds);
    const billedQty = Number(line.quantity) || 0;
    const billedUnit = normalizeUnitName(line.unit || 'piece');

    if (!item) {
      return {
        lineIndex: idx,
        line,
        category: 'additional',
        matchedItem: null,
        matchConfidence: 'none',
        plannedQty: 0,
        plannedUnit: billedUnit,
        billedQty,
        billedUnit,
        convertedBilledQty: billedQty,
        priorBillsQty: 0,
        priorBillsTotal: 0,
        priorBillShops: [],
        projectedTotalQty: billedQty,
        qtyDifference: null,
        duplicateRisk: false,
        defaultAction: 'add_extra',
        message: 'Not on your planned list. Add as an extra purchase, link to a list item, or skip.',
      };
    }

    matchedItemIdsThisBill.add(item.id);
    const plannedQty = Number(item.quantity) || 0;
    const plannedUnit = normalizeUnitName(item.unit || 'piece');
    const convertedThisLine = convertQuantityBetweenUnits(billedQty, billedUnit, plannedUnit);

    const priorEntry = priorByItemId.get(item.id);
    let priorQty = 0;
    let priorCompatible = true;
    if (priorEntry) {
      for (const pq of priorEntry.qtyByUnit) {
        const c = convertQuantityBetweenUnits(pq.qty, pq.unit, plannedUnit);
        if (c === null) {
          priorCompatible = false;
        } else {
          priorQty += c;
        }
      }
    }
    const priorTotal = priorEntry ? Number(priorEntry.total.toFixed(2)) : 0;
    const priorShops = priorEntry ? Array.from(priorEntry.shops) : [];

    if (convertedThisLine === null || !priorCompatible) {
      return {
        lineIndex: idx,
        line,
        category: 'unit_mismatch',
        matchedItem: item,
        matchConfidence: confidence,
        plannedQty,
        plannedUnit,
        billedQty,
        billedUnit,
        convertedBilledQty: null,
        priorBillsQty: Number(priorQty.toFixed(3)),
        priorBillsTotal: priorTotal,
        priorBillShops: priorShops,
        projectedTotalQty: null,
        qtyDifference: null,
        duplicateRisk: false,
        defaultAction: 'update_purchased',
        message: `Unit mismatch: planned ${formatQty(plannedQty)} ${plannedUnit}, bill shows ${formatQty(billedQty)} ${billedUnit}. Confirm the actual quantity in ${plannedUnit} before applying.`,
      };
    }

    const alreadyInThisBill = inBillQtyByItemId.get(item.id) || 0;
    const cumulativeInThisBill = Number((alreadyInThisBill + convertedThisLine).toFixed(3));
    inBillQtyByItemId.set(item.id, cumulativeInThisBill);

    const projectedTotalQty = Number((priorQty + cumulativeInThisBill).toFixed(3));
    const qtyDifference = Number((projectedTotalQty - plannedQty).toFixed(3));
    const duplicateRisk =
      priorQty > 0 &&
      plannedQty > 0 &&
      priorQty >= plannedQty - QTY_TOLERANCE &&
      Math.abs(qtyDifference) > QTY_TOLERANCE;

    const unitNote =
      billedUnit !== plannedUnit
        ? ` (bill: ${formatQty(billedQty)} ${billedUnit} = ${formatQty(convertedThisLine)} ${plannedUnit})`
        : '';
    const priorNote =
      priorQty > 0
        ? ` + ${formatQty(priorQty)} ${plannedUnit} from earlier bill${priorShops.length ? ` (${priorShops.join(', ')})` : ''}`
        : '';

    if (Math.abs(qtyDifference) <= QTY_TOLERANCE) {
      return {
        lineIndex: idx,
        line,
        category: 'exact_match',
        matchedItem: item,
        matchConfidence: confidence,
        plannedQty,
        plannedUnit,
        billedQty,
        billedUnit,
        convertedBilledQty: convertedThisLine,
        priorBillsQty: Number(priorQty.toFixed(3)),
        priorBillsTotal: priorTotal,
        priorBillShops: priorShops,
        projectedTotalQty,
        qtyDifference: 0,
        duplicateRisk: false,
        defaultAction: 'update_purchased',
        message: `Matches planned ${formatQty(plannedQty)} ${plannedUnit}${unitNote}${priorNote}.`,
      };
    }

    if (qtyDifference < 0) {
      const shortBy = Math.abs(qtyDifference);
      return {
        lineIndex: idx,
        line,
        category: 'qty_less',
        matchedItem: item,
        matchConfidence: confidence,
        plannedQty,
        plannedUnit,
        billedQty,
        billedUnit,
        convertedBilledQty: convertedThisLine,
        priorBillsQty: Number(priorQty.toFixed(3)),
        priorBillsTotal: priorTotal,
        priorBillShops: priorShops,
        projectedTotalQty,
        qtyDifference,
        duplicateRisk: false,
        defaultAction: 'update_partial',
        message: `Short by ${formatQty(shortBy)} ${plannedUnit}: planned ${formatQty(plannedQty)} ${plannedUnit}, total billed ${formatQty(projectedTotalQty)} ${plannedUnit}${unitNote}${priorNote}. Mark Partial if buying remaining later.`,
      };
    }

    return {
      lineIndex: idx,
      line,
      category: 'qty_more',
      matchedItem: item,
      matchConfidence: confidence,
      plannedQty,
      plannedUnit,
      billedQty,
      billedUnit,
      convertedBilledQty: convertedThisLine,
      priorBillsQty: Number(priorQty.toFixed(3)),
      priorBillsTotal: priorTotal,
      priorBillShops: priorShops,
      projectedTotalQty,
      qtyDifference,
      duplicateRisk,
      defaultAction: duplicateRisk ? 'skip' : 'update_purchased',
      message: duplicateRisk
        ? `Possible duplicate! Already billed ${formatQty(priorQty)} ${plannedUnit}${priorShops.length ? ` at ${priorShops.join(', ')}` : ''} — adding this makes ${formatQty(projectedTotalQty)} ${plannedUnit} (+${formatQty(qtyDifference)} extra).`
        : `Extra ${formatQty(qtyDifference)} ${plannedUnit}: planned ${formatQty(plannedQty)} ${plannedUnit}, total billed ${formatQty(projectedTotalQty)} ${plannedUnit}${unitNote}${priorNote}.`,
    };
  });

  // Also check if multiple lines in this bill mapped to the SAME item, so totals on each row stay accurate
  const exactCount = rows.filter((r) => r.category === 'exact_match').length;
  const qtyLessCount = rows.filter((r) => r.category === 'qty_less').length;
  const qtyMoreCount = rows.filter((r) => r.category === 'qty_more').length;
  const unitMismatchCount = rows.filter((r) => r.category === 'unit_mismatch').length;
  const additionalCount = rows.filter((r) => r.category === 'additional').length;
  const duplicateRiskCount = rows.filter((r) => r.duplicateRisk).length;

  const stillPendingItems = tripItems.filter(
    (i) => i.status === 'pending' && !matchedItemIdsThisBill.has(i.id),
  );
  const alreadyCoveredItems = tripItems.filter(
    (i) => i.status !== 'pending' && !matchedItemIdsThisBill.has(i.id),
  );

  return {
    rows,
    exactCount,
    qtyLessCount,
    qtyMoreCount,
    unitMismatchCount,
    additionalCount,
    duplicateRiskCount,
    stillPendingItems,
    alreadyCoveredItems,
    needsAttentionCount: qtyLessCount + qtyMoreCount + unitMismatchCount + additionalCount,
  };
}

export interface CrossCheckDecision {
  lineIndex: number;
  action: CrossCheckAction;
  resolved: boolean;
  choiceMode?: 'add' | 'less' | 'link' | 'ignore';
  overrideTotalQty?: number;
  overrideTotalAmount?: number;
  targetItemId?: string; // for update_purchased / update_partial / link_existing
  targetStatus?: ItemStatus;
  name?: string; // editable for add_extra
  category?: string;
  quantity: number; // in target item unit (for existing) or line unit (for add_extra)
  unit: string;
  totalPrice: number; // total ₹ for this line (or combined if desired)
}

export function buildDefaultDecisions(summary: CrossCheckSummary): CrossCheckDecision[] {
  return summary.rows.map((r) => {
    const qtyForExisting =
      r.convertedBilledQty !== null && r.convertedBilledQty > 0
        ? r.convertedBilledQty
        : r.billedQty > 0
        ? r.billedQty
        : r.plannedQty;
    const total = Number((Number(r.line.totalPrice) || (Number(r.line.unitPrice) || 0) * r.billedQty).toFixed(2));
    const isExactMatch = r.category === 'exact_match' && !r.duplicateRisk;
    return {
      lineIndex: r.lineIndex,
      action: r.defaultAction,
      resolved: isExactMatch,
      choiceMode: isExactMatch ? 'add' : undefined,
      targetItemId: r.matchedItem?.id,
      targetStatus: r.defaultAction === 'update_partial' ? 'partial' : 'purchased',
      name: r.line.name.trim(),
      category: r.line.category || guessCategory(r.line.name),
      quantity: r.matchedItem ? Number(qtyForExisting.toFixed(3)) : Math.max(0.001, r.billedQty || 1),
      unit: r.matchedItem ? r.plannedUnit : r.billedUnit,
      totalPrice: total,
    };
  });
}

/**
 * Counts unmatched line items across all active (non-excluded) bills on a trip.
 */
export function countUnlinkedBillLines(sessionBills: Bill[]): {
  billCount: number;
  unlinkedCount: number;
  billsWithUnlinked: Bill[];
} {
  const billsWithUnlinked: Bill[] = [];
  let unlinkedCount = 0;
  for (const b of sessionBills) {
    if (isBillExcluded(b)) continue;
    const missing = (b.lineItems || []).filter((li) => (li.name || '').trim() && !li.matchedItemId).length;
    if (missing > 0) {
      unlinkedCount += missing;
      billsWithUnlinked.push(b);
    }
  }
  return {
    billCount: sessionBills.filter((b) => !isBillExcluded(b)).length,
    unlinkedCount,
    billsWithUnlinked,
  };
}
