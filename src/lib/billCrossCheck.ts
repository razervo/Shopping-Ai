// Smart bill-to-trip cross-check engine:
// - Matches scanned bill line items to planned shopping items (fuzzy name + Hindi/English aliases)
// - Converts compatible units (g↔kg, ml↔litre, dozen↔piece) before comparing quantities
// - Tracks cumulative purchases across multiple bills for the same trip
// - Classifies each line as exact_match, qty_less, qty_more, unit_mismatch, or additional
// - Produces actionable defaults so the user can review/rectify before auto-updating Firestore

import type { Bill, BillLineItem, ItemStatus, ShoppingItem } from '../types';
import { guessCategory, normalizeUnitName } from './units';
import { isBillExcluded } from './validation';
import { expandGroceryShorthand } from './groceryShorthand';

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

// Curated Indian household brand → canonical generic product mappings for bill matching.
// Conflicting brands within the same product group are strictly kept separate.
const BRAND_PRODUCT_GROUPS: Record<string, string[]> = {
  toothpaste: ['colgate', 'pepsodent', 'sensodyne', 'closeup', 'close up', 'meswak', 'babool', 'promise', 'dant kanti', 'oral b'],
  noodles: ['maggi', 'yippee', 'top ramen', 'wai wai'],
  detergent: ['surf excel', 'surf', 'ariel', 'tide', 'rin', 'wheel', 'ghadi', 'henko', 'nirma'],
  dishwash: ['vim', 'pril', 'exo'],
  soap: ['lux', 'dove', 'lifebuoy', 'dettol', 'santoor', 'pears', 'cinthol', 'medimix', 'fiama', 'hamam', 'liril', 'godrej no 1'],
  shampoo: ['pantene', 'sunsilk', 'clinic plus', 'tresemme', 'loreal', 'head shoulders', 'meera', 'chik'],
  tea: ['red label', 'taj mahal', 'tata tea', 'wagh bakri', 'brooke bond', 'society tea', 'lipton', 'tetley'],
  coffee: ['nescafe', 'bru', 'continental'],
  biscuit: ['parle', 'parle g', 'britannia', 'good day', 'marie gold', 'oreo', 'bourbon', 'sunfeast', 'dark fantasy', 'krackjack', 'monaco'],
  cleaner: ['harpic', 'lizol', 'colin', 'odonil', 'hit', 'mortien', 'mortein'],
  oats: ['quaker'],
  chips: ['lays', 'kurkure', 'bingo'],
  ketchup: ['kissan', 'heinz'],
  hair_oil: ['parachute', 'bajaj almond', 'navratna', 'indulekha', 'kesh king', 'dabur amla'],
};

