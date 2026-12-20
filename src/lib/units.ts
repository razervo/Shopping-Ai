import type { ParsedDraftItem } from '../types';

export function formatINR(amount: number, showDecimals = false): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 2,
  }).format(safe);
}

export function formatDateShort(dateStr: string): string {
  if (!dateStr) return '—';
  const parsed = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function makeItemKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 80) || 'item';
}

export function makeSafeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export interface NormalizedPrice {
  baseUnit: string;
  pricePerBaseUnit: number;
  factorToBase: number;
  compatibleGroup: 'weight' | 'volume' | 'count' | 'other';
}

export function normalizeUnitName(rawUnit: string): string {
  const u = rawUnit.trim().toLowerCase().replace(/\.$/, '');
  if (['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'].includes(u)) return 'kg';
  if (['g', 'gm', 'gms', 'gram', 'grams'].includes(u)) return 'g';
  if (['l', 'lt', 'ltr', 'litre', 'litres', 'liter', 'liters'].includes(u)) return 'litre';
  if (['ml', 'millilitre', 'milliliter'].includes(u)) return 'ml';
  if (['pkt', 'pkts', 'pack', 'packs', 'packet', 'packets'].includes(u)) return 'packet';
  if (['pc', 'pcs', 'piece', 'pieces', 'nos', 'no', 'unit'].includes(u)) return 'piece';
  if (['doz', 'dz', 'dozen', 'dozens'].includes(u)) return 'dozen';
  if (['box', 'boxes'].includes(u)) return 'box';
  if (['btl', 'bottle', 'bottles'].includes(u)) return 'bottle';
  if (['bndl', 'bundle', 'bundles', 'bunch', 'bunches'].includes(u)) return 'bundle';
  return u || 'piece';
}

/**
 * Converts a purchase total/qty/unit into a canonical base unit so prices like
 * "₹50 for 500 g" normalize accurately to "₹100 per kg".
 */
export function normalizePrice(
  totalPrice: number,
  quantity: number,
  unit: string,
): NormalizedPrice {
  const safeQty = quantity > 0 ? quantity : 1;
  const safeTotal = Math.max(0, totalPrice);
  const u = normalizeUnitName(unit);

  if (u === 'g') {
    const qtyInKg = safeQty / 1000;
    return {
      baseUnit: 'kg',
      pricePerBaseUnit: qtyInKg > 0 ? Number((safeTotal / qtyInKg).toFixed(2)) : 0,
      factorToBase: 0.001,
      compatibleGroup: 'weight',
    };
  }
  if (u === 'kg') {
    return {
      baseUnit: 'kg',
      pricePerBaseUnit: Number((safeTotal / safeQty).toFixed(2)),
      factorToBase: 1,
      compatibleGroup: 'weight',
    };
  }
  if (u === 'ml') {
    const qtyInLitre = safeQty / 1000;
    return {
      baseUnit: 'litre',
      pricePerBaseUnit: qtyInLitre > 0 ? Number((safeTotal / qtyInLitre).toFixed(2)) : 0,
      factorToBase: 0.001,
      compatibleGroup: 'volume',
    };
  }
  if (u === 'litre') {
    return {
      baseUnit: 'litre',
      pricePerBaseUnit: Number((safeTotal / safeQty).toFixed(2)),
      factorToBase: 1,
      compatibleGroup: 'volume',
    };
  }
  if (u === 'dozen') {
    const qtyInPieces = safeQty * 12;
    return {
      baseUnit: 'piece',
      pricePerBaseUnit: qtyInPieces > 0 ? Number((safeTotal / qtyInPieces).toFixed(2)) : 0,
      factorToBase: 12,
      compatibleGroup: 'count',
    };
  }
  if (u === 'piece') {
    return {
      baseUnit: 'piece',
      pricePerBaseUnit: Number((safeTotal / safeQty).toFixed(2)),
      factorToBase: 1,
      compatibleGroup: 'count',
    };
  }
  return {
    baseUnit: u,
    pricePerBaseUnit: Number((safeTotal / safeQty).toFixed(2)),
    factorToBase: 1,
    compatibleGroup: 'other',
  };
}

export function convertUnitPrice(
  pricePerBaseUnit: number,
  baseUnit: string,
  targetUnit: string,
): number | null {
  const b = normalizeUnitName(baseUnit);
  const t = normalizeUnitName(targetUnit);
  if (b === t) return pricePerBaseUnit;
  if (b === 'kg' && t === 'g') return pricePerBaseUnit / 1000;
  if (b === 'g' && t === 'kg') return pricePerBaseUnit * 1000;
  if (b === 'litre' && t === 'ml') return pricePerBaseUnit / 1000;
  if (b === 'ml' && t === 'litre') return pricePerBaseUnit * 1000;
  if (b === 'piece' && t === 'dozen') return pricePerBaseUnit * 12;
  if (b === 'dozen' && t === 'piece') return pricePerBaseUnit / 12;
  return null;
}

