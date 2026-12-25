import { convertUnitPrice, makeItemKey } from './units';

export interface GuideEntry {
  canonical: string;
  aliases: string[];
  baseUnit: 'kg' | 'litre' | 'piece' | 'dozen' | 'packet' | 'bottle' | 'bundle';
  aiUnitPrice: number; // typical everyday Indian household retail MRP/avg
  localUnitPrice: number; // typical local kirana / sabzi mandi midpoint
  localLow: number;
  localHigh: number;
  note: string;
}

export interface GuideMatchResult {
  canonical: string;
  aiUnitPrice: number;
  localUnitPrice: number;
  localLow: number;
  localHigh: number;
  note: string;
}

const GUIDE_DATA: GuideEntry[] = [
  // Grains & Atta
  { canonical: 'Atta', aliases: ['atta', 'aata', 'wheat flour', 'chakki atta', 'aashirvaad atta', 'gehu'], baseUnit: 'kg', aiUnitPrice: 48, localUnitPrice: 42, localLow: 38, localHigh: 50, note: 'Loose chakki vs branded 5–10 kg pack' },
  { canonical: 'Basmati Rice', aliases: ['basmati rice', 'basmati', 'daawat', 'india gate'], baseUnit: 'kg', aiUnitPrice: 120, localUnitPrice: 105, localLow: 90, localHigh: 135, note: 'Long grain aged basmati' },
  { canonical: 'Rice', aliases: ['rice', 'chawal', 'bhat', 'sona masoori', 'kolam', 'parmal'], baseUnit: 'kg', aiUnitPrice: 64, localUnitPrice: 56, localLow: 48, localHigh: 72, note: 'Everyday steamed/raw rice' },
  { canonical: 'Poha', aliases: ['poha', 'flattened rice', 'chivda'], baseUnit: 'kg', aiUnitPrice: 68, localUnitPrice: 58, localLow: 50, localHigh: 75, note: 'Thick/medium poha' },
  { canonical: 'Suji / Rava', aliases: ['suji', 'sooji', 'rava', 'semolina', 'bombay rava'], baseUnit: 'kg', aiUnitPrice: 56, localUnitPrice: 48, localLow: 42, localHigh: 62, note: 'Standard household suji' },
  { canonical: 'Besan', aliases: ['besan', 'gram flour', 'chickpea flour'], baseUnit: 'kg', aiUnitPrice: 98, localUnitPrice: 88, localLow: 78, localHigh: 110, note: 'Chana dal besan' },
  { canonical: 'Maida', aliases: ['maida', 'refined flour'], baseUnit: 'kg', aiUnitPrice: 48, localUnitPrice: 42, localLow: 36, localHigh: 54, note: 'All-purpose flour' },
  { canonical: 'Oats', aliases: ['oats', 'quaker oats', 'saffola oats', 'rolled oats'], baseUnit: 'kg', aiUnitPrice: 195, localUnitPrice: 175, localLow: 150, localHigh: 220, note: '1 kg family pack rate' },

  // Dal & Pulses
  { canonical: 'Toor Dal', aliases: ['toor dal', 'arhar dal', 'tuvar dal', 'dal', 'toor'], baseUnit: 'kg', aiUnitPrice: 165, localUnitPrice: 150, localLow: 135, localHigh: 180, note: 'Unpolished/standard toor dal' },
  { canonical: 'Moong Dal', aliases: ['moong dal', 'mung dal', 'yellow moong'], baseUnit: 'kg', aiUnitPrice: 135, localUnitPrice: 122, localLow: 110, localHigh: 150, note: 'Split yellow moong' },
  { canonical: 'Chana Dal', aliases: ['chana dal', 'bengal gram'], baseUnit: 'kg', aiUnitPrice: 105, localUnitPrice: 94, localLow: 84, localHigh: 118, note: 'Everyday chana dal' },
  { canonical: 'Masoor Dal', aliases: ['masoor dal', 'red lentils', 'masoor'], baseUnit: 'kg', aiUnitPrice: 112, localUnitPrice: 100, localLow: 90, localHigh: 125, note: 'Red masoor dal' },
  { canonical: 'Urad Dal', aliases: ['urad dal', 'black gram', 'urad'], baseUnit: 'kg', aiUnitPrice: 155, localUnitPrice: 142, localLow: 128, localHigh: 170, note: 'Split/whole urad' },
  { canonical: 'Rajma', aliases: ['rajma', 'kidney beans'], baseUnit: 'kg', aiUnitPrice: 160, localUnitPrice: 145, localLow: 130, localHigh: 178, note: 'Chitra / Jammu rajma' },
  { canonical: 'Kabuli Chana', aliases: ['kabuli chana', 'chole', 'white chickpeas', 'chana'], baseUnit: 'kg', aiUnitPrice: 145, localUnitPrice: 130, localLow: 115, localHigh: 162, note: 'Medium/bold chana' },
  { canonical: 'Peanuts', aliases: ['peanuts', 'moongfali', 'groundnut'], baseUnit: 'kg', aiUnitPrice: 145, localUnitPrice: 132, localLow: 115, localHigh: 165, note: 'Raw shelled peanuts' },

  // Oil, Ghee & Staples
  { canonical: 'Mustard Oil', aliases: ['mustard oil', 'sarson tel', 'kachi ghani', 'fortune mustard'], baseUnit: 'litre', aiUnitPrice: 162, localUnitPrice: 150, localLow: 138, localHigh: 175, note: '1 L pouch/bottle' },
  { canonical: 'Cooking Oil', aliases: ['cooking oil', 'sunflower oil', 'refined oil', 'soybean oil', 'tel', 'fortune oil', 'saffola'], baseUnit: 'litre', aiUnitPrice: 145, localUnitPrice: 134, localLow: 122, localHigh: 160, note: '1 L refined pouch' },
  { canonical: 'Groundnut Oil', aliases: ['groundnut oil', 'peanut oil', 'singdana tel'], baseUnit: 'litre', aiUnitPrice: 195, localUnitPrice: 180, localLow: 165, localHigh: 215, note: 'Filtered groundnut oil' },
  { canonical: 'Ghee', aliases: ['ghee', 'cow ghee', 'desi ghee', 'amul ghee', 'patanjali ghee'], baseUnit: 'litre', aiUnitPrice: 640, localUnitPrice: 590, localLow: 540, localHigh: 700, note: 'Standard dairy cow ghee' },
  { canonical: 'Sugar', aliases: ['sugar', 'chini', 'cheeni', 'shakkar'], baseUnit: 'kg', aiUnitPrice: 48, localUnitPrice: 44, localLow: 40, localHigh: 52, note: 'Refined crystal sugar' },
  { canonical: 'Jaggery', aliases: ['jaggery', 'gur', 'gud'], baseUnit: 'kg', aiUnitPrice: 75, localUnitPrice: 64, localLow: 55, localHigh: 85, note: 'Desi/organic gur' },
  { canonical: 'Salt', aliases: ['salt', 'namak', 'tata salt', 'iodized salt'], baseUnit: 'kg', aiUnitPrice: 28, localUnitPrice: 26, localLow: 20, localHigh: 30, note: 'Iodized 1 kg pack' },

  // Dairy & Eggs
  { canonical: 'Milk', aliases: ['milk', 'doodh', 'dudh', 'amul milk', 'mother dairy milk', 'toned milk', 'full cream milk'], baseUnit: 'litre', aiUnitPrice: 66, localUnitPrice: 64, localLow: 54, localHigh: 70, note: 'Full cream / toned dairy pouch' },
  { canonical: 'Curd', aliases: ['curd', 'dahi', 'yogurt'], baseUnit: 'kg', aiUnitPrice: 78, localUnitPrice: 70, localLow: 60, localHigh: 90, note: 'Packaged / dairy dahi' },
  { canonical: 'Paneer', aliases: ['paneer', 'cottage cheese', 'malai paneer'], baseUnit: 'kg', aiUnitPrice: 440, localUnitPrice: 380, localLow: 340, localHigh: 460, note: 'Dairy fresh vs packaged' },
  { canonical: 'Butter', aliases: ['butter', 'makkhan', 'amul butter'], baseUnit: 'kg', aiUnitPrice: 570, localUnitPrice: 550, localLow: 520, localHigh: 590, note: '500 g / 100 g pack eq.' },
  { canonical: 'Cheese', aliases: ['cheese', 'cheese slices', 'mozzarella', 'cheddar'], baseUnit: 'kg', aiUnitPrice: 620, localUnitPrice: 580, localLow: 520, localHigh: 680, note: 'Processed cheese eq.' },
  { canonical: 'Eggs', aliases: ['eggs', 'egg', 'anda', 'ande'], baseUnit: 'dozen', aiUnitPrice: 84, localUnitPrice: 76, localLow: 66, localHigh: 92, note: 'Farm white eggs (12 pcs)' },
  { canonical: 'Bread', aliases: ['bread', 'brown bread', 'white bread', 'pav'], baseUnit: 'packet', aiUnitPrice: 48, localUnitPrice: 45, localLow: 38, localHigh: 55, note: '400 g loaf' },

  // Fresh Vegetables (Mandi vs Retail)
  { canonical: 'Potato', aliases: ['potato', 'potatoes', 'aloo', 'alu'], baseUnit: 'kg', aiUnitPrice: 38, localUnitPrice: 28, localLow: 22, localHigh: 40, note: 'Sabzi mandi vs online fresh' },
  { canonical: 'Onion', aliases: ['onion', 'onions', 'pyaz', 'pyaaz', 'kanda'], baseUnit: 'kg', aiUnitPrice: 48, localUnitPrice: 36, localLow: 28, localHigh: 55, note: 'Seasonal mandi variation' },
  { canonical: 'Tomato', aliases: ['tomato', 'tomatoes', 'tamatar'], baseUnit: 'kg', aiUnitPrice: 52, localUnitPrice: 38, localLow: 25, localHigh: 65, note: 'Hybrid/desi seasonal rate' },
  { canonical: 'Ginger', aliases: ['ginger', 'adrak'], baseUnit: 'kg', aiUnitPrice: 160, localUnitPrice: 120, localLow: 90, localHigh: 180, note: 'Fresh washed ginger' },
  { canonical: 'Garlic', aliases: ['garlic', 'lehsun', 'lahsun'], baseUnit: 'kg', aiUnitPrice: 240, localUnitPrice: 190, localLow: 150, localHigh: 280, note: 'Dry bulb garlic' },
  { canonical: 'Green Chilli', aliases: ['green chilli', 'hari mirch', 'mirchi', 'chilli'], baseUnit: 'kg', aiUnitPrice: 90, localUnitPrice: 65, localLow: 45, localHigh: 110, note: 'Fresh green chillies' },
  { canonical: 'Coriander', aliases: ['coriander', 'dhania', 'dhaniya', 'kothmir'], baseUnit: 'bundle', aiUnitPrice: 20, localUnitPrice: 12, localLow: 10, localHigh: 25, note: 'Fresh bunch' },
  { canonical: 'Lemon', aliases: ['lemon', 'nimbu', 'lime'], baseUnit: 'piece', aiUnitPrice: 6, localUnitPrice: 4, localLow: 3, localHigh: 8, note: 'Per piece' },
  { canonical: 'Carrot', aliases: ['carrot', 'carrots', 'gajar'], baseUnit: 'kg', aiUnitPrice: 58, localUnitPrice: 42, localLow: 30, localHigh: 65, note: 'Red/orange carrot' },
  { canonical: 'Green Peas', aliases: ['green peas', 'peas', 'matar'], baseUnit: 'kg', aiUnitPrice: 85, localUnitPrice: 62, localLow: 45, localHigh: 110, note: 'Fresh pods / frozen' },
  { canonical: 'Spinach', aliases: ['spinach', 'palak'], baseUnit: 'bundle', aiUnitPrice: 25, localUnitPrice: 18, localLow: 12, localHigh: 30, note: '250–300 g bunch' },
  { canonical: 'Cauliflower', aliases: ['cauliflower', 'gobhi', 'gobi', 'phool gobhi'], baseUnit: 'piece', aiUnitPrice: 45, localUnitPrice: 32, localLow: 20, localHigh: 55, note: 'Medium head' },
  { canonical: 'Cabbage', aliases: ['cabbage', 'patta gobhi'], baseUnit: 'piece', aiUnitPrice: 38, localUnitPrice: 28, localLow: 20, localHigh: 45, note: 'Medium head' },
  { canonical: 'Ladyfinger', aliases: ['ladyfinger', 'bhindi', 'okra'], baseUnit: 'kg', aiUnitPrice: 68, localUnitPrice: 48, localLow: 35, localHigh: 80, note: 'Tender bhindi' },
  { canonical: 'Brinjal', aliases: ['brinjal', 'baingan', 'eggplant'], baseUnit: 'kg', aiUnitPrice: 55, localUnitPrice: 40, localLow: 30, localHigh: 65, note: 'Bharta / small brinjal' },
  { canonical: 'Capsicum', aliases: ['capsicum', 'shimla mirch', 'bell pepper'], baseUnit: 'kg', aiUnitPrice: 88, localUnitPrice: 64, localLow: 48, localHigh: 100, note: 'Green capsicum' },
  { canonical: 'Cucumber', aliases: ['cucumber', 'kheera', 'kakdi'], baseUnit: 'kg', aiUnitPrice: 48, localUnitPrice: 35, localLow: 25, localHigh: 55, note: 'Green/desi cucumber' },
  { canonical: 'Bottle Gourd', aliases: ['bottle gourd', 'lauki', 'ghiya', 'dudhi'], baseUnit: 'kg', aiUnitPrice: 42, localUnitPrice: 30, localLow: 22, localHigh: 50, note: 'Fresh lauki' },

  // Fruits
  { canonical: 'Banana', aliases: ['banana', 'bananas', 'kela', 'kele'], baseUnit: 'dozen', aiUnitPrice: 65, localUnitPrice: 50, localLow: 40, localHigh: 75, note: 'Robusta / Elaichi dozen' },
  { canonical: 'Apple', aliases: ['apple', 'apples', 'seb'], baseUnit: 'kg', aiUnitPrice: 175, localUnitPrice: 145, localLow: 120, localHigh: 210, note: 'Himachal / Kinnaur apple' },
  { canonical: 'Orange', aliases: ['orange', 'oranges', 'santra', 'kinnow'], baseUnit: 'kg', aiUnitPrice: 95, localUnitPrice: 75, localLow: 55, localHigh: 120, note: 'Nagpur/Kinnow' },
  { canonical: 'Pomegranate', aliases: ['pomegranate', 'anar'], baseUnit: 'kg', aiUnitPrice: 185, localUnitPrice: 155, localLow: 130, localHigh: 220, note: 'Bhagwa pomegranate' },
  { canonical: 'Papaya', aliases: ['papaya', 'papita'], baseUnit: 'kg', aiUnitPrice: 58, localUnitPrice: 44, localLow: 32, localHigh: 68, note: 'Ripe papaya' },
  { canonical: 'Grapes', aliases: ['grapes', 'angoor'], baseUnit: 'kg', aiUnitPrice: 115, localUnitPrice: 92, localLow: 70, localHigh: 140, note: 'Seedless green grapes' },
  { canonical: 'Mango', aliases: ['mango', 'mangoes', 'aam'], baseUnit: 'kg', aiUnitPrice: 135, localUnitPrice: 105, localLow: 80, localHigh: 180, note: 'Seasonal variety' },

  // Spices & Masala
  { canonical: 'Turmeric Powder', aliases: ['turmeric', 'turmeric powder', 'haldi', 'haldi powder'], baseUnit: 'kg', aiUnitPrice: 310, localUnitPrice: 270, localLow: 230, localHigh: 360, note: 'Branded 100g–500g eq.' },
  { canonical: 'Red Chilli Powder', aliases: ['red chilli powder', 'lal mirch', 'mirch powder', 'chilli powder'], baseUnit: 'kg', aiUnitPrice: 380, localUnitPrice: 330, localLow: 280, localHigh: 440, note: 'Standard mirch powder' },
  { canonical: 'Coriander Powder', aliases: ['coriander powder', 'dhania powder', 'dhaniya powder'], baseUnit: 'kg', aiUnitPrice: 280, localUnitPrice: 240, localLow: 200, localHigh: 320, note: 'Ground dhania' },
  { canonical: 'Cumin Seeds', aliases: ['cumin', 'cumin seeds', 'jeera', 'zeera'], baseUnit: 'kg', aiUnitPrice: 460, localUnitPrice: 410, localLow: 350, localHigh: 540, note: 'Whole jeera' },
  { canonical: 'Mustard Seeds', aliases: ['mustard seeds', 'rai', 'sarso', 'mohri'], baseUnit: 'kg', aiUnitPrice: 165, localUnitPrice: 140, localLow: 120, localHigh: 190, note: 'Small black rai' },
  { canonical: 'Garam Masala', aliases: ['garam masala', 'kitchen king', 'sabzi masala'], baseUnit: 'packet', aiUnitPrice: 82, localUnitPrice: 75, localLow: 65, localHigh: 95, note: '100 g spice pack' },
  { canonical: 'Cardamom', aliases: ['cardamom', 'elaichi', 'hari elaichi'], baseUnit: 'kg', aiUnitPrice: 2600, localUnitPrice: 2300, localLow: 1900, localHigh: 3000, note: 'Green elaichi (per kg eq.)' },
  { canonical: 'Black Pepper', aliases: ['black pepper', 'kali mirch'], baseUnit: 'kg', aiUnitPrice: 780, localUnitPrice: 700, localLow: 620, localHigh: 900, note: 'Whole kali mirch' },

  // Tea, Coffee & Snacks
  { canonical: 'Tea Leaves', aliases: ['tea', 'tea leaves', 'chai', 'chai patti', 'chaipatti', 'tata tea', 'red label', 'taj mahal'], baseUnit: 'kg', aiUnitPrice: 520, localUnitPrice: 470, localLow: 400, localHigh: 580, note: '250g–1kg pack rate' },
  { canonical: 'Coffee', aliases: ['coffee', 'nescafe', 'bru', 'instant coffee'], baseUnit: 'packet', aiUnitPrice: 145, localUnitPrice: 135, localLow: 115, localHigh: 170, note: '50 g jar/pouch' },
  { canonical: 'Biscuits', aliases: ['biscuit', 'biscuits', 'parle g', 'marie', 'good day', 'hide and seek'], baseUnit: 'packet', aiUnitPrice: 30, localUnitPrice: 28, localLow: 20, localHigh: 45, note: 'Family pack' },
  { canonical: 'Noodles', aliases: ['noodles', 'maggi', 'yippee'], baseUnit: 'packet', aiUnitPrice: 56, localUnitPrice: 52, localLow: 48, localHigh: 62, note: '4-pack / 280g' },

  // Household & Personal Care
  { canonical: 'Detergent', aliases: ['detergent', 'surf', 'surf excel', 'ariel', 'tide', 'washing powder'], baseUnit: 'kg', aiUnitPrice: 155, localUnitPrice: 138, localLow: 110, localHigh: 210, note: 'Washing powder 1 kg' },
  { canonical: 'Bath Soap', aliases: ['soap', 'sabun', 'dove', 'lux', 'dettol', 'lifebuoy', 'pears'], baseUnit: 'piece', aiUnitPrice: 42, localUnitPrice: 38, localLow: 30, localHigh: 62, note: 'Single bar (100–125g)' },
  { canonical: 'Dishwash', aliases: ['dishwash', 'vim', 'vim bar', 'vim liquid', 'pril'], baseUnit: 'bottle', aiUnitPrice: 115, localUnitPrice: 105, localLow: 90, localHigh: 135, note: '500 ml / multi-bar' },
  { canonical: 'Toothpaste', aliases: ['toothpaste', 'colgate', 'pepsodent', 'sensodyne', 'close up'], baseUnit: 'piece', aiUnitPrice: 98, localUnitPrice: 90, localLow: 75, localHigh: 130, note: '150–200g tube' },
  { canonical: 'Shampoo', aliases: ['shampoo', 'head and shoulders', 'clinic plus', 'dove shampoo', 'pantene'], baseUnit: 'bottle', aiUnitPrice: 210, localUnitPrice: 190, localLow: 165, localHigh: 260, note: '180–340 ml bottle' },
  { canonical: 'Floor Cleaner', aliases: ['floor cleaner', 'lizol', 'phenyl', 'harpic'], baseUnit: 'bottle', aiUnitPrice: 165, localUnitPrice: 148, localLow: 120, localHigh: 195, note: '500ml–1L bottle' },
];

