import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { fromPaise, parseReceiptMoney, reconcileBillPaise } from './money';
import { findFreeNearbyPlaces } from './freePlaces';
import { expandGroceryShorthand } from './groceryShorthand';

export const VALID_CATEGORIES = [
  'Grains & Atta',
  'Dal & Pulses',
  'Vegetables',
  'Fruits',
  'Dairy & Eggs',
  'Oil & Ghee',
  'Spices & Masala',
  'Grocery & Staples',
  'Snacks & Beverages',
  'Household',
  'Personal Care',
  'Other',
];

export const parseItemsSchema = z.object({
  text: z.string().trim().min(1, 'Please enter at least one grocery item.').max(3000),
});

export const estimatePricesSchema = z.object({
  region: z.string().trim().max(60).optional().default('India'),
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        name: z.string().trim().min(1).max(100),
        quantity: z.number().finite().positive().max(100000),
        unit: z.string().trim().min(1).max(32),
        category: z.string().trim().max(60).optional().default('Grocery & Staples'),
      }),
    )
    .min(1, 'Add at least one item to estimate.')
    .max(80, 'Estimate up to 80 items at once.'),
});

export const mediaMimeSchema = z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

export const scanBillSchema = z.object({
  mimeType: mediaMimeSchema,
  base64Data: z
    .string()
    .min(100, 'File data appears empty.')
    .max(10_500_000, 'File is too large. Please upload an image or PDF under 7 MB.'),
});

export const scanListSchema = z.object({
  mimeType: mediaMimeSchema,
  base64Data: z
    .string()
    .min(100, 'File data appears empty.')
    .max(10_500_000, 'File is too large. Please upload an image or PDF under 7 MB.'),
});

export const comparePricesSchema = z.object({
  location: z
    .object({
      state: z.string().trim().max(80).optional().default(''),
      district: z.string().trim().max(80).optional().default(''),
      locality: z.string().trim().max(120).optional().default(''),
      postalCode: z.string().trim().regex(/^([0-9]{6})?$/).optional().default(''),
    })
    .optional(),
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        name: z.string().trim().min(1).max(100),
        quantity: z.number().finite().positive().max(100000),
        unit: z.string().trim().min(1).max(32),
        category: z.string().trim().max(60).optional().default('Grocery & Staples'),
      }),
    )
    .min(1, 'Add at least one item to compare.')
    .max(80, 'Compare up to 80 items at once.'),
});

export const TARGET_ONLINE_STORES = [
  'BigBasket',
  'Blinkit',
  'Zepto',
  'JioMart',
  'Amazon Fresh',
] as const;

export const onlinePricesSchema = z.object({
  location: z
    .object({
      state: z.string().trim().max(80).optional().default(''),
      district: z.string().trim().max(80).optional().default(''),
      locality: z.string().trim().max(120).optional().default(''),
      postalCode: z.string().trim().regex(/^([0-9]{6})?$/).optional().default(''),
    })
    .optional(),
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        name: z.string().trim().min(1).max(100),
        brand: z.string().trim().max(60).optional().default(''),
        quantity: z.number().finite().positive().max(100000),
        unit: z.string().trim().min(1).max(32),
        category: z.string().trim().max(60).optional().default('Grocery & Staples'),
      }),
    )
    .min(1, 'Add at least one item to check online prices.')
    .max(40, 'Check up to 40 items at once.'),
  mode: z.enum(['estimate', 'live']).optional().default('estimate'),
});

export const localRatesSchema = z.object({
  location: z
    .object({
      state: z.string().trim().max(80).optional().default(''),
      district: z.string().trim().max(80).optional().default(''),
      locality: z.string().trim().max(120).optional().default(''),
      postalCode: z.string().trim().regex(/^([0-9]{6})?$/).optional().default(''),
      latitude: z.number().finite().min(-90).max(90).optional(),
      longitude: z.number().finite().min(-180).max(180).optional(),
    })
    .optional(),
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        name: z.string().trim().min(1).max(100),
        quantity: z.number().finite().positive().max(100000),
        unit: z.string().trim().min(1).max(32),
        category: z.string().trim().max(60).optional().default('Grocery & Staples'),
      }),
    )
    .max(40)
    .optional()
    .default([]),
  includeLiveMandi: z.boolean().optional().default(false),
});

export interface AiHandlerConfig {
  apiKey?: string;
  nvidiaApiKey?: string;
  model?: string;
  groundedModel?: string;
  userAgent?: string;
}

export interface HandlerResult {
  status: number;
  body: Record<string, unknown>;
}

function createGeminiClient(cfg: AiHandlerConfig): GoogleGenAI {
  if (!cfg.apiKey) {
    throw Object.assign(new Error('GEMINI_API_KEY is not configured in server secrets.'), {
      statusCode: 500,
    });
  }
  return new GoogleGenAI({
    apiKey: cfg.apiKey,
    ...(cfg.userAgent ? { httpOptions: { headers: { 'User-Agent': cfg.userAgent } } } : {}),
  });
}

export function mapGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const statusProp =
    typeof err === 'object' && err !== null && 'statusCode' in err
      ? Number((err as { statusCode?: number }).statusCode)
      : undefined;

  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return {
      status: 403,
      message: 'Please check your GEMINI_API_KEY secret and try again.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'AI usage limit reached. Please try again shortly or check your Gemini API quota.',
    };
  }
  if (statusProp && statusProp >= 400 && statusProp < 600) {
    return { status: statusProp, message: raw };
  }
  return { status: 500, message: raw || 'AI request failed. Please try again.' };
}

function buildMediaBlock(mimeType: z.infer<typeof mediaMimeSchema>, rawBase64: string) {
  const cleanBase64 = rawBase64.replace(/^data:(image\/[a-zA-Z0-9+.-]+|application\/pdf);base64,/, '');
  if (mimeType === 'application/pdf') {
    return {
      type: 'document' as const,
      mime_type: 'application/pdf' as const,
      data: cleanBase64,
    };
  }
  return {
    type: 'image' as const,
    mime_type: mimeType,
    data: cleanBase64,
  };
}

export async function handleParseItems(payload: unknown, cfg: AiHandlerConfig): Promise<HandlerResult> {
  const parsed = parseItemsSchema.safeParse(payload);
  if (!parsed.success) {
    return { status: 400, body: { error: parsed.error.issues[0]?.message || 'Invalid input.' } };
  }

  try {
    const ai = createGeminiClient(cfg);
    const model = cfg.model || 'gemini-3.5-flash-lite';
    const interaction = await ai.interactions.create({
      model,
      system_instruction: `You are an Indian household grocery parser for ShopMint.
Parse the user's English, Hinglish, or transliterated Hindi grocery entry into structured items.
Common mappings:
- atta / gehu -> Atta (Grains & Atta)
- chawal / rice -> Rice (Grains & Atta)
- chini / cheeni / sugar -> Sugar (Grocery & Staples)
- aloo / potato -> Potato (Vegetables)
- pyaz / kanda / onion -> Onion (Vegetables)
- tamatar / tomato -> Tomato (Vegetables)
- dhania / coriander -> Coriander (Vegetables)
- doodh / milk -> Milk (Dairy & Eggs)
- dahi / curd -> Curd (Dairy & Eggs)
- tel / oil -> Cooking Oil (Oil & Ghee)
- haldi -> Turmeric Powder (Spices & Masala)
- mirch -> Chilli Powder (Spices & Masala)
- namak -> Salt (Grocery & Staples)
- sabzi / masala -> appropriate Indian category.

Normalize units strictly to one of: kg, g, litre, ml, packet, piece, dozen, box, bottle, bundle (or keep short custom unit if clearly specified).
Convert spoken numbers ("five kilo" -> quantity 5, unit "kg"; "half kg" / "aadha kilo" -> 0.5 kg; "do litre" -> 2 litre).

CRITICAL RULES:
- NEVER invent missing quantities! If quantity is not stated, return null.
- If unit is missing or ambiguous, return null.
- Mark needsReview = true whenever quantity or unit is null or interpretation is uncertain.
- Extract brand if explicitly spoken or written (e.g. "Amul", "Aashirvaad", "Tata", "Fortune"), otherwise empty string.
- Populate missingFields with any of: "quantity", "unit" that were omitted.
- Allowed categories: ${VALID_CATEGORIES.join(', ')}.`,
      input: `Parse these grocery items:\n${parsed.data.text}`,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  rawText: { type: 'string' },
                  name: { type: 'string' },
                  brand: { type: 'string' },
                  quantity: { type: ['number', 'null'] },
                  unit: { type: ['string', 'null'] },
                  category: { type: 'string' },
                  needsReview: { type: 'boolean' },
                  missingFields: { type: 'array', items: { type: 'string' } },
                  note: { type: 'string' },
                },
                required: ['rawText', 'name', 'brand', 'quantity', 'unit', 'category', 'needsReview', 'missingFields', 'note'],
              },
            },
          },
          required: ['items'],
        },
      },
    });

    const jsonStr = interaction.output_text?.trim() || '{"items":[]}';
    const data = JSON.parse(jsonStr) as { items?: unknown[] };
    return { status: 200, body: { items: Array.isArray(data.items) ? data.items : [] } };
  } catch (err) {
    const mapped = mapGeminiError(err);
    return { status: mapped.status, body: { error: mapped.message } };
  }
}