const KEYWORD_CATEGORIES: Array<{ keywords: string[]; category: string }> = [
  { keywords: ['rice', 'chawal', 'atta', 'wheat', 'flour', 'maida', 'sooji', 'rava', 'poha', 'oats', 'bread', 'roti'], category: 'Grains & Atta' },
  { keywords: ['dal', 'lentil', 'toor', 'moong', 'chana', 'masoor', 'urad', 'rajma', 'chole', 'besan'], category: 'Dal & Pulses' },
  { keywords: ['onion', 'pyaz', 'kanda', 'potato', 'aloo', 'tomato', 'tamatar', 'palak', 'spinach', 'coriander', 'dhania', 'ginger', 'adrak', 'garlic', 'lehsun', 'chilli', 'mirchi', 'carrot', 'gajar', 'beans', 'peas', 'matar', 'bhindi', 'gobhi', 'cabbage', 'cucumber', 'lemon', 'nimbu', 'sabzi'], category: 'Vegetables' },
  { keywords: ['apple', 'banana', 'kela', 'mango', 'aam', 'orange', 'grapes', 'papaya', 'pomegranate', 'anar', 'fruit'], category: 'Fruits' },
  { keywords: ['milk', 'doodh', 'curd', 'dahi', 'paneer', 'butter', 'cheese', 'egg', 'eggs', 'anda', 'cream', 'buttermilk'], category: 'Dairy & Eggs' },
  { keywords: ['oil', 'tel', 'ghee', 'mustard oil', 'sunflower', 'groundnut'], category: 'Oil & Ghee' },
  { keywords: ['turmeric', 'haldi', 'masala', 'cumin', 'jeera', 'coriander powder', 'garam masala', 'pepper', 'cardamom', 'elaichi', 'clove'], category: 'Spices & Masala' },
  { keywords: ['soap', 'detergent', 'surf', 'vim', 'phenyl', 'tissue', 'garbage bag', 'brush', 'sponge', 'harpic', 'cleaner'], category: 'Household' },
  { keywords: ['shampoo', 'toothpaste', 'colgate', 'face wash', 'lotion', 'deodorant', 'razor', 'sanitary', 'hair oil'], category: 'Personal Care' },
  { keywords: ['tea', 'chai', 'coffee', 'biscuit', 'chips', 'maggi', 'noodle', 'juice', 'snack', 'namkeen', 'chocolate'], category: 'Snacks & Beverages' },
  { keywords: ['sugar', 'chini', 'cheeni', 'salt', 'namak', 'jaggery', 'gur', 'honey', 'dry fruit', 'almond', 'cashew', 'raisin', 'pasta', 'sauce', 'jam', 'pickle'], category: 'Grocery & Staples' },
];

export function guessCategory(name: string): string {
  const lower = name.toLowerCase();
  for (const entry of KEYWORD_CATEGORIES) {
    if (entry.keywords.some((k) => lower.includes(k))) {
      return entry.category;
    }
  }
  return 'Grocery & Staples';
}

const HINDI_ALIAS: Record<string, string> = {
  atta: 'Atta',
  chawal: 'Rice',
  chini: 'Sugar',
  cheeni: 'Sugar',
  aloo: 'Potato',
  pyaz: 'Onion',
  kanda: 'Onion',
  tamatar: 'Tomato',
  doodh: 'Milk',
  dahi: 'Curd',
  namak: 'Salt',
  haldi: 'Turmeric Powder',
  dhania: 'Coriander',
  adrak: 'Ginger',
  lehsun: 'Garlic',
  tel: 'Cooking Oil',
  nimbu: 'Lemon',
  anda: 'Eggs',
  kela: 'Banana',
  gajar: 'Carrot',
  matar: 'Green Peas',
  palak: 'Spinach',
  gur: 'Jaggery',
};

/**
 * Deterministic local bulk parser for instant offline feedback.
 * Never guesses missing quantities or units.
 */
export function parseBulkItemsLocally(rawInput: string): ParsedDraftItem[] {
  const chunks = rawInput
    .split(/[\n,;]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  return chunks.map((raw, idx) => {
    const match = raw.match(
      /^(.+?)\s+(\d+(?:\.\d+)?)\s*(kgs?|kilos?|kilograms?|gms?|grams?|g|litres?|liters?|ltr|lt|l|ml|packets?|pkts?|packs?|pieces?|pcs?|nos?|dozens?|doz|dz|boxes?|box|bottles?|btl|bundles?|bunches?|bunch)?$/i,
    );

    if (match) {
      const baseNameRaw = match[1].trim();
      const alias = HINDI_ALIAS[baseNameRaw.toLowerCase()];
      const cleanName = alias || baseNameRaw.charAt(0).toUpperCase() + baseNameRaw.slice(1);
      const quantity = Number(match[2]);
      const unitRaw = match[3] ? normalizeUnitName(match[3]) : null;
      const missingFields: string[] = [];
      if (!Number.isFinite(quantity) || quantity <= 0) missingFields.push('quantity');
      if (!unitRaw) missingFields.push('unit');
      return {
        tempId: makeSafeId(`draft_${idx}`),
        rawText: raw,
        name: cleanName,
        quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : null,
        unit: unitRaw,
        category: guessCategory(cleanName),
        needsReview: missingFields.length > 0,
        missingFields,
        note: missingFields.length > 0 ? `Add missing ${missingFields.join(' & ')}` : '',
        include: true,
      };
    }

    const alias = HINDI_ALIAS[raw.toLowerCase()];
    const cleanName = alias || raw.charAt(0).toUpperCase() + raw.slice(1);
    return {
      tempId: makeSafeId(`draft_${idx}`),
      rawText: raw,
      name: cleanName,
      quantity: null,
      unit: null,
      category: guessCategory(cleanName),
      needsReview: true,
      missingFields: ['quantity', 'unit'],
      note: 'Quantity and unit needed before saving',
      include: true,
    };
  });
}
