import type { ParsedDraftItem } from '../types';
import { guessCategory, makeSafeId, normalizeUnitName } from './units';
import { expandGroceryShorthand } from './groceryShorthand';

export interface SmartLocalParseResult {
  items: ParsedDraftItem[];
  resolvedCount: number;
  needsAiFallback: boolean;
}

const HINDI_ALIAS: Record<string, string> = {
  atta: 'Atta',
  aata: 'Atta',
  gehu: 'Wheat (Atta)',
  chawal: 'Rice',
  bhat: 'Rice',
  chini: 'Sugar',
  cheeni: 'Sugar',
  shakkar: 'Sugar',
  aloo: 'Potato',
  alu: 'Potato',
  pyaz: 'Onion',
  pyaaz: 'Onion',
  kanda: 'Onion',
  tamatar: 'Tomato',
  doodh: 'Milk',
  dudh: 'Milk',
  dahi: 'Curd',
  namak: 'Salt',
  haldi: 'Turmeric Powder',
  dhania: 'Coriander',
  dhaniya: 'Coriander',
  adrak: 'Ginger',
  lehsun: 'Garlic',
  lahsun: 'Garlic',
  mirch: 'Green Chilli',
  mirchi: 'Green Chilli',
  'lal mirch': 'Red Chilli Powder',
  tel: 'Cooking Oil',
  sarson: 'Mustard Oil',
  nimbu: 'Lemon',
  anda: 'Eggs',
  ande: 'Eggs',
  kela: 'Banana',
  kele: 'Banana',
  seb: 'Apple',
  aam: 'Mango',
  gajar: 'Carrot',
  matar: 'Green Peas',
  palak: 'Spinach',
  gobhi: 'Cauliflower',
  gobi: 'Cauliflower',
  bhindi: 'Ladyfinger (Bhindi)',
  baingan: 'Brinjal',
  shimla: 'Capsicum',
  paneer: 'Paneer',
  makkhan: 'Butter',
  ghee: 'Ghee',
  gur: 'Jaggery',
  gud: 'Jaggery',
  besan: 'Besan (Gram Flour)',
  suji: 'Suji / Rava',
  sooji: 'Suji / Rava',
  rava: 'Suji / Rava',
  maida: 'Maida',
  poha: 'Poha',
  dal: 'Dal',
  'toor dal': 'Toor Dal',
  'arhar dal': 'Toor Dal',
  'moong dal': 'Moong Dal',
  'masoor dal': 'Masoor Dal',
  'chana dal': 'Chana Dal',
  'urad dal': 'Urad Dal',
  rajma: 'Rajma',
  chole: 'Chole (Kabuli Chana)',
  chana: 'Chana',
  chai: 'Tea',
  chaipatti: 'Tea Leaves',
  'chai patti': 'Tea Leaves',
  jeera: 'Cumin Seeds (Jeera)',
  elaichi: 'Cardamom (Elaichi)',
  laung: 'Cloves',
  sabun: 'Soap',
  surf: 'Detergent',
};

const KNOWN_BRANDS = [
  'Aashirvaad',
  'Amul',
  'Mother Dairy',
  'Tata',
  'Fortune',
  'Saffola',
  'Dhara',
  'Sundrop',
  'Britannia',
  'Parle',
  'Nestle',
  'Maggi',
  'MTR',
  'MDH',
  'Everest',
  'Catch',
  'Patanjali',
  'Haldiram',
  'Dabur',
  'Kissan',
  'Daawat',
  'India Gate',
  'Kohinoor',
  'Surf Excel',
  'Ariel',
  'Tide',
  'Vim',
  'Dettol',
  'Lifebuoy',
  'Dove',
  'Lux',
  'Colgate',
  'Pepsodent',
  'Close Up',
  'Red Label',
  'Taj Mahal',
  'Brooke Bond',
  'Nescafe',
  'Bru',
  'Bournvita',
  'Horlicks',
  'Nandini',
  'Gowardhan',
];