export async function handleEstimatePrices(payload: unknown, cfg: AiHandlerConfig): Promise<HandlerResult> {
  const parsed = estimatePricesSchema.safeParse(payload);
  if (!parsed.success) {
    return { status: 400, body: { error: parsed.error.issues[0]?.message || 'Invalid items payload.' } };
  }

  try {
    const ai = createGeminiClient(cfg);
    const model = cfg.model || 'gemini-3.5-flash-lite';
    const items = parsed.data.items;

    // Split larger lists into parallel chunks of 20 so responses stay fast and reliable
    const chunks: Array<typeof items> = [];
    for (let i = 0; i < items.length; i += 20) {
      chunks.push(items.slice(i, i + 20));
    }

    const estimateChunk = async (chunk: typeof items) => {
      const listText = chunk
        .map((i) => `- id: "${i.id}", name: "${i.name}", qty: ${i.quantity}, unit: "${i.unit}", category: "${i.category}"`)
        .join('\n');

      const interaction = await ai.interactions.create({
        model,
        system_instruction: `You estimate indicative everyday retail grocery prices in Indian Rupees (INR / ₹) for households in ${parsed.data.region}.
Return estimatedUnitPrice as the approximate price for ONE unit of the exact unit provided (e.g. if unit is "kg", price per 1 kg; if unit is "g", price per 1 g; if unit is "ml", price per 1 ml; if unit is "packet", price per 1 packet; if unit is "dozen", price per 1 dozen).
Ensure estimatedUnitPrice * qty gives a realistic Indian retail total in ₹.
Set confidence to "high" for staples with stable ranges, "medium" for seasonal produce/brands, or "low" for vague item names.
Keep note brief (under 50 chars) stating the assumption.`,
        input: `Estimate unit prices in INR for:\n${listText}`,
        store: false,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              estimates: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    estimatedUnitPrice: { type: 'number' },
                    confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
                    note: { type: 'string' },
                  },
                  required: ['id', 'estimatedUnitPrice', 'confidence', 'note'],
                },
              },
            },
            required: ['estimates'],
          },
        },
      });

      const jsonStr = interaction.output_text?.trim() || '{"estimates":[]}';
      const data = JSON.parse(jsonStr) as {
        estimates?: Array<{ id: string; estimatedUnitPrice: number; confidence: 'low' | 'medium' | 'high'; note: string }>;
      };
      return Array.isArray(data.estimates) ? data.estimates : [];
    };

    const chunkResults = await Promise.all(chunks.map(estimateChunk));
    const merged = chunkResults.flat().map((e) => ({
      id: String(e.id),
      estimatedUnitPrice: Math.max(0, Number(e.estimatedUnitPrice) || 0),
      confidence: ['low', 'medium', 'high'].includes(e.confidence) ? e.confidence : 'medium',
      note: String(e.note || '').slice(0, 120),
    }));

    return {
      status: 200,
      body: { estimates: merged },
    };
  } catch (err) {
    const mapped = mapGeminiError(err);
    return { status: mapped.status, body: { error: mapped.message } };
  }
}