function detectBrandGroups(raw: string): Array<{ group: string; brand: string }> {
  const norm = ` ${String(raw || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
  const hits: Array<{ group: string; brand: string }> = [];
  for (const [group, brands] of Object.entries(BRAND_PRODUCT_GROUPS)) {
    for (const brand of brands) {
      if (norm.includes(` ${brand} `)) {
        hits.push({ group, brand });
        break;
      }
    }
  }
  return hits;
}

function getBrandCanonicalScore(lineName: string, itemName: string, itemBrand?: string): {
  score: number;
  kind: 'exact' | 'alias' | 'fuzzy' | 'none';
} | null {
  const lineBrands = detectBrandGroups(lineName);
  const itemCombined = `${itemBrand || ''} ${itemName}`.trim();
  const itemBrands = detectBrandGroups(itemCombined);

  for (const lb of lineBrands) {
    const matchingGroupItemBrand = itemBrands.find((ib) => ib.group === lb.group);
    if (matchingGroupItemBrand) {
      if (matchingGroupItemBrand.brand === lb.brand) {
        return { score: 0.94, kind: 'alias' };
      }
      return { score: 0, kind: 'none' };
    }
    const groupWord = lb.group.replace('_', ' ');
    const itemNorm = ` ${itemName.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
    if (
      itemNorm.includes(` ${groupWord} `) ||
      (lb.group === 'hair_oil' && itemNorm.includes(' hair oil ')) ||
      (lb.group === 'biscuit' && (itemNorm.includes(' biscuit ') || itemNorm.includes(' biscuits '))) ||
      (lb.group === 'detergent' && (itemNorm.includes(' detergent ') || itemNorm.includes(' washing powder '))) ||
      (lb.group === 'ketchup' && (itemNorm.includes(' sauce ') || itemNorm.includes(' ketchup ')))
    ) {
      return { score: 0.9, kind: 'alias' };
    }
  }

  for (const ib of itemBrands) {
    const groupWord = ib.group.replace('_', ' ');
    const lineNorm = ` ${lineName.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
    if (
      lineNorm.includes(` ${groupWord} `) ||
      (ib.group === 'hair_oil' && lineNorm.includes(' hair oil ')) ||
      (ib.group === 'biscuit' && (lineNorm.includes(' biscuit ') || lineNorm.includes(' biscuits '))) ||
      (ib.group === 'detergent' && (lineNorm.includes(' detergent ') || lineNorm.includes(' washing powder '))) ||
      (ib.group === 'ketchup' && (lineNorm.includes(' sauce ') || lineNorm.includes(' ketchup ')))
    ) {
      return { score: 0.88, kind: 'alias' };
    }
  }

  return null;
}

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
  const expanded = expandGroceryShorthand(raw);
  const tokens = normalizeText(expanded)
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

const CATEGORY_HEAD_NOUNS = new Set([
  'oil',
  'dal',
  'rice',
  'chilli',
  'pepper',
  'bread',
  'flour',
  'atta',
  'ghee',
  'sugar',
  'salt',
  'tea',
  'coffee',
  'soap',
  'shampoo',
  'masala',
  'powder',
  'milk',
  'sauce',
  'beans',
  'cream',
  'biscuit',
  'biscuits',
  'noodle',
  'noodles',
  'paste',
  'butter',
  'cheese',
  'paneer',
  'juice',
  'water',
  'vinegar',
  'seed',
  'seeds',
  'pulse',
  'pulses',
  'detergent',
  'cleaner',
  'tissue',
  'brush',
  'bag',
  'bags',
  'nuts',
  'nut',
  'mix',
  'syrup',
]);

// Known subtype families where two distinct tokens represent different products (never duplicates)
const SUBTYPE_FAMILIES: Array<Set<string>> = [
  new Set([
    'mustard',
    'sarso',
    'sarson',
    'kachi',
    'ghani',
    'refined',
    'sunflower',
    'soyabean',
    'soybean',
    'soya',
    'groundnut',
    'peanut',
    'coconut',
    'olive',
    'sesame',
    'til',
    'ricebran',
    'canola',
    'palm',
    'corn',
    'almond',
    'castor',
    'flaxseed',
  ]),
  new Set(['toor', 'moong', 'chana', 'masoor', 'urad', 'rajma', 'lobia', 'kabuli', 'kala', 'moth']),
  new Set(['green', 'red', 'black', 'white', 'yellow', 'brown', 'pink', 'kashmiri', 'purple']),
  new Set(['basmati', 'sona', 'masoori', 'kolam', 'idli', 'parboiled', 'boiled', 'ponni', 'jasmine', 'wild']),
  new Set(['toned', 'skimmed', 'fullcream', 'cow', 'buffalo', 'oat', 'soy', 'condensed', 'evaporated', 'buttermilk']),
  new Set(['rock', 'sendha', 'sea', 'iodised', 'iodized', 'kosher', 'himalayan', 'table']),
  new Set(['bath', 'laundry', 'dish', 'dishwash', 'liquid', 'hand', 'body', 'face', 'bar']),
  new Set(['garam', 'chaat', 'sambhar', 'sambar', 'pav', 'bhaji', 'biryani', 'chicken', 'meat', 'fish', 'kitchen', 'chole', 'rajma', 'curry', 'tandoori', 'maggi']),
];

function normalizeQualifierToken(t: string): string {
  if (t === 'sarso' || t === 'sarson') return 'mustard';
  if (t === 'soyabean' || t === 'soya') return 'soybean';
  if (t === 'peanut') return 'groundnut';
  if (t === 'til') return 'sesame';
  if (t === 'iodized') return 'iodised';
  if (t === 'sambar') return 'sambhar';
  if (t === 'kachi' || t === 'ghani') return 'mustard';
  return t;
}

function hasConflictingSubtype(setA: Set<string>, setB: Set<string>): boolean {
  const onlyA = [...setA].filter((t) => !setB.has(t)).map(normalizeQualifierToken);
  const onlyB = [...setB].filter((t) => !setA.has(t)).map(normalizeQualifierToken);
  if (onlyA.length === 0 || onlyB.length === 0) return false;

  // Check explicit subtype families (e.g., refined vs mustard, toor vs moong, green vs red)
  for (const family of SUBTYPE_FAMILIES) {
    const fA = new Set(onlyA.filter((t) => family.has(t)));
    const fB = new Set(onlyB.filter((t) => family.has(t)));
    if (fA.size > 0 && fB.size > 0) {
      let overlap = false;
      for (const a of fA) {
        if (fB.has(a)) {
          overlap = true;
          break;
        }
      }
      if (!overlap) return true;
    }
  }

  // If the only overlap between two multi-word names is generic category head nouns
  // (e.g., "Refined Oil" vs "Mustard Oil", "Tomato Soup" vs "Sweet Corn Soup"), treat as distinct
  const shared = [...setA].filter((t) => setB.has(t));
  if (shared.length > 0 && shared.every((t) => CATEGORY_HEAD_NOUNS.has(t))) {
    return true;
  }

  return false;
}

/**
 * Scores similarity between two grocery item names.
 * Guards against subtype collisions (e.g., Refined Oil vs Mustard Oil, Toor Dal vs Moong Dal).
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

  // Hard guard: never match or flag duplicates for distinct product subtypes
  if (hasConflictingSubtype(setA, setB)) {
    return { score: 0, kind: 'none' };
  }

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
  // UNLESS the extra words in the bill line specify a distinct subtype of a generic head noun
  // (e.g., bill "Mustard Oil" vs plan "Oil" still matches if user wrote plain "Oil",
  //  but "Mustard Oil" vs "Refined Oil" was already blocked above).
  if (recall >= 0.99) {
    return { score: Math.max(0.82, f1), kind: 'fuzzy' };
  }
  if (f1 >= 0.72) {
    return { score: f1 * 0.95, kind: 'fuzzy' };
  }
  return { score: 0, kind: 'none' };
}

/**
 * Matches a single bill line to the best planned ShoppingItem.
 * Respects an explicit `matchedItemId` first; falls back to subtype-safe alias/fuzzy scoring.
 */
export function matchBillLineToItem(
  line: Pick<BillLineItem, 'name' | 'matchedItemId'>,
  shoppingItems: ShoppingItem[],
  preferredPendingIds?: Set<string>,
  options?: { brandAwareMatching?: boolean },
): { item: ShoppingItem | null; confidence: 'explicit' | 'exact' | 'alias' | 'fuzzy' | 'none' } {
  if (line.matchedItemId) {
    const explicit = shoppingItems.find((si) => si.id === line.matchedItemId);
    if (explicit) return { item: explicit, confidence: 'explicit' };
  }

  const brandAware = options?.brandAwareMatching !== false;
  let best: { item: ShoppingItem; score: number; kind: 'exact' | 'alias' | 'fuzzy' } | null = null;
  for (const si of shoppingItems) {
    let res = scoreItemMatch(line.name, si.name);

    // Try combining item brand + name (e.g. brand "Colgate" + name "Toothpaste")
    if (brandAware && si.brand && res.score < 0.9) {
      const brandRes = scoreItemMatch(line.name, si.brand);
      const combinedRes = scoreItemMatch(line.name, `${si.brand} ${si.name}`);
      if (brandRes.score > res.score) res = brandRes;
      if (combinedRes.score > res.score) res = combinedRes;
    }

    // Apply Indian household brand ↔ generic matching (e.g. "Colgate" ↔ "Toothpaste")
    if (brandAware) {
      const bg = getBrandCanonicalScore(line.name, si.name, si.brand);
      if (bg) {
        if (bg.kind === 'none') {
          res = bg; // Conflicting brands (e.g., Colgate vs Pepsodent)
        } else if (bg.score > res.score) {
          res = bg;
        }
      }
    }

    if (res.kind === 'none' || res.score < 0.72) continue;
    const pendingBonus = preferredPendingIds?.has(si.id) ? 0.04 : 0;
    const totalScore = res.score + pendingBonus;
    if (!best || totalScore > best.score) {
      best = { item: si, score: totalScore, kind: res.kind };
    }
  }

  if (!best) return { item: null, confidence: 'none' };
  return { item: best.item, confidence: best.kind };
}

/**
 * Finds an existing trip item that genuinely matches a newly added item name
 * (e.g., "Sugar" matches "Sugar", "Toor Dal" matches "Tur Dal",
 *  but "Refined Oil" NEVER matches "Mustard Oil").
 */
export function findRepeatedTripItem(
  candidateName: string,
  tripItems: ShoppingItem[],
): ShoppingItem | null {
  const clean = candidateName.trim();
  if (!clean) return null;
  let best: { item: ShoppingItem; score: number } | null = null;
  for (const item of tripItems) {
    if (item.excludedFromEstimate) continue;
    const res = scoreItemMatch(clean, item.name);
    if (res.kind === 'none' || res.score < 0.85) continue;
    if (!best || res.score > best.score) {
      best = { item, score: res.score };
    }
  }
  return best?.item || null;
}

/**
 * Computes combined quantity in the preferred unit when units are compatible.
 * Returns null when units cannot be combined (e.g. packet + kg).
 */
export function previewCombinedQuantity(
  existingQty: number,
  existingUnit: string,
  addedQty: number,
  addedUnit: string,
): { quantity: number; unit: string } | null {
  const uExisting = normalizeUnitName(existingUnit || 'piece');
  const uAdded = normalizeUnitName(addedUnit || 'piece');
  const converted = convertQuantityBetweenUnits(addedQty, uAdded, uExisting);
  if (converted !== null) {
    // Keep the larger base unit if converting g + kg -> kg or ml + litre -> litre
    if (uExisting === 'g' && uAdded === 'kg') {
      const existingInKg = convertQuantityBetweenUnits(existingQty, 'g', 'kg');
      if (existingInKg !== null) {
        return { quantity: Number((existingInKg + addedQty).toFixed(3)), unit: 'kg' };
      }
    }
    if (uExisting === 'ml' && uAdded === 'litre') {
      const existingInL = convertQuantityBetweenUnits(existingQty, 'ml', 'litre');
      if (existingInL !== null) {
        return { quantity: Number((existingInL + addedQty).toFixed(3)), unit: 'litre' };
      }
    }
    return { quantity: Number((existingQty + converted).toFixed(3)), unit: uExisting };
  }
  return null;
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