const SPOKEN_NUMBERS: Record<string, number> = {
  quarter: 0.25,
  paav: 0.25,
  pav: 0.25,
  half: 0.5,
  aadha: 0.5,
  adha: 0.5,
  sawa: 1.25,
  dedh: 1.5,
  dhai: 2.5,
  one: 1,
  ek: 1,
  a: 1,
  an: 1,
  two: 2,
  do: 2,
  three: 3,
  teen: 3,
  four: 4,
  char: 4,
  chaar: 4,
  five: 5,
  paanch: 5,
  panch: 5,
  six: 6,
  che: 6,
  chhe: 6,
  seven: 7,
  saat: 7,
  eight: 8,
  aath: 8,
  nine: 9,
  nau: 9,
  ten: 10,
  das: 10,
  twelve: 12,
  barah: 12,
  fifteen: 15,
  twenty: 20,
  bees: 20,
  fifty: 50,
  hundred: 100,
};

const UNIT_PATTERN =
  'kgs?|kilos?|kilograms?|gms?|grams?|g|litres?|liters?|ltrs?|ltr|lt|l|ml|packets?|pkts?|packs?|pieces?|pcs?|nos?|dozens?|doz|dz|boxes?|box|bottles?|btls?|btl|bundles?|bndls?|bndl|bunches?|bunch';

function titleCase(str: string): string {
  return str
    .trim()
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

function normalizeItemNameAndBrand(rawName: string): { name: string; brand: string } {
  let working = expandGroceryShorthand(rawName.replace(/^[-–—•*\d.)\s]+/, '').trim());
  let brand = '';

  for (const candidate of KNOWN_BRANDS) {
    const regex = new RegExp(`\\b${candidate.replace(/\s+/g, '\\s+')}\\b`, 'i');
    if (regex.test(working)) {
      brand = candidate;
      const stripped = working.replace(regex, '').replace(/\s{2,}/g, ' ').trim();
      if (stripped.length >= 2) {
        working = stripped;
      }
      break;
    }
  }

  const expandedWorking = expandGroceryShorthand(working);
  const lower = expandedWorking.toLowerCase();
  const alias = HINDI_ALIAS[lower];
  if (alias) {
    return { name: alias, brand };
  }

  // Handle simple trailing plural or multi-word Hindi aliases
  const words = lower.split(/\s+/);
  const mappedWords = words.map((w) => HINDI_ALIAS[w] || w);
  const joined =
    mappedWords.some((w, idx) => w !== words[idx])
      ? mappedWords.join(' ')
      : expandedWorking;

  return {
    name: expandGroceryShorthand(titleCase(joined)),
    brand,
  };
}

function parseQuantityToken(token: string): number | null {
  const cleaned = token.trim().toLowerCase();
  if (cleaned in SPOKEN_NUMBERS) {
    return SPOKEN_NUMBERS[cleaned];
  }
  const fracMatch = cleaned.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]);
    if (den > 0 && Number.isFinite(num / den)) {
      return Number((num / den).toFixed(3));
    }
  }
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
}

const QTY_TOKEN_PATTERN = `(?:\\d+(?:\\.\\d+)?|\\d+\\s*\\/\\s*\\d+|${Object.keys(SPOKEN_NUMBERS).join('|')})`;

const TRAILING_QTY_RE = new RegExp(
  `^(.+?)\\s+(${QTY_TOKEN_PATTERN})\\s*(${UNIT_PATTERN})?$`,
  'i',
);

const LEADING_QTY_RE = new RegExp(
  `^(${QTY_TOKEN_PATTERN})\\s*(${UNIT_PATTERN})?\\s+(?:of\\s+)?(.+)$`,
  'i',
);

