import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { fromPaise, parseReceiptMoney, reconcileBillPaise } from './money';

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

export interface AiHandlerConfig {
  apiKey?: string;
  model?: string;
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
- Extract shopName, receiptNumber (invoice/bill/order number if printed, else empty string), purchaseDate (YYYY-MM-DD if visible, else empty string).
- Extract subtotal, tax (GST/CGST+SGST combined), discount (bill-level discount), otherCharges (delivery, carry bag, packaging, handling), roundOff (signed ₹ round-off, e.g. -0.45 or 0.30), adjustments (signed ₹ for deposits/special charges positive or refunds/credits negative), taxInclusive (true ONLY if printed prices/subtotal already include GST/tax), and totalAmount (final printed payable total) in INR. Use 0 when not printed.
- Extract every line item: name, quantity (default 1 only if bill shows single line price without qty column), unit (kg, g, litre, ml, packet, piece, dozen, box, bottle, bundle), unitPrice, itemDiscount (0 if none), totalPrice (exact printed row total, do NOT recalculate it to hide receipt errors), category (one of: ${VALID_CATEGORIES.join(', ')}).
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
        name: String(li.name || '').trim().slice(0, 100),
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