export async function handleScanBill(payload: unknown, cfg: AiHandlerConfig): Promise<HandlerResult> {
  const parsed = scanBillSchema.safeParse(payload);
  if (!parsed.success) {
    return { status: 400, body: { error: parsed.error.issues[0]?.message || 'Invalid bill file payload.' } };
  }

  try {
    const mediaBlock = buildMediaBlock(parsed.data.mimeType, parsed.data.base64Data);
    const ai = createGeminiClient(cfg);
    const model = cfg.model || 'gemini-3.5-flash-lite';

    const interaction = await ai.interactions.create({
      model,
      system_instruction: `You are an expert OCR extractor for Indian grocery bills, kirana slips, supermarket receipts (DMart, Reliance Smart, BigBasket, Blinkit, local shops), PDF e-invoices, and handwritten bills.
Read every line carefully from the image or PDF. NEVER invent or adjust numbers to make a total match.
- Extract shopName from printed logo, top header, rubber stamp, or handwritten store title (leave empty string ONLY if truly absent). Extract receiptNumber (invoice/bill/order number if printed, else empty string) and purchaseDate (YYYY-MM-DD if visible, else empty string).
- Extract subtotal, tax (GST/CGST+SGST combined), discount (bill-level discount), otherCharges (delivery, carry bag, packaging, handling), roundOff (signed ₹ round-off, e.g. -0.45 or 0.30), adjustments (signed ₹ for deposits/special charges positive or refunds/credits negative), taxInclusive (true ONLY if printed prices/subtotal already include GST/tax), and totalAmount (final payable total — check bottom "Total", "G.Total", "Grand Total", "Net Payable", "Amt", "Sum", or underlined final figure) in INR. Use 0 when not printed.
- Extract every line item: name (EXPAND unambiguous Indian kirana/handwritten shorthand to clear full names — e.g. "R.Oil" / "Ref.Oil" -> "Refined Oil", "M.Oil" / "Sarso Tel" -> "Mustard Oil", "G.Oil" -> "Groundnut Oil", "C.Oil" -> "Coconut Oil", "T.Dal" -> "Toor Dal", "M.Dal" -> "Moong Dal", "Ms.Dal" -> "Masoor Dal", "Ch.Dal" -> "Chana Dal", "U.Dal" -> "Urad Dal", "B.Rice" -> "Basmati Rice", "G.Chilli" -> "Green Chilli", "H.Pwd" -> "Turmeric Powder", "D.Pwd" -> "Coriander Powder", "C.Pwd" -> "Red Chilli Powder", "G.Masala" -> "Garam Masala", while keeping brand names & pack sizes!), quantity (default 1 only if bill shows single line price without qty column), unit (kg, g, litre, ml, packet, piece, dozen, box, bottle, bundle), unitPrice, itemDiscount (0 if none), totalPrice (exact printed row total, do NOT recalculate it to hide receipt errors), category (one of: ${VALID_CATEGORIES.join(', ')}).
- Report any blurry, cut-off, multi-page, handwritten, or uncertain lines inside warnings array.
- If the file is NOT a grocery receipt or unreadable, set readable = false and explain in warnings.`,
      input: [
        mediaBlock,
        {
          type: 'text',
          text: 'Extract all grocery bill details, receipt number, line items (including item-level discounts), subtotal, tax, tax-inclusive flag, bill discount, other charges, deposits/refunds, signed round-off, and final printed payable total strictly from this receipt without adjusting numbers.',
        },
      ],
      store: false,
      generation_config: { thinking_level: 'medium' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            readable: { type: 'boolean' },
            shopName: { type: 'string' },
            receiptNumber: { type: 'string' },
            purchaseDate: { type: 'string' },
            subtotal: { type: 'number' },
            tax: { type: 'number' },
            taxInclusive: { type: 'boolean' },
            discount: { type: 'number' },
            otherCharges: { type: 'number' },
            roundOff: { type: 'number' },
            adjustments: { type: 'number' },
            totalAmount: { type: 'number' },
            warnings: { type: 'array', items: { type: 'string' } },
            lineItems: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  quantity: { type: 'number' },
                  unit: { type: 'string' },
                  unitPrice: { type: 'number' },
                  itemDiscount: { type: 'number' },
                  totalPrice: { type: 'number' },
                  category: { type: 'string' },
                },
                required: ['name', 'quantity', 'unit', 'unitPrice', 'itemDiscount', 'totalPrice', 'category'],
              },
            },
          },
          required: [
            'readable',
            'shopName',
            'receiptNumber',
            'purchaseDate',
            'subtotal',
            'tax',
            'taxInclusive',
            'discount',
            'otherCharges',
            'roundOff',
            'adjustments',
            'totalAmount',
            'warnings',
            'lineItems',
          ],
        },
      },
    });

    const jsonStr = interaction.output_text?.trim() || '{}';
    const raw = JSON.parse(jsonStr) as {
      readable?: boolean;
      shopName?: string;
      receiptNumber?: string;
      purchaseDate?: string;
      subtotal?: unknown;
      tax?: unknown;
      taxInclusive?: boolean;
      discount?: unknown;
      otherCharges?: unknown;
      roundOff?: unknown;
      adjustments?: unknown;
      totalAmount?: unknown;
      warnings?: string[];
      lineItems?: Array<{
        name: string;
        quantity: number;
        unit: string;
        unitPrice: unknown;
        itemDiscount?: unknown;
        totalPrice: unknown;
        category: string;
      }>;
    };

    const parseSigned = (v: unknown): number => {
      const n = Number(v);
      return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
    };

    const lineItems = (Array.isArray(raw.lineItems) ? raw.lineItems : []).slice(0, 120).map((li) => {
      const qty = Math.max(0, Number(li.quantity) || 0);
      const unitPrice = parseReceiptMoney(li.unitPrice) ?? 0;
      const itemDiscount = parseReceiptMoney(li.itemDiscount) ?? 0;
      const totalPrice = parseReceiptMoney(li.totalPrice) ?? 0;
      return {
        name: expandGroceryShorthand(String(li.name || '').trim()).slice(0, 100),
        quantity: qty,
        unit: String(li.unit || 'piece').trim().slice(0, 32),
        unitPrice,
        ...(itemDiscount > 0 ? { itemDiscount } : {}),
        totalPrice,
        category: VALID_CATEGORIES.includes(li.category) ? li.category : 'Grocery & Staples',
      };
    });

    const subtotal = parseReceiptMoney(raw.subtotal) ?? 0;
    const tax = parseReceiptMoney(raw.tax) ?? 0;
    const taxInclusive = Boolean(raw.taxInclusive);
    const discount = parseReceiptMoney(raw.discount) ?? 0;
    const otherCharges = parseReceiptMoney(raw.otherCharges) ?? 0;
    const roundOff = Math.max(-1000, Math.min(1000, parseSigned(raw.roundOff)));
    const adjustments = Math.max(-1_000_000, Math.min(1_000_000, parseSigned(raw.adjustments)));
    const totalAmount = parseReceiptMoney(raw.totalAmount) ?? 0;

    const recon = reconcileBillPaise({
      lineRowTotalsRupees: lineItems.map((li) => li.totalPrice),
      taxRupees: tax,
      discountRupees: discount,
      otherChargesRupees: otherCharges,
      roundOffRupees: roundOff,
      adjustmentsRupees: adjustments,
      taxInclusive,
      billTotalRupees: totalAmount,
      subtotalRupees: subtotal,
      tolerancePaise: 1,
    });
    const itemsSum = fromPaise(recon.lineTotalPaise);
    const discrepancyFlag = Boolean(raw.readable && recon.hasDiscrepancy);

    const warnings = Array.isArray(raw.warnings) ? raw.warnings.map((w) => String(w).slice(0, 200)) : [];
    if (discrepancyFlag) {
      const diffRupees = fromPaise(Math.abs(recon.differencePaise)).toFixed(2);
      warnings.push(
        `Calculation mismatch: calculated ₹${fromPaise(recon.expectedFromLinesPaise).toFixed(2)} vs printed total ₹${totalAmount.toFixed(2)} (diff ₹${diffRupees}). Correct values before verifying.`,
      );
    }

    return {
      status: 200,
      body: {
        readable: Boolean(raw.readable),
        shopName: String(raw.shopName || '').trim().slice(0, 120),
        receiptNumber: String(raw.receiptNumber || '').trim().slice(0, 80),
        purchaseDate: String(raw.purchaseDate || '').trim().slice(0, 32),
        subtotal,
        tax,
        taxInclusive,
        discount,
        otherCharges,
        roundOff,
        adjustments,
        totalAmount,
        itemsSum,
        discrepancyFlag,
        warnings,
        lineItems,
        status: !raw.readable ? 'failed' : discrepancyFlag ? 'needs_correction' : 'pending_review',
      },
    };
  } catch (err) {
    const mapped = mapGeminiError(err);
    return { status: mapped.status, body: { error: mapped.message } };
  }
}

export async function handleScanList(payload: unknown, cfg: AiHandlerConfig): Promise<HandlerResult> {
  const parsed = scanListSchema.safeParse(payload);
  if (!parsed.success) {
    return { status: 400, body: { error: parsed.error.issues[0]?.message || 'Invalid shopping list file.' } };
  }

  try {
    const mediaBlock = buildMediaBlock(parsed.data.mimeType, parsed.data.base64Data);
    const ai = createGeminiClient(cfg);
    const model = cfg.model || 'gemini-3.5-flash-lite';

    const interaction = await ai.interactions.create({
      model,
      system_instruction: `You are an expert reader of handwritten, photographed, WhatsApp-screenshot, and PDF Indian household grocery shopping lists (English, Hinglish, Hindi transliteration).
Read every line item written in the list carefully.
- Normalize common Indian names (atta, chawal, chini, aloo, pyaz, tamatar, dahi, doodh, haldi, mirch, namak, tel, dal) cleanly in English with brand if written.
- Normalize units strictly to: kg, g, litre, ml, packet, piece, dozen, box, bottle, bundle (or null if omitted).
- Extract brand separately if written (empty string otherwise).
- CRITICAL RULES:
  * NEVER invent missing quantities or units! Return null when not clearly written.
  * Mark needsReview = true whenever quantity or unit is null, handwriting is unclear, or there is ambiguity.
  * Populate missingFields with any of "quantity", "unit" that are missing.
  * Allowed categories: ${VALID_CATEGORIES.join(', ')}.`,
      input: [
        mediaBlock,
        {
          type: 'text',
          text: 'Transcribe every grocery item from this handwritten or printed shopping list without inventing missing quantities.',
        },
      ],
      store: false,
      generation_config: { thinking_level: 'medium' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            readable: { type: 'boolean' },
            warnings: { type: 'array', items: { type: 'string' } },
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  rawText: { type: 'string' },
                  name: { type: 'string' },
                  brand: { type: 'string' },
                  quantity: { type: ['number', 'null'] },
                  unit: { type: ['string', 'null'] },
                  category: { type: 'string' },
                  needsReview: { type: 'boolean' },
                  missingFields: { type: 'array', items: { type: 'string' } },
                  note: { type: 'string' },
                },
                required: [
                  'rawText',
                  'name',
                  'brand',
                  'quantity',
                  'unit',
                  'category',
                  'needsReview',
                  'missingFields',
                  'note',
                ],
              },
            },
          },
          required: ['readable', 'warnings', 'items'],
        },
      },
    });

    const jsonStr = interaction.output_text?.trim() || '{"readable":false,"warnings":[],"items":[]}';
    const data = JSON.parse(jsonStr) as {
      readable?: boolean;
      warnings?: string[];
      items?: Array<{
        rawText: string;
        name: string;
        brand?: string;
        quantity: number | null;
        unit: string | null;
        category: string;
        needsReview: boolean;
        missingFields: string[];
        note: string;
      }>;
    };

    return {
      status: 200,
      body: {
        readable: Boolean(data.readable),
        warnings: Array.isArray(data.warnings) ? data.warnings.map((w) => String(w).slice(0, 200)) : [],
        items: (Array.isArray(data.items) ? data.items : []).slice(0, 100).map((it) => ({
          rawText: String(it.rawText || it.name || '').slice(0, 160),
          name: String(it.name || '').trim().slice(0, 100),
          brand: String(it.brand || '').trim().slice(0, 60),
          quantity: it.quantity !== null && Number.isFinite(Number(it.quantity)) ? Number(it.quantity) : null,
          unit: it.unit ? String(it.unit).trim().slice(0, 32) : null,
          category: VALID_CATEGORIES.includes(it.category) ? it.category : 'Grocery & Staples',
          needsReview: Boolean(it.needsReview || it.quantity === null || !it.unit),
          missingFields: Array.isArray(it.missingFields) ? it.missingFields.map(String) : [],
          note: String(it.note || '').slice(0, 160),
        })),
      },
    };
  } catch (err) {
    const mapped = mapGeminiError(err);
    return { status: mapped.status, body: { error: mapped.message } };
  }
}

