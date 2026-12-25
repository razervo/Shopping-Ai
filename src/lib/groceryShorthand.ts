// Shared grocery shorthand expander for Indian kirana & handwritten receipts.
// Converts unambiguous abbreviations (e.g., "r.oil" -> "Refined Oil", "m.oil" -> "Mustard Oil")
// across OCR, voice entry, manual entry, and bill-to-list matching while preserving brands/sizes.

interface ShorthandRule {
  pattern: RegExp;
  replacement: string;
}

const SHORTHAND_RULES: ShorthandRule[] = [
  // Oils (subtype-safe — never collapse distinct oils into bare "Oil")
  { pattern: /\br\s*[.\-/]\s*oil\b|\br\s+oil\b|\bref\s*[.\-/]?\s*oil\b|\brfn\s*[.\-/]?\s*oil\b/gi, replacement: 'Refined Oil' },
  { pattern: /\bm\s*[.\-/]\s*oil\b|\bm\s+oil\b|\bmus\s*[.\-/]?\s*oil\b|\bmust\s*[.\-/]?\s*oil\b|\bmst\s*[.\-/]?\s*oil\b|\bsarso(?:n)?\s+(?:tel|oil)\b|\bkachi\s+ghani\b/gi, replacement: 'Mustard Oil' },
  { pattern: /\bsun\s*[.\-/]?\s*oil\b|\bsunf\s*[.\-/]?\s*oil\b/gi, replacement: 'Sunflower Oil' },
  { pattern: /\bsoy(?:a|abean)?\s*[.\-/]\s*oil\b|\bsoya\s+oil\b/gi, replacement: 'Soyabean Oil' },
  { pattern: /\bg\s*[.\-/]\s*oil\b|\bgn\s*[.\-/]?\s*oil\b|\bgroundnut\s+oil\b|\bg\.?nut\s+oil\b/gi, replacement: 'Groundnut Oil' },
  { pattern: /\bc\s*[.\-/]\s*oil\b|\bcoc\s*[.\-/]?\s*oil\b|\bcoco\s*[.\-/]?\s*oil\b/gi, replacement: 'Coconut Oil' },
  { pattern: /\bo\s*[.\-/]\s*oil\b|\bolv\s*[.\-/]?\s*oil\b/gi, replacement: 'Olive Oil' },
  { pattern: /\bv\s*[.\-/]\s*oil\b|\bveg\s*[.\-/]?\s*oil\b/gi, replacement: 'Vegetable Oil' },
  { pattern: /\bses\s*[.\-/]?\s*oil\b|\btil\s+(?:tel|oil)\b/gi, replacement: 'Sesame Oil' },
  { pattern: /\br\s*[.\-/]?\s*b\s*[.\-/]?\s*oil\b|\brice\s*bran\s+oil\b/gi, replacement: 'Rice Bran Oil' },

  // Dals & Pulses (subtype-safe)
  { pattern: /\bt\s*[.\-/]\s*dal\b|\bt\s+dal\b|\btoor\s+d\.?\b|\ba\s*[.\-/]\s*dal\b|\barhar\s+dal\b/gi, replacement: 'Toor Dal' },
  { pattern: /\bm\s*[.\-/]\s*dal\b|\bm\s+dal\b|\bmg\s*[.\-/]?\s*dal\b|\bmung\s+dal\b/gi, replacement: 'Moong Dal' },
  { pattern: /\bms\s*[.\-/]?\s*dal\b|\bmas\s*[.\-/]?\s*dal\b|\bmsr\s*[.\-/]?\s*dal\b/gi, replacement: 'Masoor Dal' },
  { pattern: /\bc\s*[.\-/]\s*dal\b|\bch\s*[.\-/]?\s*dal\b|\bchn\s*[.\-/]?\s*dal\b/gi, replacement: 'Chana Dal' },
  { pattern: /\bu\s*[.\-/]\s*dal\b|\bur\s*[.\-/]?\s*dal\b|\burd\s*[.\-/]?\s*dal\b/gi, replacement: 'Urad Dal' },
  { pattern: /\bk\s*[.\-/]\s*chana\b|\bkabuli\s+chana\b/gi, replacement: 'Kabuli Chana' },

  // Rice, Flour & Staples
  { pattern: /\bb\s*[.\-/]\s*rice\b|\bbas\s*[.\-/]?\s*rice\b|\bbsm\s*[.\-/]?\s*rice\b/gi, replacement: 'Basmati Rice' },
  { pattern: /\bw\s*[.\-/]\s*atta\b|\bwh\s*[.\-/]?\s*atta\b/gi, replacement: 'Wheat Atta' },
  { pattern: /\bc\s*[.\-/]\s*flour\b|\bcorn\s+flr\.?\b/gi, replacement: 'Corn Flour' },
  { pattern: /\bb\s*[.\-/]\s*sugar\b|\bbrn\s*[.\-/]?\s*sugar\b/gi, replacement: 'Brown Sugar' },
  { pattern: /\bb\s*[.\-/]\s*salt\b|\bblk\s*[.\-/]?\s*salt\b|\bkala\s+namak\b/gi, replacement: 'Black Salt' },
  { pattern: /\br\s*[.\-/]\s*salt\b|\brck\s*[.\-/]?\s*salt\b|\bsendha\s+namak\b/gi, replacement: 'Rock Salt' },
  { pattern: /\bc\s*[.\-/]\s*powder\b|\bc\s*[.\-/]?\s*pwd\b|\bch\s*[.\-/]?\s*pwd\b|\blal\s+mirch\s+(?:powder|pwd)\b/gi, replacement: 'Red Chilli Powder' },
  { pattern: /\bh\s*[.\-/]?\s*pwd\b|\bturm\s*[.\-/]?\s*pwd\b|\bhaldi\s+(?:powder|pwd)\b/gi, replacement: 'Turmeric Powder' },
  { pattern: /\bd\s*[.\-/]?\s*pwd\b|\bdh\s*[.\-/]?\s*pwd\b|\bdhaniya\s+(?:powder|pwd)\b/gi, replacement: 'Coriander Powder' },
  { pattern: /\bg\s*[.\-/]\s*masala\b|\bgrm\s*[.\-/]?\s*masala\b/gi, replacement: 'Garam Masala' },
  { pattern: /\bg\s*[.\-/]\s*chilli\b|\bgr\s*[.\-/]?\s*chilli\b|\bg\.?chili\b/gi, replacement: 'Green Chilli' },
  { pattern: /\br\s*[.\-/]\s*chilli\b|\br\.?chili\b/gi, replacement: 'Red Chilli' },
  { pattern: /\bg\s*[.\-/]\s*g\s*[.\-/]?\s*paste\b|\bginger\s*garlic\s+paste\b/gi, replacement: 'Ginger Garlic Paste' },

  // Everyday household / personal care abbreviations
  { pattern: /\bdet\s*[.\-/]?\s*pwd\b|\bw\s*[.\-/]?\s*pwd\b|\bwash\s*pwd\b/gi, replacement: 'Detergent Powder' },
  { pattern: /\bd\s*[.\-/]?\s*wash\b|\bdish\s*wsh\b/gi, replacement: 'Dishwash' },
  { pattern: /\bt\s*[.\-/]\s*paste\b/gi, replacement: 'Toothpaste' },
  { pattern: /\bt\s*[.\-/]\s*brush\b/gi, replacement: 'Toothbrush' },
  { pattern: /\bh\s*[.\-/]\s*oil\b|\bhair\s*oil\b/gi, replacement: 'Hair Oil' },
  { pattern: /\bb\s*[.\-/]\s*soap\b|\bbath\s*soap\b/gi, replacement: 'Bath Soap' },
  { pattern: /\bm\s*[.\-/]\s*powder\b|\bmilk\s*pwd\b/gi, replacement: 'Milk Powder' },
  { pattern: /\bt\s*[.\-/]\s*leaves\b|\bchai\s*patti\b/gi, replacement: 'Tea Leaves' },
  { pattern: /\bt\s*[.\-/]\s*sauce\b|\btom\s*[.\-/]?\s*sauce\b/gi, replacement: 'Tomato Sauce' },
  { pattern: /\bs\s*[.\-/]\s*sauce\b|\bsoy\s*sauce\b/gi, replacement: 'Soy Sauce' },
  { pattern: /\bg\s*[.\-/]\s*beans\b/gi, replacement: 'Green Beans' },
  { pattern: /\bg\s*[.\-/]\s*peas\b/gi, replacement: 'Green Peas' },

  // Standalone single-word Hindi/short aliases (case-insensitive whole word)
  { pattern: /\bchini\b|\bcheeni\b/gi, replacement: 'Sugar' },
  { pattern: /\bnamak\b/gi, replacement: 'Salt' },
  { pattern: /\bhaldi\b/gi, replacement: 'Turmeric Powder' },
  { pattern: /\bchawal\b/gi, replacement: 'Rice' },
  { pattern: /\b(?:aloo|alu)\b/gi, replacement: 'Potato' },
  { pattern: /\b(?:pyaz|pyaaz)\b/gi, replacement: 'Onion' },
  { pattern: /\btamatar\b/gi, replacement: 'Tomato' },
  { pattern: /\b(?:doodh|dudh)\b/gi, replacement: 'Milk' },
  { pattern: /\b(?:adrak)\b/gi, replacement: 'Ginger' },
  { pattern: /\b(?:lehsun|lahsun)\b/gi, replacement: 'Garlic' },
  { pattern: /\b(?:sarson)\b/gi, replacement: 'Mustard Oil' },
];