const ENTRY_INDEX = GUIDE_DATA.map((entry) => ({
  entry,
  aliasKeys: entry.aliases.map((a) => makeItemKey(a)),
}));

/**
 * Matches a grocery item against our free India Retail & Mandi Reference Guide.
 * Converts unit prices accurately (kg<->g, litre<->ml) and returns null if no match or incompatible unit.
 */
export function lookupFreeIndiaPriceGuide(name: string, targetUnit: string): GuideMatchResult | null {
  const key = makeItemKey(name);
  if (!key) return null;

  let matched: GuideEntry | null = null;
  // Pass 1: exact alias match
  for (const row of ENTRY_INDEX) {
    if (row.aliasKeys.some((ak) => ak === key)) {
      matched = row.entry;
      break;
    }
  }
  // Pass 2: substring token match (longest alias wins to avoid "dal" beating "toor dal")
  if (!matched) {
    let bestLen = 0;
    for (const row of ENTRY_INDEX) {
      for (const ak of row.aliasKeys) {
        if (ak.length >= 3 && key.includes(ak) && ak.length > bestLen) {
          bestLen = ak.length;
          matched = row.entry;
        }
      }
    }
  }

  if (!matched) return null;

  const aiConv = convertUnitPrice(matched.aiUnitPrice, matched.baseUnit, targetUnit);
  const localConv = convertUnitPrice(matched.localUnitPrice, matched.baseUnit, targetUnit);
  const lowConv = convertUnitPrice(matched.localLow, matched.baseUnit, targetUnit);
  const highConv = convertUnitPrice(matched.localHigh, matched.baseUnit, targetUnit);

  if (aiConv === null || localConv === null || !(aiConv > 0) || !(localConv > 0)) {
    return null;
  }

  return {
    canonical: matched.canonical,
    aiUnitPrice: Number(aiConv.toFixed(2)),
    localUnitPrice: Number(localConv.toFixed(2)),
    localLow: Number((lowConv ?? localConv).toFixed(2)),
    localHigh: Number((highConv ?? localConv).toFixed(2)),
    note: matched.note,
  };
}