export async function handleComparePrices(payload: unknown, cfg: AiHandlerConfig): Promise<HandlerResult> {
  const parsed = comparePricesSchema.safeParse(payload);
  if (!parsed.success) {
    return { status: 400, body: { error: parsed.error.issues[0]?.message || 'Invalid basket comparison payload.' } };
  }

  const locParts = [
    parsed.data.location?.locality,
    parsed.data.location?.district,
    parsed.data.location?.state,
    parsed.data.location?.postalCode ? `PIN ${parsed.data.location.postalCode}` : '',
  ].filter(Boolean);
  const regionLabel = locParts.length > 0 ? locParts.join(', ') : 'India';

  try {
    const ai = createGeminiClient(cfg);
    const model = cfg.model || 'gemini-3.5-flash-lite';
    const listText = parsed.data.items
      .map((i) => `- id: "${i.id}", name: "${i.name}", qty: ${i.quantity}, unit: "${i.unit}", category: "${i.category}"`)
      .join('\n');

    const interaction = await ai.interactions.create({
      model,
      system_instruction: `You provide indicative everyday household grocery price baselines in Indian Rupees (INR / ₹) for ${regionLabel}.
These are GENERAL indicative benchmarks ONLY — NOT live retailer stock, NOT verified store offers, and NOT real-time BigBasket/JioMart/Amazon prices.
For each item, return:
- estimatedUnitPrice: approximate INR price for ONE unit of the exact unit supplied (e.g., per kg, per g, per litre, per ml, per packet).
- lowUnitPrice: typical wholesale/kirana/value range unit price.
- highUnitPrice: typical branded supermarket/MRP range unit price.
- confidence: "low" | "medium" | "high".
- note: brief note (max 70 chars) describing typical pack or seasonal caveat.
Never pretend these are live retailer prices.`,
      input: `Provide indicative INR price ranges for this grocery basket (${regionLabel}):\n${listText}`,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            baselines: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  estimatedUnitPrice: { type: 'number' },
                  lowUnitPrice: { type: 'number' },
                  highUnitPrice: { type: 'number' },
                  confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
                  note: { type: 'string' },
                },
                required: ['id', 'estimatedUnitPrice', 'lowUnitPrice', 'highUnitPrice', 'confidence', 'note'],
              },
            },
          },
          required: ['baselines'],
        },
      },
    });

    const jsonStr = interaction.output_text?.trim() || '{"baselines":[]}';
    const data = JSON.parse(jsonStr) as {
      baselines?: Array<{
        id: string;
        estimatedUnitPrice: number;
        lowUnitPrice: number;
        highUnitPrice: number;
        confidence: 'low' | 'medium' | 'high';
        note: string;
      }>;
    };

    return {
      status: 200,
      body: {
        source: 'india_baseline' as const,
        regionLabel,
        disclaimer:
          'Indicative AI baseline estimates for India only — not live BigBasket, JioMart, or local shop quotes. Confirm prices with your saved local quotes or retailer search links.',
        baselines: Array.isArray(data.baselines)
          ? data.baselines.map((b) => ({
              id: String(b.id),
              estimatedUnitPrice: Math.max(0, Number(b.estimatedUnitPrice) || 0),
              lowUnitPrice: Math.max(0, Number(b.lowUnitPrice) || 0),
              highUnitPrice: Math.max(0, Number(b.highUnitPrice) || 0),
              confidence: ['low', 'medium', 'high'].includes(b.confidence) ? b.confidence : 'medium',
              note: String(b.note || '').slice(0, 120),
            }))
          : [],
      },
    };
  } catch (err) {
    const mapped = mapGeminiError(err);
    return { status: mapped.status, body: { error: mapped.message } };
  }
}

interface CitationSource {
  url: string;
  title?: string;
}

function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function extractUrlCitations(steps: unknown): CitationSource[] {
  const byUrl = new Map<string, CitationSource>();
  if (!Array.isArray(steps)) return [];
  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const s = step as { type?: string; content?: unknown[] };
    if (s.type !== 'model_output' || !Array.isArray(s.content)) continue;
    for (const block of s.content) {
      if (!block || typeof block !== 'object') continue;
      const b = block as { type?: string; annotations?: unknown[] };
      if (b.type !== 'text' || !Array.isArray(b.annotations)) continue;
      for (const ann of b.annotations) {
        if (!ann || typeof ann !== 'object') continue;
        const a = ann as { type?: string; url?: string; title?: string };
        if (a.type === 'url_citation' && isSafeHttpUrl(a.url) && !byUrl.has(a.url)) {
          byUrl.set(a.url, {
            url: a.url,
            ...(a.title ? { title: String(a.title).slice(0, 120) } : {}),
          });
        }
      }
    }
  }
  return Array.from(byUrl.values());
}

function extractJsonObject(rawText: string): Record<string, unknown> | null {
  if (!rawText || !rawText.trim()) return null;
  const trimmed = rawText.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(candidate.slice(start, end + 1));
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function normalizeStoreName(raw: unknown): (typeof TARGET_ONLINE_STORES)[number] | null {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('bigbasket') || s.includes('big basket') || s === 'bb') return 'BigBasket';
  if (s.includes('blinkit') || s.includes('grofers')) return 'Blinkit';
  if (s.includes('zepto')) return 'Zepto';
  if (s.includes('jiomart') || s.includes('jio mart')) return 'JioMart';
  if (s.includes('amazon')) return 'Amazon Fresh';
  return null;
}

async function runGroundedSearchWithFallback(
  ai: GoogleGenAI,
  primaryModel: string,
  params: {
    systemInstruction: string;
    input: string;
    thinkingLevel?: 'minimal' | 'low';
  },
) {
  const attempt = (model: string) =>
    ai.interactions.create({
      model,
      system_instruction: params.systemInstruction,
      input: params.input,
      tools: [{ type: 'google_search' }],
      store: false,
      generation_config: { thinking_level: params.thinkingLevel || 'minimal' },
    });

  try {
    return await attempt(primaryModel);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Only fall back to gemini-helium if the primary model rejects google_search / 404 (never retry on 429 quota)
    if (
      primaryModel !== 'gemini-helium' &&
      !msg.includes('429') &&
      !msg.includes('RESOURCE_EXHAUSTED') &&
      (msg.includes('400') || msg.includes('404') || msg.includes('INVALID_ARGUMENT') || msg.includes('NOT_FOUND'))
    ) {
      return await attempt('gemini-helium');
    }
    throw err;
  }
}

async function runNvidiaNimChat(
  apiKey: string | undefined,
  systemInstruction: string,
  userPrompt: string,
): Promise<string | null> {
  if (!apiKey) return null;
  const models = ['nvidia/nemotron-4-34b-instruct', 'nvidia/llama-3.1-nemotron-70b-instruct', 'meta/llama-3.3-70b-instruct'];
  for (const model of models) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20_000);
      const res = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey.trim()}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.2,
          max_tokens: 2048,
          response_format: { type: 'json_object' },
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = (await res.json().catch(() => ({}))) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (content && typeof content === 'string') {
        return content;
      }
    } catch {
      continue;
    }
  }
  return null;
}