function parseSingleChunk(rawChunk: string, idx: number): ParsedDraftItem | null {
  const raw = rawChunk.replace(/^[\u2022\-–—*]+\s*/, '').trim();
  if (!raw) return null;

  let itemPart = raw;
  let qty: number | null = null;
  let unit: string | null = null;

  // Pattern 1: "Rice 5 kg", "aadha kilo" at end, "Amul milk 2 litre"
  const trailingMatch = raw.match(TRAILING_QTY_RE);
  if (trailingMatch) {
    const parsedQty = parseQuantityToken(trailingMatch[2]);
    const candidateName = trailingMatch[1].trim();
    if (parsedQty !== null && candidateName && !/^\d+$/.test(candidateName)) {
      itemPart = candidateName;
      qty = parsedQty;
      unit = trailingMatch[3] ? normalizeUnitName(trailingMatch[3]) : null;
    }
  }

  // Pattern 2: "2 kg atta", "half kg tamatar", "aadha kilo cheeni", "12 eggs"
  if (qty === null) {
    const leadingMatch = raw.match(LEADING_QTY_RE);
    if (leadingMatch) {
      const parsedQty = parseQuantityToken(leadingMatch[1]);
      const candidateName = leadingMatch[3].trim();
      if (parsedQty !== null && candidateName) {
        qty = parsedQty;
        unit = leadingMatch[2] ? normalizeUnitName(leadingMatch[2]) : null;
        itemPart = candidateName;
      }
    }
  }

  const { name, brand } = normalizeItemNameAndBrand(itemPart);
  if (!name) return null;

  // Infer "piece" only when an explicit count word like dozen is handled or eggs/pieces? No — keep unit null if truly omitted unless unit was dozen!
  const missingFields: string[] = [];
  if (qty === null || !Number.isFinite(qty) || qty <= 0) missingFields.push('quantity');
  if (!unit) missingFields.push('unit');

  return {
    tempId: makeSafeId(`smart_${idx}`),
    rawText: raw,
    name,
    brand,
    quantity: qty,
    unit,
    category: guessCategory(name),
    needsReview: missingFields.length > 0,
    missingFields,
    note: missingFields.length > 0 ? `Add missing ${missingFields.join(' & ')}` : '',
    include: true,
  };
}

/**
 * Rich deterministic English + Hinglish grocery parser.
 * Zero network cost. Flags `needsAiFallback` only when free-form sentences
 * or ambiguous run-on text cannot be cleanly segmented locally.
 */
export function parseBulkItemsSmartLocal(rawInput: string): SmartLocalParseResult {
  // Split lines, commas, semicolons, and conversational " and " / " aur " separators when preceded/followed by clear chunks
  const normalizedSeparators = rawInput
    .replace(/\s+(?:aur|and)\s+/gi, '\n')
    .replace(/[;|]+/g, '\n');

  const rawChunks = normalizedSeparators
    .split(/[\n,]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  const items: ParsedDraftItem[] = [];
  let suspiciousLongSentences = 0;

  rawChunks.forEach((chunk, idx) => {
    const parsed = parseSingleChunk(chunk, idx);
    if (parsed) {
      items.push(parsed);
      const wordCount = chunk.split(/\s+/).length;
      if (wordCount >= 6 && parsed.needsReview) {
        suspiciousLongSentences += 1;
      }
    }
  });

  const resolvedCount = items.filter((it) => !it.needsReview).length;

  // Trigger AI fallback only if input looks like unsplit paragraph prose or complex multi-item voice transcript
  const hasMultipleWordsWithoutDelimiters =
    rawChunks.length === 1 && rawInput.trim().split(/\s+/).length >= 7;

  const needsAiFallback =
    items.length === 0 ||
    hasMultipleWordsWithoutDelimiters ||
    suspiciousLongSentences > 0 ||
    (items.length >= 2 && resolvedCount === 0 && rawInput.trim().split(/\s+/).length >= 5);

  return {
    items,
    resolvedCount,
    needsAiFallback,
  };
}
