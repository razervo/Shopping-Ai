import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { TrendingUp, Store, Share2 } from 'lucide-react';
import type { ActualPurchase, Bill, PriceHistoryEntry, ShoppingSession, WhatsAppContact } from '../types';
import { formatDateShort, formatINR } from '../lib/units';
import { computePriceInsights } from '../lib/priceInsights';
import { ShareListSheet } from './ShareListSheet';

export type ReportsDateRange = 'all' | 'month' | '30d' | '90d';

interface ReportsViewProps {
  completedSessions: ShoppingSession[];
  bills?: Bill[];
  priceHistory?: PriceHistoryEntry[];
  onLoadPurchases: (sessionId: string) => Promise<ActualPurchase[]>;
  onRangeChange?: (range: ReportsDateRange) => void;
  whatsappContacts?: WhatsAppContact[];
  onAddWhatsAppContact?: (input: { name: string; phone: string }) => void;
  onDeleteWhatsAppContact?: (id: string) => void;
  onLogExport?: (kind: 'export_csv' | 'export_pdf', summary: string) => Promise<void>;
  onNotify?: (msg: string) => void;
}

const CHART_COLORS = ['#0A5C48', '#E05A16', '#119675', '#F2A93B', '#5B6472', '#8B5A2B'];

export const ReportsView: React.FC<ReportsViewProps> = ({
  completedSessions,
  bills = [],
  priceHistory = [],
  onLoadPurchases,
  onRangeChange,
  whatsappContacts = [],
  onAddWhatsAppContact,
  onDeleteWhatsAppContact,
  onLogExport,
  onNotify,
}) => {
  const [range, setRange] = useState<ReportsDateRange>('all');
  const [shareOpen, setShareOpen] = useState(false);
  const [allPurchases, setAllPurchases] = useState<Record<string, ActualPurchase[]>>({});
  const [loadingDetails, setLoadingDetails] = useState(false);

  const priceInsights = useMemo(() => computePriceInsights(priceHistory), [priceHistory]);

  const filteredSessions = useMemo(() => {
    const now = Date.now();
    const monthPrefix = new Date().toISOString().slice(0, 7);
    return completedSessions.filter((s) => {
      if (range === 'all') return true;
      if (range === 'month') return s.tripDate.startsWith(monthPrefix);
      const days = range === '30d' ? 30 : 90;
      const ms = new Date(`${s.tripDate}T00:00:00`).getTime();
      return !Number.isNaN(ms) && now - ms <= days * 86_400_000;
    });
  }, [completedSessions, range]);

  const loadMissingPurchases = async () => {
    setLoadingDetails(true);
    try {
      const next: Record<string, ActualPurchase[]> = { ...allPurchases };
      for (const s of filteredSessions) {
        if (!next[s.id]) {
          next[s.id] = await onLoadPurchases(s.id);
        }
      }
      setAllPurchases(next);
      return next;
    } finally {
      setLoadingDetails(false);
    }
  };

  const totalSpend = filteredSessions.reduce((s, t) => s + t.finalActualTotal, 0);
  const totalEst = filteredSessions.reduce((s, t) => s + t.estimatedTotal, 0);
  const totalVariance = totalEst - totalSpend;
  const avgTrip = filteredSessions.length > 0 ? totalSpend / filteredSessions.length : 0;

  const monthlyData = useMemo(() => {
    const map = new Map<string, { label: string; estimated: number; actual: number }>();
    for (const s of filteredSessions) {
      const key = s.tripDate.slice(0, 7);
      const cur = map.get(key) || { label: key, estimated: 0, actual: 0 };
      cur.estimated = Number((cur.estimated + s.estimatedTotal).toFixed(2));
      cur.actual = Number((cur.actual + s.finalActualTotal).toFixed(2));
      map.set(key, cur);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v);
  }, [filteredSessions]);

  const tripComparisonData = useMemo(
    () =>
      [...filteredSessions]
        .slice(0, 8)
        .reverse()
        .map((s) => ({
          name: formatDateShort(s.tripDate).replace(/ \d{4}$/, ''),
          estimated: s.estimatedTotal,
          actual: s.finalActualTotal,
        })),
    [filteredSessions],
  );

  const loadedPurchasesList = useMemo(() => {
    const rows: ActualPurchase[] = [];
    for (const s of filteredSessions) {
      if (allPurchases[s.id]) rows.push(...allPurchases[s.id]);
    }
    return rows;
  }, [filteredSessions, allPurchases]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of loadedPurchasesList) {
      if (p.totalPrice <= 0) continue;
      map.set(p.category, (map.get(p.category) || 0) + p.totalPrice);
    }
    return Array.from(map.entries())
      .map(([name, value]) => ({ name, value: Number(value.toFixed(2)) }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [loadedPurchasesList]);

  const frequentItems = useMemo(() => {
    const map = new Map<string, { name: string; count: number; totalSpent: number }>();
    for (const p of loadedPurchasesList) {
      if (p.status === 'pending' || p.status === 'unavailable') continue;
      const key = p.itemName.trim().toLowerCase();
      const cur = map.get(key) || { name: p.itemName, count: 0, totalSpent: 0 };
      cur.count += 1;
      cur.totalSpent += p.totalPrice;
      map.set(key, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count || b.totalSpent - a.totalSpent)
      .slice(0, 8);
  }, [loadedPurchasesList]);

  return (
    <div className="space-y-6 pb-20 lg:pb-8 sm-fade-up">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#111827] dark:text-[#F3F6FA]">
            Reports &amp; Insights
          </h1>
          <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5">
            Track monthly grocery spend, savings, and category breakdowns in ₹
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="super-card p-1 rounded-xl inline-flex overflow-x-auto no-scrollbar">
            {([
              ['month', 'This month'],
              ['30d', '30 days'],
              ['90d', '90 days'],
              ['all', 'All time'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setRange(id);
                  onRangeChange?.(id);
                }}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  range === id
                    ? 'bg-[#0A5C48] text-white'
                    : 'text-[#5B6472] dark:text-[#9CA7B5] hover:text-[#111827] dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {filteredSessions.length > 0 && (
            <button
              type="button"
              onClick={async () => {
                await loadMissingPurchases();
                setShareOpen(true);
              }}
              aria-label="Share or export spending report"
              title="Share & export report"
              className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3.5 rounded-xl bg-white dark:bg-[#151C25] hover:bg-[#F4F6F9] dark:hover:bg-[#1B2430] border border-[#111827]/8 dark:border-white/10 text-[#111827] dark:text-[#F3F6FA] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-colors whitespace-nowrap shrink-0"
            >
              <Share2 className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6] shrink-0" />
              <span className="hidden sm:inline">Share</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
        <div className="super-card rounded-3xl p-5 flex flex-col justify-between">
          <p className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5]">Total expenditure</p>
          <p className="text-2xl font-extrabold tabular-nums text-[#111827] dark:text-[#F3F6FA] mt-1">
            {formatINR(totalSpend)}
          </p>
        </div>
        <div className="super-card rounded-3xl p-5 flex flex-col justify-between">
          <p className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5]">Average trip cost</p>
          <p className="text-2xl font-extrabold tabular-nums text-[#111827] dark:text-[#F3F6FA] mt-1">
            {formatINR(avgTrip)}
          </p>
        </div>
        <div className="super-card rounded-3xl p-5 flex flex-col justify-between">
          <p className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5]">
            {totalVariance >= 0 ? 'Net savings' : 'Overspending'}
          </p>
          <p className={`text-2xl font-extrabold tabular-nums mt-1 ${totalVariance >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#C24A0E] dark:text-[#FFB48C]'}`}>
            {formatINR(Math.abs(totalVariance))}
          </p>
        </div>
        <div className="super-card rounded-3xl p-5 flex flex-col justify-between">
          <p className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5]">Completed trips</p>
          <p className="text-2xl font-extrabold tabular-nums text-[#111827] dark:text-[#F3F6FA] mt-1">
            {filteredSessions.length}
          </p>
        </div>
      </div>

      {filteredSessions.length === 0 ? (
        <div className="super-card rounded-3xl p-10 text-center">
          <p className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA]">No data for this date range</p>
          <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-1">
            Complete a grocery trip to see charts, category spending, and exportable reports.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
            {/* Estimated vs Actual */}
            <div className="super-card rounded-3xl p-6 flex flex-col">
              <h2 className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA] mb-4">
                Estimated vs actual spend
              </h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={tripComparisonData}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.14} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(val) => formatINR(Number(val))} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="estimated" name="Estimated" fill="#94B5AC" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="actual" name="Actual" fill="#0A5C48" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Monthly spending */}
            <div className="super-card rounded-3xl p-6 flex flex-col">
              <h2 className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA] mb-4">
                Monthly grocery expenditure
              </h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyData}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.14} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(val) => formatINR(Number(val))} />
                    <Bar dataKey="actual" name="Actual spend" fill="#E05A16" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Price Jump Alerts & Cheapest Shop Per Item */}
          {(priceInsights.priceJumps.length > 0 || priceInsights.cheapestDeals.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
              <div className="super-card rounded-3xl p-6 space-y-4">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-xl bg-[#E05A16]/12 text-[#C24A0E] dark:text-[#FFB48C] flex items-center justify-center shrink-0">
                    <TrendingUp className="w-4 h-4" />
                  </span>
                  <div>
                    <h2 className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA]">
                      Price jump alerts
                    </h2>
                    <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5]">
                      Recent spikes of 8%+ vs your previous purchase
                    </p>
                  </div>
                </div>

                {priceInsights.priceJumps.length === 0 ? (
                  <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] py-3">
                    No sudden price jumps spotted across your recent purchases.
                  </p>
                ) : (
                  <div className="divide-y divide-[#111827]/7 dark:divide-white/8">
                    {priceInsights.priceJumps.slice(0, 5).map((j) => (
                      <div key={j.groupKey} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate text-[#111827] dark:text-[#F3F6FA]">
                            {j.itemName}
                          </p>
                          <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] truncate tabular-nums">
                            {formatINR(j.previousPrice)} → {formatINR(j.latestPrice)}/{j.baseUnit} · {j.latestShop}
                          </p>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-[#E05A16]/12 text-[#C24A0E] dark:text-[#FFB48C] text-xs font-extrabold tabular-nums shrink-0">
                          +{j.deltaPercent}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="super-card rounded-3xl p-6 space-y-4">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-xl bg-[#0A5C48]/12 text-[#0A5C48] dark:bg-[#5FD1B6]/15 dark:text-[#5FD1B6] flex items-center justify-center shrink-0">
                    <Store className="w-4 h-4" />
                  </span>
                  <div>
                    <h2 className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA]">
                      Cheapest shop per item
                    </h2>
                    <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5]">
                      Normalized unit savings across stores you shopped
                    </p>
                  </div>
                </div>

                {priceInsights.cheapestDeals.length === 0 ? (
                  <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] py-3">
                    Track purchases of the same item at 2+ stores to reveal cheapest shop savings.
                  </p>
                ) : (
                  <div className="divide-y divide-[#111827]/7 dark:divide-white/8">
                    {priceInsights.cheapestDeals.slice(0, 5).map((d) => (
                      <div key={d.groupKey} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate text-[#111827] dark:text-[#F3F6FA]">
                            {d.itemName}
                          </p>
                          <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] truncate tabular-nums">
                            Best @ <strong className="text-[#0A5C48] dark:text-[#5FD1B6]">{d.cheapestShop}</strong> ({formatINR(d.cheapestAvg)}/{d.baseUnit} vs {formatINR(d.highestAvg)} @ {d.highestShop})
                          </p>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 text-xs font-extrabold tabular-nums shrink-0">
                          -{d.savingsPercent}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Category breakdown + Frequent items */}
          <div className="super-card rounded-3xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#111827]/7 dark:border-white/8">
              <div>
                <h2 className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA]">
                  Category breakdown &amp; top items
                </h2>
                <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5 tabular-nums">
                  Analyzes line-item snapshots across {filteredSessions.length} trip{filteredSessions.length === 1 ? '' : 's'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadMissingPurchases()}
                disabled={loadingDetails}
                className="min-h-[42px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#1B2430] text-xs font-semibold text-[#0A5C48] dark:text-[#5FD1B6] cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
              >
                {loadingDetails
                  ? 'Loading…'
                  : loadedPurchasesList.length > 0
                    ? 'Refresh breakdown'
                    : 'Load category breakdown'}
              </button>
            </div>

            {loadedPurchasesList.length > 0 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={categoryBreakdown}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={52}
                        outerRadius={88}
                        paddingAngle={2}
                      >
                        {categoryBreakdown.map((_, idx) => (
                          <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val) => formatINR(Number(val))} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-2">
                    Frequently purchased items
                  </h3>
                  <div className="divide-y divide-[#111827]/7 dark:divide-white/8">
                    {frequentItems.map((fi) => (
                      <div key={fi.name} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate text-[#111827] dark:text-[#F3F6FA]">
                          {fi.name}{' '}
                          <span className="text-xs text-[#5B6472] dark:text-[#9CA7B5] tabular-nums">
                            · {fi.count}x
                          </span>
                        </span>
                        <span className="font-bold tabular-nums text-[#111827] dark:text-[#F3F6FA] shrink-0">
                          {formatINR(fi.totalSpent)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {shareOpen && (
        <ShareListSheet
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          title={`Grocery Spending Report (${range === 'all' ? 'All Time' : range === 'month' ? 'This Month' : range === '30d' ? 'Last 30 Days' : 'Last 90 Days'})`}
          mode="trips_report"
          tripsReport={{
            title: `Grocery Spending Report (${range === 'all' ? 'All Time' : range === 'month' ? 'This Month' : range === '30d' ? 'Last 30 Days' : 'Last 90 Days'})`,
            sessions: filteredSessions,
            purchasesBySession: allPurchases,
          }}
          contacts={whatsappContacts}
          onAddContact={onAddWhatsAppContact}
          onDeleteContact={onDeleteWhatsAppContact}
          onLoadPurchases={onLoadPurchases}
          onLogExport={onLogExport}
          onCopied={onNotify}
        />
      )}
    </div>
  );
};