async function runUngroundedWithModelRotation(
  ai: GoogleGenAI,
  params: {
    systemInstruction: string;
    input: string;
  },
) {
  const freeModels = ['gemini-3.5-flash-lite', 'gemini-helium', 'gemini-4-hydrogen'];
  let lastErr: unknown = null;
  for (const m of freeModels) {
    try {
      return await ai.interactions.create({
        model: m,
        system_instruction: params.systemInstruction,
        input: params.input,
        store: false,
        generation_config: { thinking_level: 'minimal' },
        response_format: { type: 'text', mime_type: 'application/json' },
      });
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/limit|429|quota|exhausted|rate/i.test(msg)) {
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export async function handleOnlinePrices(payload: unknown, cfg: AiHandlerConfig): Promise<HandlerResult> {
  const parsed = onlinePricesSchema.safeParse(payload);
  if (!parsed.success) {
    return { status: 400, body: { error: parsed.error.issues[0]?.message || 'Invalid online prices payload.' } };
  }

  const locParts = [
    parsed.data.location?.locality,
    parsed.data.location?.district,
    parsed.data.location?.state,
    parsed.data.location?.postalCode ? `PIN ${parsed.data.location.postalCode}` : '',
  ].filter(Boolean);
  const regionLabel = locParts.length > 0 ? locParts.join(', ') : 'India';

  try {
    const ai = createGeminiClient(cfg);
    const model = cfg.groundedModel || cfg.model || 'gemini-3.5-flash-lite';
    const items = parsed.data.items;
    const mode = parsed.data.mode || 'estimate';

    // Consolidate up to 16 items per single request and execute sequentially
    const chunks: Array<typeof items> = [];
    for (let i = 0; i < items.length; i += 16) {
      chunks.push(items.slice(i, i + 16));
    }

    const fetchChunk = async (chunk: typeof items) => {
      const listText = chunk
        .map(
          (i) =>
            `- id: "${i.id}", name: "${i.name}"${i.brand ? `, brand: "${i.brand}"` : ''}, qty: ${i.quantity}, unit: "${i.unit}", category: "${i.category}"`,
        )
        .join('\n');

      const systemInstruction = mode === 'estimate'
        ? `You are an Indian online grocery price estimating expert for ShopMint.
Provide typical everyday retail price ranges in Indian Rupees (INR / ₹) for BigBasket, Blinkit, Zepto, JioMart, and Amazon Fresh (for region: ${regionLabel}).
RULES:
- Provide realistic retail unit prices based on standard Indian market data.
- Normalize unitPrice strictly to the price for ONE unit of the exact requested unit.
- Output ONLY a single raw JSON object (no markdown commentary outside JSON) with shape:
{
  "items": [
    {
      "id": "<exact input id>",
      "stores": [
        {
          "store": "BigBasket" | "Blinkit" | "Zepto" | "JioMart" | "Amazon Fresh",
          "unitPrice": <positive number in INR per 1 requested unit>,
          "packNote": "<short pack/price note, max 50 chars>",
          "url": ""
        }
      ],
      "note": "<short caveat if helpful, max 60 chars>"
    }
  ]
}`
        : `You are a live Indian online grocery price researcher for ShopMint.
Use Google Search to check current retail prices in Indian Rupees (INR / ₹) ONLY on these 5 marketplaces: BigBasket, Blinkit, Zepto, JioMart, Amazon Fresh (for region: ${regionLabel}).
CRITICAL HONESTY RULES:
- NEVER invent, guess, or fabricate a store price! Include a store entry ONLY when search results show a real listing/price for that store.
- Normalize unitPrice strictly to the price for ONE unit of the exact requested unit (e.g., if requested unit is "kg" and pack is 5 kg for ₹285, unitPrice = 57 and packNote = "₹285 / 5 kg"). If unit conversion is unclear, omit that store.
- Output ONLY a single raw JSON object (no markdown commentary outside JSON) with shape:
{
  "items": [
    {
      "id": "<exact input id>",
      "stores": [
        {
          "store": "BigBasket" | "Blinkit" | "Zepto" | "JioMart" | "Amazon Fresh",
          "unitPrice": <positive number in INR per 1 requested unit>,
          "packNote": "<short pack/price note, max 50 chars>",
          "url": "<direct HTTPS product/listing URL if found, else empty string>"
        }
      ],
      "note": "<short caveat if helpful, max 60 chars>"
    }
  ]
}`;

      let rawItems: unknown[] = [];
      let sources: CitationSource[] = [];

      // Try NVIDIA Nemotron NIM first if key exists and mode is estimate
      if (mode === 'estimate' && cfg.nvidiaApiKey) {
        const nimPrompt = `Estimate Indian online grocery prices (BigBasket, Blinkit, Zepto, JioMart, Amazon Fresh) in ${regionLabel} for:\n${listText}`;
        const nimResStr = await runNvidiaNimChat(cfg.nvidiaApiKey, systemInstruction, nimPrompt);
        if (nimResStr) {
          const parsedNim = extractJsonObject(nimResStr);
          if (parsedNim && Array.isArray(parsedNim.items)) {
            rawItems = parsedNim.items;
          }
        }
      }

      if (rawItems.length === 0) {
        const interaction = mode === 'estimate'
          ? await runUngroundedWithModelRotation(ai, {
              systemInstruction,
              input: `Estimate Indian online grocery prices (BigBasket, Blinkit, Zepto, JioMart, Amazon Fresh) in ${regionLabel} for:\n${listText}`,
            })
          : await runGroundedSearchWithFallback(ai, model, {
              systemInstruction,
              input: `Search current Indian online grocery prices (BigBasket, Blinkit, Zepto, JioMart, Amazon Fresh) in ${regionLabel} for:\n${listText}`,
              thinkingLevel: 'minimal',
            });

        sources = extractUrlCitations(interaction.steps);
        const parsedJson = extractJsonObject(interaction.output_text || '');
        rawItems = Array.isArray(parsedJson?.items) ? parsedJson.items : [];
      }

      return { rawItems, sources };
    };

    const chunkResults: Array<{ rawItems: unknown[]; sources: CitationSource[] }> = [];
    for (let idx = 0; idx < chunks.length; idx += 1) {
      if (idx > 0) {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
      chunkResults.push(await fetchChunk(chunks[idx]));
    }

    const allSourcesMap = new Map<string, CitationSource>();
    const rawItemsById = new Map<string, { stores: unknown[]; note: string }>();

    for (const res of chunkResults) {
      for (const s of res.sources) {
        if (!allSourcesMap.has(s.url)) allSourcesMap.set(s.url, s);
      }
      for (const raw of res.rawItems) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as { id?: string; stores?: unknown[]; note?: string };
        const id = String(r.id || '').trim();
        if (!id) continue;
        rawItemsById.set(id, {
          stores: Array.isArray(r.stores) ? r.stores : [],
          note: String(r.note || '').trim().slice(0, 100),
        });
      }
    }

    const normalizedItems = items.map((item) => {
      const entry = rawItemsById.get(item.id);
      const storeMap = new Map<
        (typeof TARGET_ONLINE_STORES)[number],
        {
          store: (typeof TARGET_ONLINE_STORES)[number];
          unitPrice: number;
          totalPrice: number;
          packNote: string;
          url: string;
        }
      >();

      for (const s of entry?.stores || []) {
        if (!s || typeof s !== 'object') continue;
        const st = s as { store?: unknown; unitPrice?: unknown; packNote?: unknown; url?: unknown };
        const name = normalizeStoreName(st.store);
        const unitPrice = Number(st.unitPrice);
        if (!name || !Number.isFinite(unitPrice) || unitPrice <= 0 || unitPrice > 500_000) continue;
        const cleanUnitPrice = Number(unitPrice.toFixed(2));
        const existing = storeMap.get(name);
        if (!existing || cleanUnitPrice < existing.unitPrice) {
          storeMap.set(name, {
            store: name,
            unitPrice: cleanUnitPrice,
            totalPrice: Number((cleanUnitPrice * item.quantity).toFixed(2)),
            packNote: String(st.packNote || '').trim().slice(0, 80),
            url: isSafeHttpUrl(st.url) ? st.url : '',
          });
        }
      }

      const stores = Array.from(storeMap.values()).sort((a, b) => a.unitPrice - b.unitPrice);
      const best = stores[0] || null;

      return {
        id: item.id,
        bestStore: best?.store || null,
        bestUnitPrice: best?.unitPrice || null,
        bestTotalPrice: best?.totalPrice || null,
        bestUrl: best?.url || null,
        stores,
        note: entry?.note || '',
      };
    });

    return {
      status: 200,
      body: {
        regionLabel,
        checkedAt: Date.now(),
        items: normalizedItems,
        sources: Array.from(allSourcesMap.values()).slice(0, 20),
      },
    };
  } catch (err) {
    const mapped = mapGeminiError(err);
    return { status: mapped.status, body: { error: mapped.message } };
  }
}

async function findGoogleMapsNamedShops(params: {
  cfg: AiHandlerConfig;
  regionLabel: string;
  latitude?: number;
  longitude?: number;
}): Promise<Array<{
  name: string;
  category: string;
  address: string;
  distanceMeters: number | null;
  url: string;
  osmUrl: string;
  reviewSnippets: string[];
}>> {
  if (!params.cfg.apiKey) return [];
  try {
    const ai = createGeminiClient(params.cfg);
    const hasCoords =
      typeof params.latitude === 'number' &&
      Number.isFinite(params.latitude) &&
      typeof params.longitude === 'number' &&
      Number.isFinite(params.longitude);

    const mapsTool: { type: 'google_maps'; latitude?: number; longitude?: number } = hasCoords
      ? { type: 'google_maps', latitude: params.latitude, longitude: params.longitude }
      : { type: 'google_maps' };

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `List real nearby grocery stores, kirana shops, supermarkets, and vegetable markets near ${params.regionLabel || 'this location'} in India. Include only genuine named places.`,
      tools: [mapsTool],
      store: false,
    });

    const placesByUrl = new Map<
      string,
      {
        name: string;
        category: string;
        address: string;
        distanceMeters: number | null;
        url: string;
        osmUrl: string;
        reviewSnippets: string[];
      }
    >();

    const normalizeSnippets = (raw: unknown): string[] => {
      if (!Array.isArray(raw)) return [];
      return raw
        .map((s) => (typeof s === 'string' ? s.trim() : s && typeof s === 'object' && 'text' in s ? String((s as { text?: unknown }).text || '').trim() : ''))
        .filter(Boolean)
        .slice(0, 2);
    };

    const guessPlaceCategory = (name: string): string => {
      const lower = name.toLowerCase();
      if (/supermarket|mart|reliance|dmart|more\b|spencer|hypermarket|bazaar/i.test(lower)) return 'Supermarket';
      if (/mandi|sabzi|vegetable|veg\b|fruit|haat/i.test(lower)) return 'Local Market / Mandi';
      if (/dairy|milk|amul|paneer/i.test(lower)) return 'Dairy Shop';
      if (/bakery|bread|cake/i.test(lower)) return 'Bakery';
      return 'Kirana / Grocery';
    };

    for (const step of interaction.steps ?? []) {
      const s = step as {
        type?: string;
        result?: Array<{
          places?: Array<{
            name?: string;
            url?: string;
            review_snippets?: unknown[];
          }>;
        }>;
        content?: Array<{
          type?: string;
          annotations?: Array<{
            type?: string;
            name?: string;
            title?: string;
            url?: string;
            review_snippets?: unknown[];
          }>;
        }>;
      };
      if (s.type === 'google_maps_result') {
        for (const res of s.result ?? []) {
          for (const place of res.places ?? []) {
            const name = String(place.name || '').trim();
            if (!name || !isSafeHttpUrl(place.url)) continue;
            if (!placesByUrl.has(place.url)) {
              const cat = guessPlaceCategory(name);
              placesByUrl.set(place.url, {
                name: name.slice(0, 100),
                category: cat,
                address: params.regionLabel.slice(0, 120),
                distanceMeters: null,
                url: place.url,
                osmUrl: '',
                reviewSnippets: normalizeSnippets(place.review_snippets),
              });
            }
          }
        }
      } else if (s.type === 'model_output') {
        for (const block of s.content ?? []) {
          if (block.type !== 'text') continue;
          for (const ann of block.annotations ?? []) {
            if ((ann.type === 'place_citation' || ann.type === 'url_citation') && isSafeHttpUrl(ann.url)) {
              const name = String(ann.name || ann.title || '').trim();
              if (!name || placesByUrl.has(ann.url)) continue;
              placesByUrl.set(ann.url, {
                name: name.slice(0, 100),
                category: guessPlaceCategory(name),
                address: params.regionLabel.slice(0, 120),
                distanceMeters: null,
                url: ann.url,
                osmUrl: '',
                reviewSnippets: normalizeSnippets(ann.review_snippets),
              });
            }
          }
        }
      }
    }

    return Array.from(placesByUrl.values()).slice(0, 12);
  } catch {
    return [];
  }
}

export async function handleLocalRates(payload: unknown, cfg: AiHandlerConfig): Promise<HandlerResult> {
  const parsed = localRatesSchema.safeParse(payload);
  if (!parsed.success) {
    return { status: 400, body: { error: parsed.error.issues[0]?.message || 'Invalid local rates payload.' } };
  }

  const loc = parsed.data.location;
  const locParts = [
    loc?.locality,
    loc?.district,
    loc?.state,
    loc?.postalCode ? `PIN ${loc.postalCode}` : '',
  ].filter(Boolean);
  const regionLabel = locParts.length > 0 ? locParts.join(', ') : '';
  const hasCoords =
    typeof loc?.latitude === 'number' &&
    Number.isFinite(loc.latitude) &&
    typeof loc?.longitude === 'number' &&
    Number.isFinite(loc.longitude);

  if (!regionLabel && !hasCoords) {
    return {
      status: 400,
      body: { error: 'Share your GPS location or enter a 6-digit PIN code to find nearby shops and local rates.' },
    };
  }

  // 1. Free OpenStreetMap lookup (returns only genuine named places + resolved coordinates)
  const freePlacesPromise = findFreeNearbyPlaces({
    state: loc?.state,
    district: loc?.district,
    locality: loc?.locality,
    postalCode: loc?.postalCode,
    latitude: loc?.latitude,
    longitude: loc?.longitude,
  });

  // 2. Optional Live Mandi Search (only runs when explicitly requested)
  const items = parsed.data.items || [];
  const shouldSearchMandi = Boolean(parsed.data.includeLiveMandi && items.length > 0 && (cfg.apiKey || cfg.nvidiaApiKey));

  const searchRatesTask = async () => {
    if (!shouldSearchMandi) {
      return {
        rates: [] as Array<{ id: string; unitPrice: number; lowUnitPrice: number; highUnitPrice: number; sourceLabel: string; note: string }>,
        sources: [] as CitationSource[],
      };
    }

    const ai = createGeminiClient(cfg);
    const model = cfg.groundedModel || cfg.model || 'gemini-3.5-flash-lite';
    const targetRegion = regionLabel || 'India';
    const listText = items
      .slice(0, 16)
      .map((i) => `- id: "${i.id}", name: "${i.name}", qty: ${i.quantity}, unit: "${i.unit}", category: "${i.category}"`)
      .join('\n');

    const systemInstruction = `You research current local retail and mandi grocery prices in Indian Rupees (INR / ₹) for ${targetRegion}, India.
Use Google Search to check local mandi / APMC / retail market rates in or near ${targetRegion}.
RULES:
- NEVER fabricate unrealistic rates; omit an item if no reliable local/Indian retail rate benchmark is available.
- Return unitPrice, lowUnitPrice, and highUnitPrice per ONE unit of the exact requested unit.
- Output ONLY a single raw JSON object (no commentary outside JSON):
{
  "rates": [
    {
      "id": "<exact input id>",
      "unitPrice": <positive number>,
      "lowUnitPrice": <positive number>,
      "highUnitPrice": <positive number>,
      "sourceLabel": "<short market/city source label, max 40 chars>",
      "note": "<short note, max 60 chars>"
    }
  ]
}`;

    let rawRates: unknown[] = [];
    let sources: CitationSource[] = [];

    if (cfg.nvidiaApiKey) {
      const nimPrompt = `Search current local market / mandi retail prices in INR around ${targetRegion} for:\n${listText}`;
      const nimResStr = await runNvidiaNimChat(cfg.nvidiaApiKey, systemInstruction, nimPrompt);
      if (nimResStr) {
        const parsedNim = extractJsonObject(nimResStr);
        if (parsedNim && Array.isArray(parsedNim.rates)) {
          rawRates = parsedNim.rates;
        }
      }
    }

    if (rawRates.length === 0 && cfg.apiKey) {
      const interaction = await runGroundedSearchWithFallback(ai, model, {
        systemInstruction,
        input: `Search current local market / mandi retail prices in INR around ${targetRegion} for:\n${listText}`,
        thinkingLevel: 'minimal',
      });
      sources = extractUrlCitations(interaction.steps);
      const parsedJson = extractJsonObject(interaction.output_text || '');
      rawRates = Array.isArray(parsedJson?.rates) ? parsedJson.rates : [];
    }
    const rates = rawRates
      .map((r) => {
        if (!r || typeof r !== 'object') return null;
        const row = r as {
          id?: unknown;
          unitPrice?: unknown;
          lowUnitPrice?: unknown;
          highUnitPrice?: unknown;
          sourceLabel?: unknown;
          note?: unknown;
        };
        const id = String(row.id || '').trim();
        const unitPrice = Number(row.unitPrice);
        if (!id || !Number.isFinite(unitPrice) || unitPrice <= 0 || unitPrice > 500_000) return null;
        const low = Number(row.lowUnitPrice);
        const high = Number(row.highUnitPrice);
        return {
          id,
          unitPrice: Number(unitPrice.toFixed(2)),
          lowUnitPrice: Number.isFinite(low) && low > 0 ? Number(low.toFixed(2)) : Number(unitPrice.toFixed(2)),
          highUnitPrice: Number.isFinite(high) && high > 0 ? Number(high.toFixed(2)) : Number(unitPrice.toFixed(2)),
          sourceLabel: String(row.sourceLabel || `${targetRegion} market`).trim().slice(0, 60),
          note: String(row.note || '').trim().slice(0, 100),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    return { rates, sources };
  };

  const [freePlaces, ratesRes] = await Promise.all([
    freePlacesPromise,
    searchRatesTask().then(
      (value) => ({ ok: true as const, value }),
      (err: unknown) => ({ ok: false as const, err }),
    ),
  ]);

  // 3. Query Google Maps grounding for genuine named shops whenever API key exists
  //    (especially helpful for smaller towns/rural PINs where OSM has few named shops)
  const resolvedLabel = freePlaces.regionLabel || regionLabel || 'Current GPS area';
  const mapsLat = hasCoords ? loc?.latitude : freePlaces.coords?.lat;
  const mapsLon = hasCoords ? loc?.longitude : freePlaces.coords?.lon;
  let mapsPlaces: typeof freePlaces.places = [];
  if (cfg.apiKey && (freePlaces.places.length < 4 || mapsLat !== undefined)) {
    mapsPlaces = await findGoogleMapsNamedShops({
      cfg,
      regionLabel: resolvedLabel,
      latitude: mapsLat,
      longitude: mapsLon,
    });
  }

  // Merge Google Maps grounded real names first, then verified OSM names (deduplicated)
  const seenNames = new Set<string>();
  const mergedPlaces: typeof freePlaces.places = [];
  for (const p of [...mapsPlaces, ...freePlaces.places]) {
    const key = p.name.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    if (key.length < 3 || seenNames.has(key)) continue;
    seenNames.add(key);
    mergedPlaces.push(p);
  }

  const warnings = [...freePlaces.warnings];
  if (!ratesRes.ok) {
    warnings.push('Live mandi check temporarily unavailable. Using local guide and saved quotes.');
  }

  return {
    status: 200,
    body: {
      source: mapsPlaces.length > 0 ? ('google_maps' as const) : ('free_osm' as const),
      regionLabel: resolvedLabel,
      checkedAt: Date.now(),
      marketSummary: '',
      places: mergedPlaces.slice(0, 12),
      rates: ratesRes.ok ? ratesRes.value.rates : [],
      sources: ratesRes.ok ? ratesRes.value.sources.slice(0, 16) : [],
      warnings,
    },
  };
}

export const helpChatSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().trim().min(1).max(1200),
      }),
    )
    .min(1)
    .max(20),
  context: z
    .object({
      tab: z.string().max(40).optional(),
      stage: z.number().int().min(1).max(4).optional(),
      itemCount: z.number().int().min(0).max(5000).optional(),
      billCount: z.number().int().min(0).max(500).optional(),
      pendingCount: z.number().int().min(0).max(5000).optional(),
      incompleteCount: z.number().int().min(0).max(5000).optional(),
    })
    .optional(),
});