export interface ShorthandExpansionResult {
  original: string;
  expanded: string;
  wasExpanded: boolean;
}

/**
 * Expands unambiguous Indian grocery shorthand while preserving surrounding
 * brand names, pack sizes, and qualifiers (e.g., "Fortune r.oil 1L" -> "Fortune Refined Oil 1L").
 */
export function expandGroceryShorthandWithMeta(raw: string): ShorthandExpansionResult {
  const original = String(raw || '').trim();
  if (!original) {
    return { original: '', expanded: '', wasExpanded: false };
  }

  let working = original;
  for (const rule of SHORTHAND_RULES) {
    working = working.replace(rule.pattern, rule.replacement);
  }

  // Collapse duplicate spaces and accidental repeated word like "Mustard Oil Oil"
  working = working
    .replace(/\s{2,}/g, ' ')
    .replace(/\b(Refined Oil|Mustard Oil|Sunflower Oil|Soyabean Oil|Groundnut Oil|Coconut Oil|Olive Oil|Vegetable Oil|Sesame Oil|Rice Bran Oil)\s+oil\b/gi, '$1')
    .replace(/\b(Toor Dal|Moong Dal|Masoor Dal|Chana Dal|Urad Dal)\s+dal\b/gi, '$1')
    .replace(/\b(Turmeric Powder|Coriander Powder|Red Chilli Powder|Milk Powder|Detergent Powder)\s+(?:powder|pwd)\b/gi, '$1')
    .trim();

  const wasExpanded = working.toLowerCase() !== original.toLowerCase();
  return {
    original,
    expanded: wasExpanded ? working : original,
    wasExpanded,
  };
}

/** Convenience wrapper returning just the expanded string. */
export function expandGroceryShorthand(raw: string): string {
  return expandGroceryShorthandWithMeta(raw).expanded;
}
