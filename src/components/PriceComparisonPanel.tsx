import React, { useMemo, useState } from 'react';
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
} from 'lucide-react';
import {
  STANDARD_UNITS,
  type LocalQuote,
  type PriceHistoryEntry,
  type ShoppingItem,
  type UserProfile,
} from '../types';
import { convertUnitPrice, formatINR, makeItemKey, todayISO } from '../lib/units';
import { retailerSearchLinks } from '../lib/money';
import {
  compareBasketBaselineWithAI,
  type BasketBaselineItem,
} from '../lib/api';

const FRESHNESS_DAYS = 7;

function isQuoteFresh(checkedDate: string): boolean {
  if (!checkedDate) return false;
  const ts = Date.parse(checkedDate);
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts <= FRESHNESS_DAYS * 24 * 60 * 60 * 1000;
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
  const [expanded, setExpanded] = useState(true);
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

  // India baseline AI state (clearly non-live)
  const [loadingBaseline, setLoadingBaseline] = useState(false);
  const [baselineError, setBaselineError] = useState<string | null>(null);
  const [baselineDisclaimer, setBaselineDisclaimer] = useState<string | null>(null);
  const [baselines, setBaselines] = useState<Record<string, BasketBaselineItem>>({});
  const [selectedRetailerItem, setSelectedRetailerItem] = useState<string>('');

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

  // Best comparable quote per item (combining local quotes + past history)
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

  const comparablePotentialSavings = useMemo(() => {
    if (shopTotals.length < 2) return 0;
    const fullyComparable = shopTotals.filter((s) => s.coveredCount === includedItems.length);
    if (fullyComparable.length < 2) return 0;
    const vals = fullyComparable.map((s) => s.total);
    return Number((Math.max(...vals) - Math.min(...vals)).toFixed(2));
  }, [shopTotals, includedItems.length]);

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
    setLoadingBaseline(true);
    try {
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

  const activeLinkItem =
    selectedRetailerItem || includedItems[0]?.name || '';
  const externalLinks = activeLinkItem
    ? retailerSearchLinks(activeLinkItem, profile?.postalCode)
    : [];

  return (
    <section className="bg-white dark:bg-[#192320] rounded-3xl p-5 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-[#1A2421] dark:text-[#F4F1EA] flex items-center gap-2">
            <Store className="w-5 h-5 text-[#0F5C4C] dark:text-[#5FD1B6]" />
            Local market price comparison
          </h3>
          <p className="text-xs text-[#5C6B66] dark:text-[#A3B3AE] mt-0.5 flex items-center gap-1 flex-wrap">
            <MapPin className="w-3.5 h-3.5 shrink-0" />
            {locationSummary || 'Add your locality & PIN code in Profile for local links'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowAddQuote((v) => !v)}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#0F5C4C]/10 dark:bg-[#5FD1B6]/15 text-[#0F5C4C] dark:text-[#5FD1B6] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add local quote
          </button>
          <button
            type="button"
            disabled={loadingBaseline || !isOnline || includedItems.length === 0}
            onClick={() => void handleFetchBaseline()}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#24322E] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            {loadingBaseline ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-[#D95D1A]" />}
            Check India range
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="min-h-[40px] px-3 rounded-xl text-xs font-semibold text-[#5C6B66] cursor-pointer"
          >
            {expanded ? 'Hide' : 'Show'}
          </button>
        </div>
      </div>

      {showAddQuote && (
        <form
          onSubmit={handleAddQuoteSubmit}
          className="rounded-2xl bg-[#FAF6F0] dark:bg-[#151E1B] p-4 space-y-3"
        >
          <p className="text-xs font-bold text-[#1A2421] dark:text-[#F4F1EA]">
            Save a verified quote from a nearby shop or online retailer
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              list="quote-item-suggestions"
              value={qItemName}
              onChange={(e) => setQItemName(e.target.value)}
              placeholder="Item name (e.g. Toor Dal)"
              className="sm:col-span-4 min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#1E2A26] text-sm"
            />
            <datalist id="quote-item-suggestions">
              {includedItems.map((it) => (
                <option key={it.id} value={it.name} />
              ))}
            </datalist>
            <input
              type="number"
              min="0"
              step="any"
              value={qQty}
              onChange={(e) => setQQty(e.target.value)}
              placeholder="Qty"
              className="sm:col-span-2 min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#1E2A26] text-sm tabular-nums"
            />
            <select
              value={qUnit}
              onChange={(e) => setQUnit(e.target.value)}
              className="sm:col-span-2 min-h-[42px] px-2.5 rounded-xl bg-white dark:bg-[#1E2A26] text-xs"
            >
              {STANDARD_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="0"
              step="any"
              value={qPrice}
              onChange={(e) => setQPrice(e.target.value)}
              placeholder="Total ₹"
              className="sm:col-span-2 min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#1E2A26] text-sm tabular-nums font-semibold"
            />
            <input
              type="text"
              value={qShop}
              onChange={(e) => setQShop(e.target.value)}
              placeholder="Shop (e.g. DMart)"
              className="sm:col-span-2 min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#1E2A26] text-sm"
            />
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="url"
              value={qUrl}
              onChange={(e) => setQUrl(e.target.value)}
              placeholder="Optional retailer product link (https://...)"
              className="flex-1 min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#1E2A26] text-xs"
            />
            <button
              type="submit"
              disabled={savingQuote}
              className="min-h-[40px] px-5 rounded-xl bg-[#0F5C4C] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingQuote ? 'Saving…' : 'Save quote'}
            </button>
          </div>
          {quoteError && (
            <p className="text-xs text-[#9B3E0E] dark:text-[#FFB48C]">{quoteError}</p>
          )}
        </form>
      )}

      {baselineError && (
        <p className="text-xs text-[#9B3E0E] dark:text-[#FFB48C] bg-[#D95D1A]/10 rounded-xl p-3 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {baselineError}
        </p>
      )}

      {baselineDisclaimer && (
        <p className="text-[11px] text-[#5C6B66] dark:text-[#A3B3AE] bg-[#FAF6F0] dark:bg-[#151E1B] rounded-xl p-3 leading-relaxed">
          {baselineDisclaimer}
        </p>
      )}

      {expanded && (
        <div className="space-y-4">
          {/* Shop-by-shop totals */}
          {shopTotals.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-[#5C6B66] dark:text-[#A3B3AE]">
                  Shop-by-shop basket totals (from your saved local quotes)
                </p>
                {comparablePotentialSavings > 0 && (
                  <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    Potential savings: {formatINR(comparablePotentialSavings)}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {shopTotals.map((st, idx) => (
                  <div
                    key={st.shopName}
                    className={`rounded-2xl p-3.5 border ${
                      idx === 0 && st.coveredCount === includedItems.length
                        ? 'bg-[#0F5C4C]/6 border-[#0F5C4C]/30'
                        : 'bg-[#FAF6F0] dark:bg-[#151E1B] border-transparent'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold truncate">{st.shopName}</p>
                      <p className="text-sm font-extrabold tabular-nums text-[#0F5C4C] dark:text-[#5FD1B6]">
                        {formatINR(st.total)}
                      </p>
                    </div>
                    <p className="text-[11px] text-[#5C6B66] mt-1">
                      Covers {st.coveredCount}/{includedItems.length} items · {st.freshCount} checked within {FRESHNESS_DAYS}d
                    </p>
                    {st.missingNames.length > 0 && (
                      <p className="text-[11px] text-[#B94B12] dark:text-[#FFB48C] mt-1 truncate">
                        No quote: {st.missingNames.slice(0, 3).join(', ')}
                        {st.missingNames.length > 3 ? ` +${st.missingNames.length - 3}` : ''}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Per-item quick comparison */}
          {itemComparisons.length > 0 && (
            <div className="divide-y divide-[#1A2421]/6 dark:divide-white/8 rounded-2xl border border-[#1A2421]/8 dark:border-white/8 overflow-hidden">
              {itemComparisons.map(({ item, bestLocal, latestHistory, aiBaseline }) => (
                <div
                  key={item.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1A2421] dark:text-[#F4F1EA]">
                      {item.name}{' '}
                      <span className="text-xs font-normal text-[#5C6B66]">
                        ({item.quantity} {item.unit})
                      </span>
                    </p>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1 text-[#5C6B66] dark:text-[#A3B3AE]">
                      {bestLocal && (
                        <span className={bestLocal.fresh ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : ''}>
                          Local quote ({bestLocal.shopName}): {formatINR(bestLocal.unitPrice)}/{item.unit}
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
                          India range: {formatINR(aiBaseline.lowUnitPrice)}–{formatINR(aiBaseline.highUnitPrice)}/{item.unit} (est.)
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
                        className="min-h-[34px] px-2.5 rounded-lg bg-[#0F5C4C]/10 text-[#0F5C4C] dark:text-[#5FD1B6] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        Use {formatINR(bestLocal.unitPrice)}
                      </button>
                    )}
                    {!bestLocal && latestHistory && (
                      <button
                        type="button"
                        onClick={() => void onApplyQuoteEstimate(item.id, latestHistory.unitPrice, 'history')}
                        className="min-h-[34px] px-2.5 rounded-lg bg-[#FAF6F0] dark:bg-[#24322E] font-semibold cursor-pointer"
                      >
                        Use past {formatINR(latestHistory.unitPrice)}
                      </button>
                    )}
                    {!bestLocal && !latestHistory && aiBaseline && (
                      <button
                        type="button"
                        onClick={() => void onApplyQuoteEstimate(item.id, aiBaseline.estimatedUnitPrice, 'ai')}
                        className="min-h-[34px] px-2.5 rounded-lg bg-[#D95D1A]/10 text-[#9B3E0E] dark:text-[#FFB48C] font-semibold cursor-pointer"
                      >
                        Use est. {formatINR(aiBaseline.estimatedUnitPrice)}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Saved local quotes list for cleanup */}
          {localQuotes.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-[#5C6B66]">
                Saved local quotes ({localQuotes.length})
              </p>
              <div className="flex flex-wrap gap-2">
                {localQuotes.slice(0, 12).map((q) => (
                  <div
                    key={q.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-[11px]"
                  >
                    <span className="font-semibold">{q.itemName}</span>
                    <span className="text-[#5C6B66]">
                      {q.quantity} {q.unit} · {formatINR(q.priceTotal)} @ {q.shopName}
                    </span>
                    <button
                      type="button"
                      onClick={() => void onDeleteLocalQuote(q.id)}
                      aria-label={`Delete quote for ${q.itemName}`}
                      className="text-[#5C6B66] hover:text-[#D95D1A] ml-0.5 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Live retailer check links (BigBasket, JioMart, Amazon India, Google Shopping) */}
          {includedItems.length > 0 && (
            <div className="rounded-2xl bg-[#FAF6F0] dark:bg-[#151E1B] p-3.5 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#1A2421] dark:text-[#F4F1EA]">
                  Check live store prices directly
                </p>
                <select
                  value={activeLinkItem}
                  onChange={(e) => setSelectedRetailerItem(e.target.value)}
                  className="min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-[#1E2A26] text-xs max-w-[240px]"
                >
                  {includedItems.map((it) => (
                    <option key={it.id} value={it.name}>
                      {it.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap gap-2">
                {externalLinks.map((lk) => (
                  <a
                    key={lk.retailer}
                    href={lk.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#1E2A26] text-xs font-semibold text-[#0F5C4C] dark:text-[#5FD1B6] inline-flex items-center gap-1.5 border border-[#1A2421]/8 dark:border-white/10"
                  >
                    {lk.retailer}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ))}
              </div>
              <p className="text-[11px] text-[#5C6B66]">
                Shopping Hisab does not invent live retailer prices or stock availability. Open a store link above, then save any confirmed price as a Local Quote.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