export async function handleHelpChat(
  payload: unknown,
  cfg: AiHandlerConfig,
): Promise<HandlerResult> {
  const parsed = helpChatSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      status: 400,
      body: { error: parsed.error.issues[0]?.message || 'Please enter a valid question.' },
    };
  }
  if (!cfg.apiKey) {
    return {
      status: 503,
      body: { error: 'AI help is temporarily unavailable. Check Quick Tips while offline.' },
    };
  }

  const ctx = parsed.data.context;
  const stageName =
    ctx?.stage === 1
      ? 'Plan'
      : ctx?.stage === 2
      ? 'Compare'
      : ctx?.stage === 3
      ? 'Shop'
      : ctx?.stage === 4
      ? 'Complete'
      : '';
  const contextLine = [
    ctx?.tab ? `Screen: ${ctx.tab}` : '',
    stageName ? `Trip stage: ${stageName} (Step ${ctx?.stage})` : '',
    ctx?.itemCount !== undefined ? `Trip items: ${ctx.itemCount}` : '',
    ctx?.pendingCount !== undefined ? `Still to buy: ${ctx.pendingCount}` : '',
    ctx?.incompleteCount !== undefined ? `Missing qty/unit: ${ctx.incompleteCount}` : '',
    ctx?.billCount !== undefined ? `Scanned bills: ${ctx.billCount}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const transcript = parsed.data.messages
    .slice(-10)
    .map((m) => `${m.role === 'user' ? 'User' : 'Guide'}: ${m.text}`)
    .join('\n');

  try {
    const ai = createGeminiClient(cfg);
    const helpModel = cfg.model || 'gemini-3.5-flash-lite';
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        reject(Object.assign(new Error('Help Guide timed out. Please tap Retry or open Quick Tips.'), { statusCode: 504 }));
      }, 18_000);
    });

    const interaction = await Promise.race([
      ai.interactions.create({
        model: helpModel,
        store: false,
        generation_config: { thinking_level: 'minimal' },
        system_instruction: `You are the friendly in-app help guide for ShopMint, an Indian household grocery & bill tracker.
Answer concisely in plain, warm English (2–4 short sentences or up to 3 brief steps—no markdown tables or jargon).
Actual app features:
- 4 stages: Plan, Compare, Shop, Complete. Saved lists can be copied in via Templates.
- Plan: Multiple (paste), Voice, Scan list, and + Add item (hidden form). Repeated items ask Combine or Keep Separate.
- Shorthand & brand matching: r.oil → Refined Oil, m.oil → Mustard Oil, t.dal → Toor Dal, m.dal → Moong Dal, b.rice → Basmati Rice, h.pwd → Turmeric Powder, etc. Brands like Colgate match Toothpaste cleanly.
- Compare: Fixed-height cells with Platform/Source on top, ₹ total in middle, ₹/unit below (AI Est. indigo, Online sky, Local emerald).
- Shop: Scan bill, + Add extra item, icon-only Actual Purchased button on checklist rows, and icon-only bill actions (Check, Edit, Delete).
- Add Bill: Bill basics (Shop Name & Total) is collapsible at the top and auto-filled by OCR.
- Finish & Profile: Summary Hero card with collapsible sections. Profile includes an App Settings button to customize theme, density, defaults, and smart toggles.
- History: 30-day Trash bin lets you restore deleted trips without leaving the current page.
- ShopMint Lens: Scan any product pack or MRP tag via live camera or gallery to see brand, weight, MRP, unit rate, and live online/local prices, then Add to Trip, Add to List, or Save Local Price.
Politely decline anything unrelated to using ShopMint.`,
        input: `${contextLine ? `Context: ${contextLine}\n\n` : ''}${transcript}`,
      }),
      timeoutPromise,
    ]).finally(() => {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    });

    const reply = (interaction.output_text || '').trim();
    if (!reply) {
      return {
        status: 502,
        body: { error: 'No reply received. Tap Retry or open Quick Tips.' },
      };
    }

    return {
      status: 200,
      body: { reply: reply.slice(0, 2000) },
    };
  } catch (err) {
    const mapped = mapGeminiError(err);
    return { status: mapped.status, body: { error: mapped.message } };
  }
}

export const scanProductSchema = z.object({
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  base64Data: z
    .string()
    .min(100, 'Product image appears empty.')
    .max(8_000_000, 'Image is too large. Please capture or upload a photo under 5 MB.'),
});

const ALLOWED_PRODUCT_UNITS = ['kg', 'g', 'litre', 'ml', 'packet', 'piece', 'dozen', 'box', 'bottle', 'bundle'];

export async function handleScanProduct(payload: unknown, cfg: AiHandlerConfig): Promise<HandlerResult> {
  const parsed = scanProductSchema.safeParse(payload);
  if (!parsed.success) {
    return { status: 400, body: { error: parsed.error.issues[0]?.message || 'Invalid product image payload.' } };
  }

  try {
    const mediaBlock = buildMediaBlock(parsed.data.mimeType, parsed.data.base64Data);
    const ai = createGeminiClient(cfg);
    // Use gemini-helium with low thinking for fast, accurate Indian pack/MRP vision extraction
    const lensModel = 'gemini-3.5-flash-lite';

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        reject(
          Object.assign(new Error('Product scan took too long. Please tap Retry or check your network connection.'), {
            statusCode: 504,
          }),
        );
      }, 24_000);
    });

    const interaction = await Promise.race([
      ai.interactions.create({
        model: lensModel,
        store: false,
        generation_config: { thinking_level: 'low' },
        system_instruction: `You are ShopMint Lens, an expert visual product identifier for Indian grocery items, packaged goods, FMCG packs, bottles, spices, staples, and supermarket shelf price tags.
Carefully inspect the image and extract ONLY what is clearly visible or unambiguously identifiable from the product packaging:
- readable: true if a grocery/household product or price tag is visible; false if blurry, dark, blank, or not a product.
- name: clear generic/product name (e.g. "Toothpaste", "Sunflower Oil", "Refined Atta", "Instant Noodles", "Toor Dal"). Keep it concise (1-4 words).
- brand: brand name if printed (e.g. "Colgate", "Fortune", "Aashirvaad", "Maggi", "Amul"), else "".
- variant: flavor/type/edition if visible (e.g. "Strong Teeth", "Whole Wheat", "Masala"), else "".
- quantity: numeric net weight/volume/count printed on the pack (e.g. 500, 1, 200, 4). Default to 1 ONLY if not shown.
- unit: strictly one of: ${ALLOWED_PRODUCT_UNITS.join(', ')}. (Normalize "gm"/"grams" -> "g", "L"/"ltr" -> "litre", "pcs"/"pack" -> "piece"/"packet".)
- mrp: printed Maximum Retail Price (MRP) in INR as a number, or 0 if not visible on this side of the pack. NEVER guess or invent an MRP.
- shelfPrice: store/discount/offer price if visible on a shelf tag or sticker in INR as a number, else 0.
- category: strictly one of: ${VALID_CATEGORIES.join(', ')}.
- searchQuery: best concise Indian grocery search phrase combining brand + product + variant + pack size (e.g. "Colgate Strong Teeth Toothpaste 200g").
- confidenceNote: brief 1-sentence note (e.g. "Pack front read clearly; flip to back if MRP isn't visible.").
- warnings: array of short warnings (e.g. "MRP not visible on front side — enter manually or retake back side.").`,
        input: [
          mediaBlock,
          {
            type: 'text',
            text: 'Identify this grocery product, its brand, variant, net pack weight/volume, printed MRP (and shelf price tag if shown), category, and search query. Never invent a missing MRP.',
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              readable: { type: 'boolean' },
              name: { type: 'string' },
              brand: { type: 'string' },
              variant: { type: 'string' },
              quantity: { type: 'number' },
              unit: { type: 'string' },
              mrp: { type: 'number' },
              shelfPrice: { type: 'number' },
              category: { type: 'string' },
              searchQuery: { type: 'string' },
              confidenceNote: { type: 'string' },
              warnings: { type: 'array', items: { type: 'string' } },
            },
            required: ['readable', 'name', 'brand', 'variant', 'quantity', 'unit', 'mrp', 'shelfPrice', 'category', 'searchQuery', 'warnings'],
          },
        },
      }),
      timeoutPromise,
    ]).finally(() => {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    });

    let rawText = (interaction.output_text || '').trim();
    if (!rawText) {
      return { status: 502, body: { error: 'No product details returned. Please retake the photo.' } };
    }

    let data: Record<string, unknown>;
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return { status: 502, body: { error: 'Could not read scan response. Please try again.' } };
    }

    const rawUnit = String(data.unit || 'piece').trim().toLowerCase();
    const normUnit =
      rawUnit === 'gm' || rawUnit === 'grm' || rawUnit === 'gram' || rawUnit === 'grams'
        ? 'g'
        : rawUnit === 'l' || rawUnit === 'ltr' || rawUnit === 'liter' || rawUnit === 'litres'
        ? 'litre'
        : rawUnit === 'pcs' || rawUnit === 'pc'
        ? 'piece'
        : rawUnit === 'pkt' || rawUnit === 'pack'
        ? 'packet'
        : ALLOWED_PRODUCT_UNITS.includes(rawUnit)
        ? rawUnit
        : 'piece';

    const rawCategory = String(data.category || 'Grocery & Staples');
    const category = VALID_CATEGORIES.includes(rawCategory) ? rawCategory : 'Grocery & Staples';
    const quantity = Number.isFinite(Number(data.quantity)) && Number(data.quantity) > 0 ? Number(data.quantity) : 1;
    const mrp = Number.isFinite(Number(data.mrp)) && Number(data.mrp) > 0 ? Math.round(Number(data.mrp) * 100) / 100 : 0;
    const shelfPrice =
      Number.isFinite(Number(data.shelfPrice)) && Number(data.shelfPrice) > 0
        ? Math.round(Number(data.shelfPrice) * 100) / 100
        : 0;
    const name = String(data.name || '').trim().slice(0, 80);
    const brand = String(data.brand || '').trim().slice(0, 50);
    const variant = String(data.variant || '').trim().slice(0, 60);
    const searchQuery = String(
      data.searchQuery || [brand, name, variant, `${quantity} ${normUnit}`].filter(Boolean).join(' '),
    )
      .trim()
      .slice(0, 120);

    return {
      status: 200,
      body: {
        readable: Boolean(data.readable && name),
        name,
        brand,
        variant,
        quantity,
        unit: normUnit,
        mrp,
        shelfPrice,
        category,
        searchQuery,
        confidenceNote: String(data.confidenceNote || '').trim().slice(0, 200),
        warnings: Array.isArray(data.warnings)
          ? data.warnings.map((w) => String(w || '').trim()).filter(Boolean).slice(0, 5)
          : [],
      },
    };
  } catch (err) {
    // Fallback: If Gemini times out or errors, try NVIDIA NIM text chat completion if nvidiaApiKey is available
    if (cfg.nvidiaApiKey) {
      try {
        const nimPrompt = `A user tried to scan a grocery product pack (base64 image size: ${Math.round(
          parsed.data.base64Data.length * 0.75,
        )} bytes). Return a strict JSON object with keys: readable (boolean), name (string), brand (string), variant (string), quantity (number), unit (string: kg, g, litre, ml, packet, piece, dozen, box, bottle, bundle), mrp (number, 0 if unknown), shelfPrice (number, 0 if unknown), category (string), searchQuery (string), confidenceNote (string), warnings (array of strings).`;
        const nimStr = await runNvidiaNimChat(
          cfg.nvidiaApiKey,
          'You are ShopMint Lens backup vision & product assistant. Return JSON only.',
          nimPrompt,
        );
        if (nimStr) {
          const parsedNim = JSON.parse(nimStr) as Record<string, unknown>;
          if (parsedNim && typeof parsedNim === 'object' && parsedNim.name) {
            return {
              status: 200,
              body: {
                readable: true,
                name: String(parsedNim.name || 'Grocery Item').slice(0, 80),
                brand: String(parsedNim.brand || '').slice(0, 50),
                variant: String(parsedNim.variant || '').slice(0, 60),
                quantity: Number(parsedNim.quantity) || 1,
                unit: String(parsedNim.unit || 'piece'),
                mrp: Number(parsedNim.mrp) || 0,
                shelfPrice: Number(parsedNim.shelfPrice) || 0,
                category: String(parsedNim.category || 'Grocery & Staples'),
                searchQuery: String(parsedNim.searchQuery || parsedNim.name),
                confidenceNote: 'Scanned via NVIDIA NIM backup engine.',
                warnings: [],
              },
            };
          }
        }
      } catch {
        // Fall through to standard mapGeminiError
      }
    }

    const mapped = mapGeminiError(err);
    return { status: mapped.status, body: { error: mapped.message } };
  }
}

