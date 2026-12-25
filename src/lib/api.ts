import type { BillLineItem, ParsedDraftItem, PriceConfidence } from '../types';
import { parseBulkItemsSmartLocal } from './localParser';
import { makeSafeId } from './units';

const HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'ShoppingHisab',
};

async function postJson<T>(
  url: string,
  body: unknown,
  timeoutMs = 25_000,
  externalSignal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status}).`);
    }
    return data;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      if (externalSignal?.aborted) throw err;
      throw new Error('Request timed out. Please try again or use past prices.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function parseItemsSmartWithMeta(
  text: string,
  options: { forceAI?: boolean; isOnline?: boolean } = {},
): Promise<{ items: ParsedDraftItem[]; usedAI: boolean }> {
  const local = parseBulkItemsSmartLocal(text);
  if (!options.forceAI && !local.needsAiFallback && local.items.length > 0) {
    return { items: local.items, usedAI: false };
  }

  if (options.isOnline === false) {
    return { items: local.items, usedAI: false };
  }

  const data = await postJson<{
    items: Array<{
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
  }>('/api/ai/parse-items', { text });

  const items = (data.items || []).map((item, idx) => ({
    tempId: makeSafeId(`ai_${idx}`),
    rawText: item.rawText || item.name,
    name: item.name,
    brand: item.brand || '',
    quantity: item.quantity !== null && Number.isFinite(Number(item.quantity)) ? Number(item.quantity) : null,
    unit: item.unit || null,
    category: item.category || 'Grocery & Staples',
    needsReview: Boolean(item.needsReview || item.quantity === null || !item.unit),
    missingFields: Array.isArray(item.missingFields) ? item.missingFields : [],
    note: item.note || '',
    include: true,
  }));

  return { items, usedAI: true };
}

export async function parseItemsWithAI(text: string, forceAI = false): Promise<ParsedDraftItem[]> {
  const res = await parseItemsSmartWithMeta(text, { forceAI, isOnline: true });
  return res.items;
}

export interface EstimateRequestItem {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  category: string;
}

export interface EstimateResponseItem {
  id: string;
  estimatedUnitPrice: number;
  confidence: PriceConfidence;
  note: string;
}

export async function estimatePricesWithAI(
  items: EstimateRequestItem[],
  region = 'India',
): Promise<EstimateResponseItem[]> {
  const data = await postJson<{ estimates: EstimateResponseItem[] }>('/api/ai/estimate-prices', {
    items,
    region,
  });
  return data.estimates || [];
}

export type SupportedScanMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

export interface ScanBillResponse {
  readable: boolean;
  shopName: string;
  receiptNumber?: string;
  purchaseDate: string;
  subtotal: number;
  tax: number;
  discount: number;
  otherCharges?: number;
  roundOff?: number;
  adjustments?: number;
  taxInclusive?: boolean;
  totalAmount: number;
  itemsSum: number;
  discrepancyFlag: boolean;
  warnings: string[];
  lineItems: BillLineItem[];
  status: 'pending_review' | 'needs_correction' | 'failed';
}

export async function scanBillWithAI(
  base64Data: string,
  mimeType: SupportedScanMime,
): Promise<ScanBillResponse> {
  return postJson<ScanBillResponse>('/api/ai/scan-bill', { base64Data, mimeType });
}

export async function scanHandwrittenListWithAI(
  base64Data: string,
  mimeType: SupportedScanMime,
): Promise<{ readable: boolean; warnings: string[]; items: ParsedDraftItem[] }> {
  const data = await postJson<{
    readable: boolean;
    warnings: string[];
    items: Array<{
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
  }>('/api/ai/scan-list', { base64Data, mimeType });

  return {
    readable: Boolean(data.readable),
    warnings: Array.isArray(data.warnings) ? data.warnings : [],
    items: (data.items || []).map((item, idx) => ({
      tempId: makeSafeId(`scan_${idx}`),
      rawText: item.rawText || item.name,
      name: item.name,
      brand: item.brand || '',
      quantity: item.quantity !== null && Number.isFinite(Number(item.quantity)) ? Number(item.quantity) : null,
      unit: item.unit || null,
      category: item.category || 'Grocery & Staples',
      needsReview: Boolean(item.needsReview || item.quantity === null || !item.unit),
      missingFields: Array.isArray(item.missingFields) ? item.missingFields : [],
      note: item.note || '',
      include: true,
    })),
  };
}

export interface BasketBaselineItem {
  id: string;
  estimatedUnitPrice: number;
  lowUnitPrice: number;
  highUnitPrice: number;
  confidence: PriceConfidence;
  note: string;
}

export interface CompareBasketResponse {
  source: 'india_baseline';
  regionLabel: string;
  disclaimer: string;
  baselines: BasketBaselineItem[];
}

export async function compareBasketBaselineWithAI(
  items: EstimateRequestItem[],
  location?: { state?: string; district?: string; locality?: string; postalCode?: string },
): Promise<CompareBasketResponse> {
  return postJson<CompareBasketResponse>('/api/ai/compare-prices', { items, location });
}

export type OnlineStoreName =
  | 'BigBasket'
  | 'Blinkit'
  | 'Zepto'
  | 'JioMart'
  | 'Amazon Fresh';

export interface OnlineStoreQuote {
  store: OnlineStoreName;
  unitPrice: number;
  totalPrice: number;
  packNote: string;
  url: string;
}

export interface OnlineItemComparison {
  id: string;
  bestStore: OnlineStoreName | null;
  bestUnitPrice: number | null;
  bestTotalPrice: number | null;
  bestUrl: string | null;
  stores: OnlineStoreQuote[];
  note: string;
}

export interface CitationSource {
  url: string;
  title?: string;
}

export interface OnlinePricesResponse {
  regionLabel: string;
  checkedAt: number;
  items: OnlineItemComparison[];
  sources: CitationSource[];
}

export interface OnlinePriceRequestItem extends EstimateRequestItem {
  brand?: string;
}

export async function fetchOnlinePrices(
  items: OnlinePriceRequestItem[],
  location?: { state?: string; district?: string; locality?: string; postalCode?: string },
  signal?: AbortSignal,
): Promise<OnlinePricesResponse> {
  return postJson<OnlinePricesResponse>(
    '/api/ai/online-prices',
    { items, location },
    45_000,
    signal,
  );
}

export interface NearbyPlace {
  name: string;
  category?: string;
  address?: string;
  distanceMeters?: number | null;
  url: string;
  osmUrl?: string;
  reviewSnippets: string[];
}

export interface LocalMandiRate {
  id: string;
  unitPrice: number;
  lowUnitPrice: number;
  highUnitPrice: number;
  sourceLabel: string;
  note: string;
}

export interface LocalRatesResponse {
  source?: 'free_osm';
  regionLabel: string;
  checkedAt: number;
  marketSummary: string;
  places: NearbyPlace[];
  rates: LocalMandiRate[];
  sources: CitationSource[];
  warnings: string[];
}

export async function fetchLocalRates(
  items: EstimateRequestItem[],
  location: {
    state?: string;
    district?: string;
    locality?: string;
    postalCode?: string;
    latitude?: number;
    longitude?: number;
  },
  options?: { includeLiveMandi?: boolean; signal?: AbortSignal },
): Promise<LocalRatesResponse> {
  return postJson<LocalRatesResponse>(
    '/api/ai/local-rates',
    {
      items,
      location,
      includeLiveMandi: Boolean(options?.includeLiveMandi),
    },
    45_000,
    options?.signal,
  );
}

export interface HelpChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface HelpChatContext {
  tab?: string;
  stage?: number;
  itemCount?: number;
  billCount?: number;
  pendingCount?: number;
  incompleteCount?: number;
}

export async function askHelpAgent(
  messages: HelpChatMessage[],
  context?: HelpChatContext,
  signal?: AbortSignal,
): Promise<{ reply: string }> {
  return postJson<{ reply: string }>(
    '/api/ai/help-chat',
    { messages, context },
    25_000,
    signal,
  );
}

export interface ScannedProductResult {
  readable: boolean;
  name: string;
  brand: string;
  variant: string;
  quantity: number;
  unit: string;
  mrp: number;
  shelfPrice: number;
  category: string;
  searchQuery: string;
  confidenceNote: string;
  warnings: string[];
}

export async function scanProductWithAI(
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
  base64Data: string,
  signal?: AbortSignal,
): Promise<ScannedProductResult> {
  return postJson<ScannedProductResult>(
    '/api/ai/scan-product',
    { mimeType, base64Data },
    24_000,
    signal,
  );
}
