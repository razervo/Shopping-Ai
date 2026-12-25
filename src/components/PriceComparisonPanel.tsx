import React, { useMemo, useRef, useState } from 'react';
import {
  Store,
  Plus,
  Trash2,
  ExternalLink,
  Sparkles,
  Loader2,
  AlertCircle,
  Check,
  MapPin,
  ChevronDown,
  ChevronUp,
  Shuffle,
  Search,
} from 'lucide-react';
import {
  STANDARD_UNITS,
  type LocalQuote,
  type PriceHistoryEntry,
  type ShoppingItem,
  type UserProfile,
} from '../types';
import { convertUnitPrice, formatINR, makeItemKey, todayISO } from '../lib/units';
import {
  compareBasketBaselineWithAI,
  type BasketBaselineItem,
} from '../lib/api';

const FRESHNESS_DAYS = 7;
const BASELINE_COOLDOWN_MS = 15_000;

function isQuoteFresh(checkedDate: string): boolean {
  if (!checkedDate) return false;
  const ts = Date.parse(checkedDate);
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts <= FRESHNESS_DAYS * 24 * 60 * 60 * 1000;
}

// Deterministic-per-seed shuffle so batched web searches rotate/scramble cleanly without 1-to-1 item queries
function scrambleItems<T>(arr: T[], seed: number): T[] {
  const copy = [...arr];
  let s = seed + 1;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    s = (s * 1664525 + 1013904223) % 4294967296;
    const j = s % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

interface ScrambledSearchProvider {
  name: string;
  buildUrl: (query: string) => string;
}

const WEB_PROVIDERS: ScrambledSearchProvider[] = [
  {
    name: 'Google Shopping',
    buildUrl: (q) => `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(q)}`,
  },
  {
    name: 'Web Price Check',
    buildUrl: (q) => `https://www.google.com/search?q=${encodeURIComponent(`${q} grocery price india`)}`,
  },
  {
    name: 'BigBasket',
    buildUrl: (q) => `https://www.bigbasket.com/ps/?q=${encodeURIComponent(q)}`,
  },
  {
    name: 'JioMart',
    buildUrl: (q) => `https://www.jiomart.com/search/${encodeURIComponent(q)}`,
  },
  {
    name: 'Amazon India',
    buildUrl: (q) => `https://www.amazon.in/s?k=${encodeURIComponent(q)}`,
  },
];

type AccordionKey = 'shops' | 'items' | 'quotes' | 'web' | null;

export interface LocalBasketSummary {
  total: number;
  pricedCount: number;
  totalItems: number;
  bestShopName: string | null;
}

/**
 * Computes the lowest comparable local-quote basket total for included trip items.
 * Uses only saved local quotes with compatible units (never fabricates missing prices).
 */
export function computeLocalBasketSummary(
  items: ShoppingItem[],
  localQuotes: LocalQuote[],
): LocalBasketSummary {
  const included = items.filter((i) => !i.excludedFromEstimate);
  let total = 0;
  let pricedCount = 0;
  const shopCounts = new Map<string, number>();

  for (const item of included) {
    const key = makeItemKey(item.name);
    let bestTotal: number | null = null;
    let bestShop = '';

    for (const q of localQuotes) {
      if (q.itemKey !== key) continue;
      const conv = convertUnitPrice(q.pricePerBaseUnit, q.baseUnit, item.unit);
      if (conv === null || !(conv > 0)) continue;
      const candidateTotal = conv * item.quantity;
      if (bestTotal === null || candidateTotal < bestTotal) {
        bestTotal = candidateTotal;
        bestShop = q.shopName.trim();
      }
    }

    if (bestTotal !== null) {
      total += bestTotal;
      pricedCount += 1;
      if (bestShop) {
        shopCounts.set(bestShop, (shopCounts.get(bestShop) || 0) + 1);
      }
    }
  }

  let bestShopName: string | null = null;
  let topCount = 0;
  for (const [shop, count] of shopCounts.entries()) {
    if (count > topCount) {
      topCount = count;
      bestShopName = shop;
    }
  }

  return {
    total: Number(total.toFixed(2)),
    pricedCount,
    totalItems: included.length,
    bestShopName,
  };
}

interface PriceComparisonPanelProps {
  items: ShoppingItem[];
  localQuotes: LocalQuote[];
  priceHistory: PriceHistoryEntry[];
  profile: UserProfile | null;
  isOnline: boolean;
  onAddLocalQuote: (input: {
    itemName: string;
    quantity: number;
    unit: string;
    priceTotal: number;
    shopName: string;
    locality?: string;
    sourceUrl?: string;
    checkedDate?: string;
  }) => Promise<void>;
  onDeleteLocalQuote: (quoteId: string) => Promise<void>;
  onApplyQuoteEstimate: (
    itemId: string,
    unitPrice: number,
    source: 'verified' | 'history' | 'ai',
  ) => Promise<void>;
}

export const PriceComparisonPanel: React.FC<PriceComparisonPanelProps> = ({
  items,
  localQuotes,
  priceHistory,
  profile,
  isOnline,
  onAddLocalQuote,
  onDeleteLocalQuote,
  onApplyQuoteEstimate,
}) => {
  // All breakdowns collapsed into accordions by default
  const [openAccordion, setOpenAccordion] = useState<AccordionKey>(null);
  const [showAddQuote, setShowAddQuote] = useState(false);

  // Add quote form
  const [qItemName, setQItemName] = useState('');
  const [qQty, setQQty] = useState('1');
  const [qUnit, setQUnit] = useState('kg');
  const [qPrice, setQPrice] = useState('');
  const [qShop, setQShop] = useState(profile?.defaultShop || '');
  const [qUrl, setQUrl] = useState('');
  const [savingQuote, setSavingQuote] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  // Auto-scrambling batched web search state
  const [scrambleSeed, setScrambleSeed] = useState<number>(() => Math.floor(Math.random() * 1000));
  const lastBaselineCallRef = useRef<number>(0);

  // India baseline AI state (clearly non-live)
  const [loadingBaseline, setLoadingBaseline] = useState(false);
  const [baselineError, setBaselineError] = useState<string | null>(null);
  const [baselineDisclaimer, setBaselineDisclaimer] = useState<string | null>(null);
  const [baselines, setBaselines] = useState<Record<string, BasketBaselineItem>>({});

  const toggleAccordion = (key: Exclude<AccordionKey, null>) => {
    setOpenAccordion((prev) => (prev === key ? null : key));
  };

  const includedItems = useMemo(
    () => items.filter((i) => !i.excludedFromEstimate),
    [items],
  );

  const locationSummary = useMemo(() => {
    const parts = [profile?.locality, profile?.district, profile?.state, profile?.postalCode].filter(Boolean);
    return parts.join(', ');
  }, [profile?.locality, profile?.district, profile?.state, profile?.postalCode]);

  // Shop-by-shop basket coverage & total from user's saved LocalQuotes (strict compatible unit match)
  const shopTotals = useMemo(() => {
    const shops = new Map<
      string,
      {
        shopName: string;
        total: number;
        coveredCount: number;
        freshCount: number;
        missingNames: string[];
      }
    >();

    const allShopNames = Array.from(new Set(localQuotes.map((q) => q.shopName.trim()).filter(Boolean)));
    for (const shopName of allShopNames) {
      let total = 0;
      let coveredCount = 0;
      let freshCount = 0;
      const missingNames: string[] = [];

      for (const item of includedItems) {
        const key = makeItemKey(item.name);
        const candidates = localQuotes
          .filter((q) => q.shopName.trim() === shopName && q.itemKey === key)
          .sort((a, b) => b.checkedDate.localeCompare(a.checkedDate));

        let matchedUnitPrice: number | null = null;
        let isFresh = false;
        for (const c of candidates) {
          const conv = convertUnitPrice(c.pricePerBaseUnit, c.baseUnit, item.unit);
          if (conv !== null && conv > 0) {
            matchedUnitPrice = conv;
            isFresh = isQuoteFresh(c.checkedDate);
            break;
          }
        }

        if (matchedUnitPrice !== null) {
          total += matchedUnitPrice * item.quantity;
          coveredCount += 1;
          if (isFresh) freshCount += 1;
        } else {
          missingNames.push(item.name);
        }
      }

      if (coveredCount > 0) {
        shops.set(shopName, {
          shopName,
          total: Number(total.toFixed(2)),
          coveredCount,
          freshCount,
          missingNames,
        });
      }
    }

    return Array.from(shops.values()).sort(
      (a, b) => b.coveredCount - a.coveredCount || a.total - b.total,
    );
  }, [localQuotes, includedItems]);

  // Best comparable quote per item (combining local quotes + past history + AI baseline)
  const itemComparisons = useMemo(() => {
    return includedItems.map((item) => {
      const key = makeItemKey(item.name);
      const quoteMatches = localQuotes
        .filter((q) => q.itemKey === key)
        .map((q) => {
          const conv = convertUnitPrice(q.pricePerBaseUnit, q.baseUnit, item.unit);
          return conv && conv > 0
            ? {
                source: 'local_quote' as const,
                shopName: q.shopName,
                unitPrice: Number(conv.toFixed(2)),
                total: Number((conv * item.quantity).toFixed(2)),
                date: q.checkedDate,
                fresh: isQuoteFresh(q.checkedDate),
              }
            : null;
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .sort((a, b) => a.unitPrice - b.unitPrice);

      const historyMatches = priceHistory
        .filter((h) => h.itemKey === key)
        .map((h) => {
          const conv = convertUnitPrice(h.pricePerBaseUnit, h.baseUnit, item.unit);
          return conv && conv > 0
            ? {
                source: 'history' as const,
                shopName: h.shopName || 'Past purchase',
                unitPrice: Number(conv.toFixed(2)),
                total: Number((conv * item.quantity).toFixed(2)),
                date: h.purchasedDate,
                fresh: isQuoteFresh(h.purchasedDate),
              }
            : null;
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .sort((a, b) => b.date.localeCompare(a.date));

      const bestLocal = quoteMatches[0] || null;
      const latestHistory = historyMatches[0] || null;
      const aiBaseline = baselines[item.id] || null;

      return {
        item,
        bestLocal,
        latestHistory,
        aiBaseline,
      };
    });
  }, [includedItems, localQuotes, priceHistory, baselines]);

  // Blended "Local Total" across basket: bestLocal -> latestHistory -> AI baseline -> item estimate
  const localTotalSummary = useMemo(() => {
    let localTotal = 0;
    let verifiedCount = 0;
    let historyCount = 0;
    let baselineCount = 0;
    let unpricedCount = 0;

    for (const row of itemComparisons) {
      if (row.bestLocal) {
        localTotal += row.bestLocal.total;
        verifiedCount += 1;
      } else if (row.latestHistory) {
        localTotal += row.latestHistory.total;
        historyCount += 1;
      } else if (row.aiBaseline) {
        localTotal += row.aiBaseline.estimatedUnitPrice * row.item.quantity;
        baselineCount += 1;
      } else if ((row.item.estimatedTotal || 0) > 0) {
        localTotal += row.item.estimatedTotal || 0;
        baselineCount += 1;
      } else {
        unpricedCount += 1;
      }
    }

    return {
      total: Number(localTotal.toFixed(2)),
      verifiedCount,
      historyCount,
      baselineCount,
      unpricedCount,
      pricedCount: verifiedCount + historyCount + baselineCount,
    };
  }, [itemComparisons]);

  const comparablePotentialSavings = useMemo(() => {
    if (shopTotals.length < 2) return 0;
    const fullyComparable = shopTotals.filter((s) => s.coveredCount === includedItems.length);
    if (fullyComparable.length < 2) return 0;
    const vals = fullyComparable.map((s) => s.total);
    return Number((Math.max(...vals) - Math.min(...vals)).toFixed(2));
  }, [shopTotals, includedItems.length]);

  // Auto-scrambled batched web search links (groups up to 4 scrambled items into one query instead of 1-to-1 queries)
  const scrambledSearch = useMemo(() => {
    if (includedItems.length === 0) {
      return { query: '', batchNames: [] as string[], links: [] as Array<{ retailer: string; url: string }> };
    }
    const shuffledItems = scrambleItems(includedItems, scrambleSeed);
    const batch = shuffledItems.slice(0, Math.min(4, shuffledItems.length));
    const batchNames = batch.map((i) => `${i.name} ${i.quantity > 0 ? i.quantity : ''}${i.unit || ''}`.trim());
    const locSuffix = profile?.postalCode || profile?.locality || '';
    const query = [batch.map((i) => i.name).join(' '), locSuffix].filter(Boolean).join(' ');
    const shuffledProviders = scrambleItems(WEB_PROVIDERS, scrambleSeed * 7 + 3);
    const links = shuffledProviders.slice(0, 4).map((p) => ({
      retailer: p.name,
      url: p.buildUrl(query),
    }));
    return { query, batchNames, links };
  }, [includedItems, scrambleSeed, profile?.postalCode, profile?.locality]);

  const handleAddQuoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuoteError(null);
    const qty = Number(qQty);
    const price = Number(qPrice);
    if (!qItemName.trim()) {
      setQuoteError('Select or enter an item name.');
      return;
    }
    if (!qShop.trim()) {
      setQuoteError('Enter the shop or platform name (e.g. DMart, Local Kirana, JioMart).');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price <= 0) {
      setQuoteError('Enter valid positive quantity and total price.');
      return;
    }
    setSavingQuote(true);
    try {
      await onAddLocalQuote({
        itemName: qItemName.trim(),
        quantity: qty,
        unit: qUnit,
        priceTotal: price,
        shopName: qShop.trim(),
        locality: profile?.locality || profile?.district || '',
        sourceUrl: qUrl.trim(),
        checkedDate: todayISO(),
      });
      setQItemName('');
      setQQty('1');
      setQPrice('');
      setQUrl('');
      setShowAddQuote(false);
    } catch (err) {
      setQuoteError(err instanceof Error ? err.message : 'Could not save local quote.');
    } finally {
      setSavingQuote(false);
    }
  };

  const handleFetchBaseline = async () => {
    setBaselineError(null);
    if (!isOnline) {
      setBaselineError('You are offline. Showing only saved local quotes and past purchases.');
      return;
    }
    if (includedItems.length === 0) return;

    // Debounce/cooldown guard to prevent repeated external query loops
    const now = Date.now();
    if (now - lastBaselineCallRef.current < BASELINE_COOLDOWN_MS) {
      setBaselineError('Price range was just refreshed. Please wait a few seconds before checking again.');
      return;
    }
    lastBaselineCallRef.current = now;

    // Rotate scramble seed whenever user triggers a batched market refresh
    setScrambleSeed((prev) => (prev + Math.floor(Math.random() * 13) + 1) % 10000);
    setLoadingBaseline(true);
    try {
      // Send a single batched request (no 1-to-1 per-item live market queries)
      const res = await compareBasketBaselineWithAI(
        includedItems.map((i) => ({
          id: i.id,
          name: i.name,
          quantity: i.quantity,
          unit: i.unit,
          category: i.category,
        })),
        {
          state: profile?.state,
          district: profile?.district,
          locality: profile?.locality,
          postalCode: profile?.postalCode,
        },
      );
      const map: Record<string, BasketBaselineItem> = {};
      for (const b of res.baselines) map[b.id] = b;
      setBaselines(map);
      setBaselineDisclaimer(res.disclaimer);
    } catch (err) {
      setBaselineError(err instanceof Error ? err.message : 'Could not load indicative baselines.');
    } finally {
      setLoadingBaseline(false);
    }
  };

  return (
    <section className="super-card rounded-3xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-extrabold text-[#111827] dark:text-[#F3F6FA] flex items-center gap-2">
            <Store className="w-5 h-5 text-[#0A5C48] dark:text-[#5FD1B6] shrink-0" />
            <span>Local market price comparison</span>
          </h3>
          <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5 flex items-center gap-1 flex-wrap">
            <MapPin className="w-3.5 h-3.5 shrink-0" />
            <span>{locationSummary || 'Add your locality & PIN code in Profile for local links'}</span>
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowAddQuote((v) => !v)}
            className="min-h-[40px] px-3 rounded-xl bg-[#0A5C48]/10 dark:bg-[#5FD1B6]/15 hover:bg-[#0A5C48]/15 text-[#0A5C48] dark:text-[#5FD1B6] border border-[#0A5C48]/20 dark:border-[#5FD1B6]/25 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>Add local quote</span>
          </button>
          <button
            type="button"
            disabled={loadingBaseline || !isOnline || includedItems.length === 0}
            onClick={() => void handleFetchBaseline()}
            className="min-h-[40px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#1B2430] border border-[#111827]/8 dark:border-white/10 text-[#111827] dark:text-[#F3F6FA] text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
          >
            {loadingBaseline ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-[#E05A16] shrink-0" />
            )}
            <span>Refresh Total</span>
          </button>
        </div>
      </div>

      {/* Prominent Local Total KPI Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        <div className="col-span-2 sm:col-span-1 rounded-2xl bg-[#0A5C48]/10 dark:bg-[#5FD1B6]/12 border border-[#0A5C48]/20 dark:border-[#5FD1B6]/25 p-3.5 flex flex-col justify-between">
          <p className="text-[11px] font-bold text-[#0A5C48] dark:text-[#5FD1B6]">Local Total</p>
          <p className="text-xl font-extrabold tabular-nums text-[#111827] dark:text-[#F3F6FA] mt-1">
            {formatINR(localTotalSummary.total)}
          </p>
          <p className="text-[10px] text-[#5B6472] dark:text-[#9CA7B5] mt-1 tabular-nums">
            {localTotalSummary.pricedCount}/{includedItems.length} items priced
          </p>
        </div>
        <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] border border-[#111827]/6 dark:border-white/8 p-3.5 flex flex-col justify-between">
          <p className="text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5]">Local quotes</p>
          <p className="text-xl font-extrabold tabular-nums text-[#111827] dark:text-[#F3F6FA] mt-1">
            {localTotalSummary.verifiedCount}
          </p>
          <p className="text-[10px] text-[#5B6472] dark:text-[#9CA7B5] mt-1">
            + {localTotalSummary.historyCount} from history
          </p>
        </div>
        <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] border border-[#111827]/6 dark:border-white/8 p-3.5 flex flex-col justify-between">
          <p className="text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5]">Potential savings</p>
          <p className="text-xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {comparablePotentialSavings > 0 ? formatINR(comparablePotentialSavings) : '—'}
          </p>
          <p className="text-[10px] text-[#5B6472] dark:text-[#9CA7B5] mt-1">
            {shopTotals.length > 0 ? `${shopTotals.length} shop${shopTotals.length === 1 ? '' : 's'} compared` : 'Add 2 shops to compare'}
          </p>
        </div>
      </div>

      {showAddQuote && (
        <form
          onSubmit={handleAddQuoteSubmit}
          className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-4 space-y-3 sm-fade-up"
        >
          <p className="text-xs font-bold text-[#111827] dark:text-[#F3F6FA]">
            Save a verified quote from a nearby shop or online retailer
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              list="quote-item-suggestions"
              value={qItemName}
              onChange={(e) => setQItemName(e.target.value)}
              placeholder="Item name (e.g. Toor Dal)"
              className="sm:col-span-4 min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-sm"
            />
            <datalist id="quote-item-suggestions">
              {includedItems.map((it) => (
                <option key={it.id} value={it.name} />
              ))}
            </datalist>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={qQty}
              onChange={(e) => setQQty(e.target.value)}
              placeholder="Qty"
              className="sm:col-span-2 min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-sm tabular-nums"
            />
            <select
              value={qUnit}
              onChange={(e) => setQUnit(e.target.value)}
              className="sm:col-span-2 min-h-[42px] px-2.5 rounded-xl bg-white dark:bg-[#151C25] text-xs"
            >
              {STANDARD_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={qPrice}
              onChange={(e) => setQPrice(e.target.value)}
              placeholder="Total ₹"
              className="sm:col-span-2 min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-sm tabular-nums font-semibold"
            />
            <input
              type="text"
              value={qShop}
              onChange={(e) => setQShop(e.target.value)}
              placeholder="Shop (e.g. DMart)"
              className="sm:col-span-2 min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-sm"
            />
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="url"
              value={qUrl}
              onChange={(e) => setQUrl(e.target.value)}
              placeholder="Optional retailer product link (https://...)"
              className="flex-1 min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-xs"
            />
            <button
              type="submit"
              disabled={savingQuote}
              className="min-h-[40px] px-5 rounded-xl bg-[#0A5C48] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {savingQuote ? 'Saving…' : 'Save quote'}
            </button>
          </div>
          {quoteError && (
            <p className="text-xs text-[#C24A0E] dark:text-[#FFB48C]">{quoteError}</p>
          )}
        </form>
      )}

      {baselineError && (
        <p className="text-xs text-[#9B3E0E] dark:text-[#FFB48C] bg-[#E05A16]/10 rounded-xl p-3 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {baselineError}
        </p>
      )}

      {baselineDisclaimer && (
        <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] bg-[#F4F6F9] dark:bg-[#0D1218] rounded-xl p-3 leading-relaxed">
          {baselineDisclaimer}
        </p>
      )}

      {/* Closed-by-default Accordions */}
      <div className="space-y-2.5">
        {/* Accordion 1: Shop-by-shop totals */}
        {shopTotals.length > 0 && (
          <div className="rounded-2xl border border-[#111827]/8 dark:border-white/10 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleAccordion('shops')}
              aria-expanded={openAccordion === 'shops'}
              className="w-full min-h-[46px] px-4 py-2.5 bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#141B24] flex items-center justify-between gap-2 text-left text-xs font-bold text-[#111827] dark:text-[#F3F6FA] cursor-pointer transition-colors"
            >
              <span>Shop-by-shop basket totals ({shopTotals.length})</span>
              {openAccordion === 'shops' ? <ChevronUp className="w-4 h-4 text-[#5B6472]" /> : <ChevronDown className="w-4 h-4 text-[#5B6472]" />}
            </button>
            {openAccordion === 'shops' && (
              <div className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 bg-white dark:bg-[#151C25]">
                {shopTotals.map((st, idx) => (
                  <div
                    key={st.shopName}
                    className={`rounded-2xl p-3.5 border ${
                      idx === 0 && st.coveredCount === includedItems.length
                        ? 'bg-[#0A5C48]/7 border-[#0A5C48]/30'
                        : 'bg-[#F4F6F9] dark:bg-[#0D1218] border-transparent'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold truncate">{st.shopName}</p>
                      <p className="text-sm font-extrabold tabular-nums text-[#0A5C48] dark:text-[#5FD1B6]">
                        {formatINR(st.total)}
                      </p>
                    </div>
                    <p className="text-[11px] text-[#5B6472] mt-1">
                      Covers {st.coveredCount}/{includedItems.length} items · {st.freshCount} checked within {FRESHNESS_DAYS}d
                    </p>
                    {st.missingNames.length > 0 && (
                      <p className="text-[11px] text-[#C24A0E] dark:text-[#FFB48C] mt-1 truncate">
                        No quote: {st.missingNames.slice(0, 3).join(', ')}
                        {st.missingNames.length > 3 ? ` +${st.missingNames.length - 3}` : ''}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Accordion 2: Per-item market breakdown */}
        {itemComparisons.length > 0 && (
          <div className="rounded-2xl border border-[#111827]/8 dark:border-white/10 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleAccordion('items')}
              aria-expanded={openAccordion === 'items'}
              className="w-full min-h-[46px] px-4 py-2.5 bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#141B24] flex items-center justify-between gap-2 text-left text-xs font-bold text-[#111827] dark:text-[#F3F6FA] cursor-pointer transition-colors"
            >
              <span>Per-item market breakdown ({itemComparisons.length} items)</span>
              {openAccordion === 'items' ? <ChevronUp className="w-4 h-4 text-[#5B6472]" /> : <ChevronDown className="w-4 h-4 text-[#5B6472]" />}
            </button>
            {openAccordion === 'items' && (
              <div className="divide-y divide-[#111827]/6 dark:divide-white/8 bg-white dark:bg-[#151C25]">
                {itemComparisons.map(({ item, bestLocal, latestHistory, aiBaseline }) => (
                  <div
                    key={item.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#111827] dark:text-[#F3F6FA]">
                        {item.name}{' '}
                        <span className="text-xs font-normal text-[#5B6472]">
                          ({item.quantity} {item.unit})
                        </span>
                      </p>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1 text-[#5B6472] dark:text-[#9CA7B5]">
                        {bestLocal && (
                          <span className={bestLocal.fresh ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : ''}>
                            Local ({bestLocal.shopName}): {formatINR(bestLocal.unitPrice)}/{item.unit}
                            {!bestLocal.fresh ? ' (older)' : ''}
                          </span>
                        )}
                        {latestHistory && (
                          <span>
                            Past ({latestHistory.shopName}): {formatINR(latestHistory.unitPrice)}/{item.unit}
                          </span>
                        )}
                        {aiBaseline && (
                          <span>
                            Range: {formatINR(aiBaseline.lowUnitPrice)}–{formatINR(aiBaseline.highUnitPrice)}/{item.unit}
                          </span>
                        )}
                        {!bestLocal && !latestHistory && !aiBaseline && (
                          <span>No saved quote or past price yet</span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 shrink-0">
                      {bestLocal && (
                        <button
                          type="button"
                          onClick={() => void onApplyQuoteEstimate(item.id, bestLocal.unitPrice, 'verified')}
                          className="min-h-[34px] px-2.5 rounded-lg bg-[#0A5C48]/10 text-[#0A5C48] dark:text-[#5FD1B6] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                          Use {formatINR(bestLocal.unitPrice)}
                        </button>
                      )}
                      {!bestLocal && latestHistory && (
                        <button
                          type="button"
                          onClick={() => void onApplyQuoteEstimate(item.id, latestHistory.unitPrice, 'history')}
                          className="min-h-[34px] px-2.5 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] font-semibold cursor-pointer"
                        >
                          Use past {formatINR(latestHistory.unitPrice)}
                        </button>
                      )}
                      {!bestLocal && !latestHistory && aiBaseline && (
                        <button
                          type="button"
                          onClick={() => void onApplyQuoteEstimate(item.id, aiBaseline.estimatedUnitPrice, 'ai')}
                          className="min-h-[34px] px-2.5 rounded-lg bg-[#E05A16]/10 text-[#9B3E0E] dark:text-[#FFB48C] font-semibold cursor-pointer"
                        >
                          Use est. {formatINR(aiBaseline.estimatedUnitPrice)}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Accordion 3: Auto-scrambled batched web search */}
        {includedItems.length > 0 && (
          <div className="rounded-2xl border border-[#111827]/8 dark:border-white/10 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleAccordion('web')}
              aria-expanded={openAccordion === 'web'}
              className="w-full min-h-[46px] px-4 py-2.5 bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#141B24] flex items-center justify-between gap-2 text-left text-xs font-bold text-[#111827] dark:text-[#F3F6FA] cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-[#0A5C48] dark:text-[#5FD1B6]" />
                Auto-scrambled web price check (batched)
              </span>
              {openAccordion === 'web' ? <ChevronUp className="w-4 h-4 text-[#5B6472]" /> : <ChevronDown className="w-4 h-4 text-[#5B6472]" />}
            </button>
            {openAccordion === 'web' && (
              <div className="p-3.5 space-y-3 bg-white dark:bg-[#151C25]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5]">
                    Batched query sample: <strong className="text-[#111827] dark:text-[#F3F6FA]">{scrambledSearch.query}</strong>
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setScrambleSeed((prev) => (prev + Math.floor(Math.random() * 17) + 1) % 10000)
                    }
                    className="min-h-[34px] px-3 rounded-lg bg-[#0A5C48]/10 text-[#0A5C48] dark:text-[#5FD1B6] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    Scramble batch
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {scrambledSearch.links.map((lk) => (
                    <a
                      key={lk.retailer}
                      href={lk.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold text-[#0A5C48] dark:text-[#5FD1B6] inline-flex items-center gap-1.5 border border-[#111827]/8 dark:border-white/10"
                    >
                      {lk.retailer}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ))}
                </div>
                <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5]">
                  Instead of running 1-to-1 queries for every item, ShopMint scrambles a compact batch across web stores. Save any confirmed rate above to update your Local Total.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Accordion 4: Saved local quotes list */}
        {localQuotes.length > 0 && (
          <div className="rounded-2xl border border-[#111827]/8 dark:border-white/10 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleAccordion('quotes')}
              aria-expanded={openAccordion === 'quotes'}
              className="w-full min-h-[46px] px-4 py-2.5 bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#141B24] flex items-center justify-between gap-2 text-left text-xs font-bold text-[#111827] dark:text-[#F3F6FA] cursor-pointer transition-colors"
            >
              <span>Saved local quotes ({localQuotes.length})</span>
              {openAccordion === 'quotes' ? <ChevronUp className="w-4 h-4 text-[#5B6472]" /> : <ChevronDown className="w-4 h-4 text-[#5B6472]" />}
            </button>
            {openAccordion === 'quotes' && (
              <div className="p-3.5 flex flex-wrap gap-2 bg-white dark:bg-[#151C25]">
                {localQuotes.slice(0, 16).map((q) => (
                  <div
                    key={q.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-[11px]"
                  >
                    <span className="font-semibold">{q.itemName}</span>
                    <span className="text-[#5B6472]">
                      {q.quantity} {q.unit} · {formatINR(q.priceTotal)} @ {q.shopName}
                    </span>
                    <button
                      type="button"
                      onClick={() => void onDeleteLocalQuote(q.id)}
                      aria-label={`Delete quote for ${q.itemName}`}
                      className="text-[#5B6472] hover:text-[#E05A16] ml-0.5 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
