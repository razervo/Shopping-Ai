import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Download,
  ChevronLeft,
  ReceiptText,
  TrendingDown,
  TrendingUp,
  Minus,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ScanLine,
  HardDrive,
  ExternalLink,
  Trash2,
  Pencil,
  RotateCcw,
  Share2,
  History as HistoryIcon,
  TrendingUp as TrendIcon,
  Check,
  X,
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  BILL_STATUS_LABELS,
  type ActualPurchase,
  type Bill,
  type BillLineItem,
  type BillStatus,
  type PriceHistoryEntry,
  type ShoppingSession,
  type WhatsAppContact,
} from '../types';
import { formatDateShort, formatINR } from '../lib/units';
import { fromPaise, reconcileBillPaise } from '../lib/money';
import { validateSavedBillMath } from '../lib/billMath';
import { compareActualPurchases } from '../lib/itemComparison';
import { computePriceInsights } from '../lib/priceInsights';
import { buildSessionReportInput } from '../lib/shareList';
import { getLocalReceiptImage } from '../lib/storage';
import { ItemComparisonPanel } from './ItemComparisonPanel';
import { ShareListSheet } from './ShareListSheet';
import { StatusBadge } from './StatusBadge';
import { getBillStatusTone } from '../lib/statusTheme';
import { useBackButtonLayer } from '../lib/navigation';
import type { DeletedTripSnapshot } from '../lib/db';
import { getDaysRemainingInTrash, type TrashedTripSnapshot } from '../lib/tripTrash';

interface HistoryViewProps {
  completedSessions: ShoppingSession[];
  bills: Bill[];
  priceHistory: PriceHistoryEntry[];
  driveConnected: boolean;
  driveTokenExpired: boolean;
  onFetchDriveReceipt?: (fileId: string) => Promise<string>;
  onReconnectDrive?: () => Promise<void>;
  onLoadPurchases: (sessionId: string) => Promise<ActualPurchase[]>;
  onVerifyBill: (bill: Bill) => Promise<void>;
  onUpdateBill?: (bill: Bill, patch: Partial<Pick<Bill, 'status' | 'includedInActual'>>) => Promise<void>;
  onSaveBillEdits?: (
    bill: Bill,
    patch: Partial<
      Pick<
        Bill,
        | 'shopName'
        | 'receiptNumber'
        | 'purchaseDate'
        | 'tax'
        | 'discount'
        | 'otherCharges'
        | 'totalAmount'
        | 'itemsSum'
        | 'lineItems'
        | 'discrepancyFlag'
      >
    >,
  ) => Promise<void>;
  onDeleteBill?: (bill: Bill) => Promise<void>;
  onRequestDeleteTrip?: (trip: ShoppingSession) => void;
  recentlyDeletedTrips?: Array<DeletedTripSnapshot | TrashedTripSnapshot>;
  onRestoreTrip?: (snapshot: DeletedTripSnapshot | TrashedTripSnapshot) => Promise<void>;
  onPermanentDeleteTrip?: (sessionId: string) => Promise<void>;
  onEmptyTrash?: () => Promise<void>;
  onReuseTrip?: (trip: ShoppingSession) => Promise<void>;
  onOpenScanner: () => void;
  onLogExport: (kind: 'export_csv' | 'export_pdf', summary: string) => Promise<void>;
  initialSelectedSession?: ShoppingSession | null;
  onClearSelectedSession?: () => void;
  onTabChange?: (tab: HistoryTab) => void;
  onSelectedSessionChange?: (session: ShoppingSession | null) => void;
  whatsappContacts?: WhatsAppContact[];
  onAddWhatsAppContact?: (input: { name: string; phone: string }) => void;
  onDeleteWhatsAppContact?: (id: string) => void;
  onNotify?: (msg: string) => void;
}

export type HistoryTab = 'trips' | 'prices' | 'bills' | 'trash';

export const HistoryView: React.FC<HistoryViewProps> = ({
  completedSessions,
  bills,
  priceHistory,
  driveConnected,
  driveTokenExpired,
  onFetchDriveReceipt,
  onReconnectDrive,
  onLoadPurchases,
  onVerifyBill,
  onUpdateBill,
  onSaveBillEdits,
  onDeleteBill,
  onRequestDeleteTrip,
  recentlyDeletedTrips = [],
  onRestoreTrip,
  onPermanentDeleteTrip,
  onEmptyTrash,
  onReuseTrip,
  onOpenScanner,
  onLogExport,
  initialSelectedSession,
  onClearSelectedSession,
  onTabChange,
  onSelectedSessionChange,
  whatsappContacts = [],
  onAddWhatsAppContact,
  onDeleteWhatsAppContact,
  onNotify,
}) => {
  const [tab, setTab] = useState<HistoryTab>('trips');
  const [confirmPermanentDeleteId, setConfirmPermanentDeleteId] = useState<string | null>(null);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);
  const [search, setSearch] = useState('');
  const [shopFilter, setShopFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [editingBill, setEditingBill] = useState(false);
  const [editShop, setEditShop] = useState('');
  const [editReceiptNo, setEditReceiptNo] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editTotal, setEditTotal] = useState('');
  const [editTax, setEditTax] = useState('');
  const [editDiscount, setEditDiscount] = useState('');
  const [editOther, setEditOther] = useState('');
  const [editLines, setEditLines] = useState<BillLineItem[]>([]);
  const [savingBillEdit, setSavingBillEdit] = useState(false);
  const [confirmDeleteBill, setConfirmDeleteBill] = useState(false);

  const [selectedSession, setSelectedSession] = useState<ShoppingSession | null>(
    initialSelectedSession || null,
  );
  const [purchasesCache, setPurchasesCache] = useState<Record<string, ActualPurchase[]>>({});
  const [loadingPurchases, setLoadingPurchases] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [tripsShareOpen, setTripsShareOpen] = useState(false);
  const [billsShareOpen, setBillsShareOpen] = useState(false);
  const [selectedPriceKey, setSelectedPriceKey] = useState<string>('');
  const [priceFilter, setPriceFilter] = useState<'all' | 'jumps' | 'deals'>('all');
  const [reusingTripId, setReusingTripId] = useState<string | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<{
    bill: Bill;
    url: string | null;
    source: 'drive' | 'local' | 'none';
    driveNotice?: string;
    loading?: boolean;
  } | null>(null);

  useEffect(() => {
    if (initialSelectedSession) {
      setSelectedSession(initialSelectedSession);
      setTab('trips');
    }
  }, [initialSelectedSession]);

  useEffect(() => {
    onTabChange?.(tab);
  }, [tab, onTabChange]);

  useEffect(() => {
    onSelectedSessionChange?.(selectedSession);
  }, [selectedSession, onSelectedSessionChange]);

  useBackButtonLayer(
    Boolean(selectedSession),
    () => {
      setSelectedSession(null);
      onClearSelectedSession?.();
    },
    'history-trip-detail',
  );

  useBackButtonLayer(
    Boolean(receiptPreview),
    () => setReceiptPreview(null),
    'receipt-preview',
  );

  useEffect(() => {
    if (!selectedSession) return;
    if (purchasesCache[selectedSession.id]) return;
    let cancelled = false;
    setLoadingPurchases(true);
    onLoadPurchases(selectedSession.id)
      .then((rows) => {
        if (!cancelled) {
          setPurchasesCache((prev) => ({ ...prev, [selectedSession.id]: rows }));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPurchases(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSession?.id]);

  const allShops = useMemo(() => {
    const s = new Set<string>();
    completedSessions.forEach((t) => t.shopNames.forEach((sh) => sh && s.add(sh)));
    return Array.from(s).sort();
  }, [completedSessions]);

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return completedSessions.filter((s) => {
      if (shopFilter !== 'all' && !s.shopNames.includes(shopFilter)) return false;
      if (dateFrom && s.tripDate < dateFrom) return false;
      if (dateTo && s.tripDate > dateTo) return false;
      if (q && !`${s.title} ${s.shopNames.join(' ')} ${s.tripDate}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [completedSessions, shopFilter, dateFrom, dateTo, search]);

  // Group price history strictly by itemKey + baseUnit so incompatible units are never mixed
  const priceGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        groupKey: string;
        itemName: string;
        category: string;
        baseUnit: string;
        entries: PriceHistoryEntry[];
        latest: number;
        previous: number | null;
        lowest: number;
        highest: number;
        average: number;
        shopComparison: Array<{ shop: string; avgPrice: number; count: number }>;
      }
    >();

    const byKey = new Map<string, PriceHistoryEntry[]>();
    for (const entry of priceHistory) {
      const k = `${entry.itemKey}__${entry.baseUnit}`;
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k)!.push(entry);
    }

    byKey.forEach((entries, groupKey) => {
      const sorted = [...entries].sort((a, b) => b.purchasedDate.localeCompare(a.purchasedDate));
      const vals = sorted.map((e) => e.pricePerBaseUnit);
      const lowest = Math.min(...vals);
      const highest = Math.max(...vals);
      const average = Number((vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(2));
      const shopMap = new Map<string, number[]>();
      for (const e of sorted) {
        const sh = e.shopName || 'Unspecified';
        if (!shopMap.has(sh)) shopMap.set(sh, []);
        shopMap.get(sh)!.push(e.pricePerBaseUnit);
      }
      const shopComparison = Array.from(shopMap.entries())
        .map(([shop, prices]) => ({
          shop,
          avgPrice: Number((prices.reduce((a, b) => a + b, 0) / prices.length).toFixed(2)),
          count: prices.length,
        }))
        .sort((a, b) => a.avgPrice - b.avgPrice);

      map.set(groupKey, {
        groupKey,
        itemName: sorted[0].itemName,
        category: sorted[0].category,
        baseUnit: sorted[0].baseUnit,
        entries: sorted,
        latest: sorted[0].pricePerBaseUnit,
        previous: sorted.length > 1 ? sorted[1].pricePerBaseUnit : null,
        lowest,
        highest,
        average,
        shopComparison,
      });
    });

    const q = search.trim().toLowerCase();
    return Array.from(map.values())
      .filter((g) => !q || g.itemName.toLowerCase().includes(q) || g.category.toLowerCase().includes(q))
      .sort((a, b) => b.entries.length - a.entries.length || a.itemName.localeCompare(b.itemName));
  }, [priceHistory, search]);

  const priceInsights = useMemo(() => computePriceInsights(priceHistory), [priceHistory]);

  const visiblePriceGroups = useMemo(() => {
    if (priceFilter === 'jumps') {
      return priceGroups.filter((g) => priceInsights.jumpGroupKeys.has(g.groupKey));
    }
    if (priceFilter === 'deals') {
      return priceGroups.filter((g) => priceInsights.multiShopDealKeys.has(g.groupKey));
    }
    return priceGroups;
  }, [priceGroups, priceFilter, priceInsights]);

  const activePriceGroup =
    visiblePriceGroups.find((g) => g.groupKey === selectedPriceKey) || visiblePriceGroups[0] || null;

  const openReceiptPreview = async (bill: Bill) => {
    setReceiptPreview({ bill, url: null, source: 'none', loading: true });

    // 1. Prefer personal Google Drive when linked & active
    if (bill.driveFileId && onFetchDriveReceipt && driveConnected && !driveTokenExpired) {
      try {
        const objectUrl = await onFetchDriveReceipt(bill.driveFileId);
        setReceiptPreview({ bill, url: objectUrl, source: 'drive', loading: false });
        return;
      } catch (err) {
        const localUrl = bill.receiptId ? await getLocalReceiptImage(bill.receiptId) : null;
        setReceiptPreview({
          bill,
          url: localUrl,
          source: localUrl ? 'local' : 'none',
          loading: false,
          driveNotice:
            err instanceof Error
              ? err.message
              : 'Reconnect Google Drive to load this receipt from your cloud folder.',
        });
        return;
      }
    }

    // 2. Fallback to device IndexedDB cache
    const localUrl = bill.receiptId ? await getLocalReceiptImage(bill.receiptId) : null;
    const needsDriveReconnect = Boolean(bill.driveFileId && (!driveConnected || driveTokenExpired));
    setReceiptPreview({
      bill,
      url: localUrl,
      source: localUrl ? 'local' : 'none',
      loading: false,
      driveNotice: needsDriveReconnect
        ? 'This bill is backed up in your personal Google Drive. Reconnect Google Drive to download or preview it here.'
        : undefined,
    });
  };

  // Trip Detail View
  if (selectedSession) {
    const rows = purchasesCache[selectedSession.id] || [];
    const sessionBills = bills.filter((b) => b.sessionId === selectedSession.id);
    const saved = selectedSession.savingsOrOverspend >= 0;

    return (
      <div className="space-y-5 pb-20 lg:pb-6">
        <button
          type="button"
          onClick={() => {
            setSelectedSession(null);
            onClearSelectedSession?.();
          }}
          className="inline-flex items-center gap-1.5 min-h-[42px] px-3 rounded-xl text-sm font-semibold text-[#0A5C48] dark:text-[#5FD1B6] hover:bg-white dark:hover:bg-[#151C25] cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
          Back to history
        </button>

        <div className="super-card rounded-3xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold text-[#111827] dark:text-[#F3F6FA]">
                {selectedSession.title}
              </h2>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-1">
                {formatDateShort(selectedSession.tripDate)}
                {selectedSession.shopNames.length > 0 ? ` · ${selectedSession.shopNames.join(', ')}` : ''}
                {` · ${selectedSession.purchasedCount} purchased, ${selectedSession.pendingCount} pending`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  if (!purchasesCache[selectedSession.id]) {
                    try {
                      const data = await onLoadPurchases(selectedSession.id);
                      setPurchasesCache((prev) => ({ ...prev, [selectedSession.id]: data }));
                    } catch {
                      // Share summary even if itemized load fails
                    }
                  }
                  setShareOpen(true);
                }}
                aria-label="Share or download trip"
                title="Share & download trip"
                className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3.5 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Share</span>
              </button>
              {onReuseTrip && (
                <button
                  type="button"
                  disabled={reusingTripId === selectedSession.id}
                  onClick={async () => {
                    setReusingTripId(selectedSession.id);
                    try {
                      await onReuseTrip(selectedSession);
                    } finally {
                      setReusingTripId(null);
                    }
                  }}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#0A5C48]/10 hover:bg-[#0A5C48]/16 dark:bg-[#5FD1B6]/15 text-[#0A5C48] dark:text-[#5FD1B6] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  {reusingTripId === selectedSession.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="w-3.5 h-3.5" />
                  )}
                  Reuse trip
                </button>
              )}
              {onRequestDeleteTrip && (
                <button
                  type="button"
                  onClick={() => onRequestDeleteTrip(selectedSession)}
                  className="min-h-[42px] px-3.5 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-500/15 dark:hover:bg-red-500/25 border border-red-200 dark:border-red-400/30 text-xs font-semibold text-red-700 dark:text-red-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Trip
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-4 border-t border-[#111827]/8 dark:border-white/10">
            <div>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5]">Estimated</p>
              <p className="text-lg font-bold tabular-nums">{formatINR(selectedSession.estimatedTotal)}</p>
            </div>
            <div>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5]">Final actual</p>
              <p className="text-lg font-bold tabular-nums">{formatINR(selectedSession.finalActualTotal)}</p>
            </div>
            <div>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5]">{saved ? 'Saved' : 'Overspent'}</p>
              <p className={`text-lg font-bold tabular-nums ${saved ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#B94B12] dark:text-[#FFB48C]'}`}>
                {formatINR(Math.abs(selectedSession.savingsOrOverspend))}
              </p>
            </div>
          </div>
          {selectedSession.finalAdjustmentNote && (
            <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5]">
              Adjustment note: {selectedSession.finalAdjustmentNote}
            </p>
          )}
        <ShareListSheet
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          title={selectedSession.title || 'Completed Trip'}
          mode="completed_trip"
          completedSession={selectedSession}
          completedReport={buildSessionReportInput(selectedSession, rows, sessionBills)}
          contacts={whatsappContacts}
          onAddContact={onAddWhatsAppContact}
          onDeleteContact={onDeleteWhatsAppContact}
          onLoadPurchases={onLoadPurchases}
          onLogExport={onLogExport}
          onCopied={onNotify}
        />
        </div>

        <section>
          {loadingPurchases ? (
            <div className="bg-white dark:bg-[#151C25] rounded-3xl p-8 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-[#0A5C48]" />
            </div>
          ) : rows.length === 0 ? (
            <div className="bg-white dark:bg-[#151C25] rounded-3xl p-6 text-center text-xs text-[#5B6472] dark:text-[#9CA7B5]">
              No line-item snapshots found for this trip.
            </div>
          ) : (
            <ItemComparisonPanel
              summary={compareActualPurchases(rows, sessionBills)}
              title="Item-by-item spending comparison (locked snapshot)"
            />
          )}
        </section>

        {sessionBills.length > 0 && (
          <section>
            <h3 className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA] mb-2.5">
              Attached bills ({sessionBills.length})
            </h3>
            <div className="bg-white dark:bg-[#151C25] rounded-3xl shadow-sm divide-y divide-[#111827]/6 dark:divide-white/8 overflow-hidden">
              {sessionBills.map((b) => {
                const mathCheck = validateSavedBillMath(b);
                const billTone = getBillStatusTone(b.status, mathCheck.status);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => void openReceiptPreview(b)}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F4F6F9]/60 dark:hover:bg-white/5 cursor-pointer"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-semibold truncate">{b.shopName || 'Store bill'}</p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-[#5B6472] dark:text-[#9CA7B5]">{b.purchaseDate}</span>
                        <StatusBadge
                          tone={billTone}
                          label={BILL_STATUS_LABELS[b.status]}
                          iconVariant={billTone === 'pending' ? 'alert' : 'default'}
                        />
                        {mathCheck.status === 'mismatch' && b.status !== 'excluded' && b.status !== 'duplicate' && b.status !== 'void' && (
                          <StatusBadge
                            tone="error"
                            label={`Mismatch ${mathCheck.difference > 0 ? '+' : ''}₹${mathCheck.difference.toFixed(2)}`}
                          />
                        )}
                      </div>
                    </div>
                    <p className="text-sm font-bold tabular-nums shrink-0">{formatINR(b.totalAmount)}</p>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-20 lg:pb-6">
      {/* Sub-navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="bg-white dark:bg-[#151C25] p-1 rounded-2xl shadow-sm inline-grid grid-cols-4 gap-1 w-full sm:w-auto">
          {[
            { id: 'trips' as const, label: `Trips (${completedSessions.length})`, shortLabel: 'Trips', activeCls: 'bg-indigo-600 text-white shadow-xs', Icon: HistoryIcon },
            { id: 'prices' as const, label: 'Prices', shortLabel: 'Prices', activeCls: 'bg-sky-600 text-white shadow-xs', Icon: TrendIcon },
            { id: 'bills' as const, label: `Bills (${bills.length})`, shortLabel: 'Bills', activeCls: 'bg-emerald-600 text-white shadow-xs', Icon: ReceiptText },
            { id: 'trash' as const, label: `Trash${recentlyDeletedTrips.length > 0 ? ` (${recentlyDeletedTrips.length})` : ''}`, shortLabel: 'Trash', activeCls: 'bg-rose-600 text-white shadow-xs', Icon: Trash2 },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[40px] px-2.5 sm:px-3.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer inline-flex items-center justify-center gap-1.5 transition-colors ${
                tab === t.id
                  ? t.activeCls
                  : 'text-[#5B6472] dark:text-[#9CA7B5] hover:bg-[#F4F6F9] dark:hover:bg-white/5'
              }`}
            >
              <t.Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{t.label}</span>
              <span className="sm:hidden">{t.id === 'trash' && recentlyDeletedTrips.length > 0 ? `${t.shortLabel} (${recentlyDeletedTrips.length})` : t.shortLabel}</span>
            </button>
          ))}
        </div>

        {tab === 'trips' && !selectedSession && completedSessions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setTripsShareOpen(true)}
              aria-label="Share or export trips report"
              title="Share & export trips report"
              className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3.5 rounded-xl bg-white dark:bg-[#151C25] hover:bg-[#F4F6F9] dark:hover:bg-[#1B2430] border border-[#111827]/8 dark:border-white/10 text-[#111827] dark:text-[#F3F6FA] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-colors whitespace-nowrap shrink-0"
            >
              <Share2 className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6] shrink-0" />
              <span className="hidden sm:inline">Share</span>
            </button>
          </div>
        )}

        {tab === 'bills' && (
          <div className="flex flex-wrap gap-2">
            {bills.length > 0 && (
              <button
                type="button"
                onClick={() => setBillsShareOpen(true)}
                aria-label="Share or export bills report"
                title="Share & export bills report"
                className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3.5 rounded-xl bg-white dark:bg-[#151C25] hover:bg-[#F4F6F9] dark:hover:bg-[#1B2430] border border-[#111827]/8 dark:border-white/10 text-[#111827] dark:text-[#F3F6FA] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-colors whitespace-nowrap shrink-0"
              >
                <Share2 className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6] shrink-0" />
                <span className="hidden sm:inline">Share</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenScanner}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <ScanLine className="w-3.5 h-3.5" />
              Scan bill
            </button>
          </div>
        )}
      </div>

      {/* Search & filters */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
        <div className="relative sm:col-span-5">
          <Search className="w-4 h-4 text-[#5B6472] dark:text-[#9CA7B5] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tab === 'prices' ? 'Search item price history' : 'Search trips or shop'}
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white dark:bg-[#151C25] text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-[#0A5C48]/30"
          />
        </div>
        {tab === 'trips' && (
          <>
            <select
              value={shopFilter}
              onChange={(e) => setShopFilter(e.target.value)}
              className="sm:col-span-3 min-h-[44px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] shadow-sm"
            >
              <option value="all">All shops</option>
              {allShops.map((sh) => (
                <option key={sh} value={sh}>{sh}</option>
              ))}
            </select>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="From date"
              className="sm:col-span-2 min-h-[44px] px-2.5 rounded-xl bg-white dark:bg-[#151C25] text-xs shadow-sm"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="To date"
              className="sm:col-span-2 min-h-[44px] px-2.5 rounded-xl bg-white dark:bg-[#151C25] text-xs shadow-sm"
            />
          </>
        )}
      </div>

      {/* Trash Bin (30-day persistent recovery, stays in place on restore) */}
      {tab === 'trash' && (
        <div className="space-y-4">
          <div className="rounded-3xl bg-white dark:bg-[#151C25] border border-rose-200/70 dark:border-rose-900/40 p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-[#111827] dark:text-[#F3F6FA] flex items-center gap-2">
                  <Trash2 className="w-4.5 h-4.5 text-rose-600 dark:text-rose-400" />
                  Trash Bin
                </h2>
                <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5">
                  Deleted trips stay recoverable for 30 days. Restoring keeps you right on this page.
                </p>
              </div>
              {recentlyDeletedTrips.length > 0 && onEmptyTrash && (
                confirmEmptyTrash ? (
                  <div className="inline-flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300">Empty all?</span>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmEmptyTrash(false);
                        void onEmptyTrash();
                      }}
                      className="min-h-[34px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmEmptyTrash(false)}
                      className="min-h-[34px] px-2.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmEmptyTrash(true)}
                    className="min-h-[36px] px-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/50 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Empty Trash
                  </button>
                )
              )}
            </div>

            {recentlyDeletedTrips.length === 0 ? (
              <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-8 text-center">
                <Trash2 className="w-7 h-7 text-[#9CA7B5] mx-auto mb-2" />
                <p className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA]">Trash is empty</p>
                <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-1">
                  Trips you delete appear here for 30 days in case you change your mind.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#111827]/8 dark:divide-white/8">
                {recentlyDeletedTrips.map((snap) => {
                  const expiresAt =
                    'expiresAt' in snap && typeof snap.expiresAt === 'number'
                      ? snap.expiresAt
                      : (snap.deletedAtMs || Date.now()) + 30 * 24 * 60 * 60 * 1000;
                  const daysLeft = getDaysRemainingInTrash(expiresAt);
                  const confirming = confirmPermanentDeleteId === snap.session.id;
                  return (
                    <div
                      key={snap.session.id}
                      className="py-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA] truncate">
                          {snap.session.title}
                        </p>
                        <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5 tabular-nums truncate">
                          {formatDateShort(snap.session.tripDate)} · {snap.session.status === 'completed' ? 'Completed' : 'Unfinished'} · {snap.bills.length} bill{snap.bills.length === 1 ? '' : 's'} · Expires in {daysLeft} day{daysLeft === 1 ? '' : 's'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {confirming ? (
                          <>
                            <button
                              type="button"
                              aria-label={`Confirm permanently delete ${snap.session.title}`}
                              onClick={() => {
                                setConfirmPermanentDeleteId(null);
                                void onPermanentDeleteTrip?.(snap.session.id);
                              }}
                              className="min-h-[36px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Delete
                            </button>
                            <button
                              type="button"
                              aria-label="Cancel permanent delete"
                              onClick={() => setConfirmPermanentDeleteId(null)}
                              className="w-9 h-9 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-[#5B6472] flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </>
                        ) : (
                          <>
                            {onRestoreTrip && (
                              <button
                                type="button"
                                onClick={() => void onRestoreTrip(snap)}
                                title="Restore trip"
                                aria-label={`Restore ${snap.session.title}`}
                                className="min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Restore
                              </button>
                            )}
                            {onPermanentDeleteTrip && (
                              <button
                                type="button"
                                title="Delete forever"
                                aria-label={`Delete ${snap.session.title} forever`}
                                onClick={() => setConfirmPermanentDeleteId(snap.session.id)}
                                className="w-9 h-9 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 border border-rose-200/70 dark:border-rose-800/40 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Trips list */}
      {tab === 'trips' && (
        <div className="space-y-4">
          {recentlyDeletedTrips.length > 0 && (
            <button
              type="button"
              onClick={() => setTab('trash')}
              className="w-full rounded-2xl bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100/80 dark:hover:bg-amber-950/45 border border-amber-200/80 dark:border-amber-700/40 px-4 py-2.5 flex items-center justify-between gap-2 text-xs font-bold text-amber-900 dark:text-amber-200 cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                {recentlyDeletedTrips.length} deleted trip{recentlyDeletedTrips.length === 1 ? '' : 's'} in Trash (kept 30 days)
              </span>
              <span className="text-amber-800 dark:text-amber-300">Open Trash →</span>
            </button>
          )}

          {filteredSessions.length === 0 ? (
            <div className="bg-white dark:bg-[#151C25] rounded-3xl p-8 shadow-sm text-center">
              <p className="text-sm font-semibold text-[#111827] dark:text-[#F3F6FA]">
                No completed shopping trips found
              </p>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-1">
                Complete a shopping trip to preserve its final bills, purchases, and savings permanently here.
              </p>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#151C25] rounded-3xl shadow-sm divide-y divide-[#111827]/6 dark:divide-white/8 overflow-hidden">
              {filteredSessions.map((trip) => (
                <div
                  key={trip.id}
                  className="px-5 py-4 flex items-center justify-between gap-3 hover:bg-[#F4F6F9]/60 dark:hover:bg-white/5"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedSession(trip)}
                    className="min-w-0 flex-1 flex items-center justify-between gap-4 text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-[#111827] dark:text-[#F3F6FA] truncate">
                          {trip.title}
                        </p>
                        <StatusBadge tone="completed" label="Completed" />
                      </div>
                      <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5 truncate">
                        {formatDateShort(trip.tripDate)} · {trip.purchasedCount} items · Est. {formatINR(trip.estimatedTotal)}
                        {trip.shopNames.length > 0 ? ` · ${trip.shopNames.join(', ')}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-base font-bold tabular-nums text-[#111827] dark:text-[#F3F6FA]">
                        {formatINR(trip.finalActualTotal)}
                      </p>
                      <p className={`text-xs font-semibold tabular-nums ${trip.savingsOrOverspend >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-300'}`}>
                        {trip.savingsOrOverspend >= 0
                          ? `Saved ${formatINR(trip.savingsOrOverspend)}`
                          : `Over ${formatINR(Math.abs(trip.savingsOrOverspend))}`}
                      </p>
                    </div>
                  </button>
                  {onReuseTrip && (
                    <button
                      type="button"
                      disabled={reusingTripId === trip.id}
                      onClick={async () => {
                        setReusingTripId(trip.id);
                        try {
                          await onReuseTrip(trip);
                        } finally {
                          setReusingTripId(null);
                        }
                      }}
                      title="Reuse items in a new trip"
                      aria-label={`Reuse trip ${trip.title}`}
                      className="min-h-[38px] px-2.5 rounded-xl flex items-center justify-center gap-1 text-xs font-semibold text-[#0A5C48] dark:text-[#5FD1B6] hover:bg-[#0A5C48]/10 dark:hover:bg-[#5FD1B6]/15 shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {reusingTripId === trip.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="w-3.5 h-3.5" />
                      )}
                      <span className="hidden sm:inline">Reuse</span>
                    </button>
                  )}
                  {onRequestDeleteTrip && (
                    <button
                      type="button"
                      onClick={() => onRequestDeleteTrip(trip)}
                      aria-label={`Delete trip ${trip.title}`}
                      className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/15 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Price History Tab */}
      {tab === 'prices' && (
        priceGroups.length === 0 ? (
          <div className="bg-white dark:bg-[#151C25] rounded-3xl p-8 shadow-sm text-center">
            <p className="text-sm font-semibold">No price history yet</p>
            <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-1">
              Prices are automatically normalized (e.g. ₹50 per 500 g = ₹100/kg) every time you complete a trip.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {([
                ['all', `All items (${priceGroups.length})`],
                ['jumps', `Price jumps (${priceInsights.priceJumps.length})`],
                ['deals', `Multi-shop deals (${priceInsights.cheapestDeals.length})`],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPriceFilter(id)}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                    priceFilter === id
                      ? 'bg-[#0A5C48] text-white'
                      : 'bg-white dark:bg-[#151C25] text-[#5B6472] dark:text-[#9CA7B5] shadow-sm'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {visiblePriceGroups.length === 0 ? (
              <div className="bg-white dark:bg-[#151C25] rounded-3xl p-8 shadow-sm text-center text-xs text-[#5B6472] dark:text-[#9CA7B5]">
                No items match this filter yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-5 bg-white dark:bg-[#151C25] rounded-3xl shadow-sm divide-y divide-[#111827]/6 dark:divide-white/8 overflow-hidden">
                  {visiblePriceGroups.map((g) => {
                    const selected = activePriceGroup?.groupKey === g.groupKey;
                    const diff = g.previous !== null ? g.latest - g.previous : 0;
                    const hasJump = priceInsights.jumpGroupKeys.has(g.groupKey);
                    const bestShop = g.shopComparison.length >= 2 ? g.shopComparison[0] : null;
                    return (
                      <button
                        key={g.groupKey}
                        type="button"
                        onClick={() => setSelectedPriceKey(g.groupKey)}
                        className={`w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer ${
                          selected ? 'bg-[#0A5C48]/8 dark:bg-[#5FD1B6]/10' : 'hover:bg-[#F4F6F9]/60 dark:hover:bg-white/5'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-sm font-semibold truncate">{g.itemName}</p>
                            {hasJump && (
                              <span className="px-1.5 py-0.5 rounded bg-[#E05A16]/15 text-[#B94B12] dark:text-[#FFB48C] text-[10px] font-bold">
                                Jump
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] truncate">
                            {g.category} · {g.entries.length} record{g.entries.length === 1 ? '' : 's'}
                            {bestShop ? ` · Best: ${bestShop.shop}` : ''}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-bold tabular-nums">
                            {formatINR(g.latest)}/{g.baseUnit}
                          </p>
                          {g.previous !== null && (
                            <p className={`text-xs inline-flex items-center gap-0.5 tabular-nums ${
                              diff < 0 ? 'text-emerald-700 dark:text-emerald-400' : diff > 0 ? 'text-[#B94B12] dark:text-[#FFB48C]' : 'text-[#5B6472] dark:text-[#9CA7B5]'
                            }`}>
                              {diff < 0 ? <TrendingDown className="w-3 h-3" /> : diff > 0 ? <TrendingUp className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                              {diff === 0 ? 'Same' : `${diff > 0 ? '+' : ''}${formatINR(diff)}`}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

            {activePriceGroup && (
              <div className="lg:col-span-7 super-card rounded-3xl p-6 space-y-5">
                <div>
                  <h3 className="text-lg font-extrabold text-[#111827] dark:text-[#F3F6FA]">
                    {activePriceGroup.itemName}
                  </h3>
                  <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5">
                    Normalized per {activePriceGroup.baseUnit} · compatible units only
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { label: 'Current', value: activePriceGroup.latest },
                    { label: 'Lowest', value: activePriceGroup.lowest },
                    { label: 'Highest', value: activePriceGroup.highest },
                    { label: 'Average', value: activePriceGroup.average },
                  ].map((m) => (
                    <div key={m.label} className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3">
                      <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5]">{m.label}</p>
                      <p className="text-base font-bold tabular-nums mt-0.5">
                        {formatINR(m.value)}/{activePriceGroup.baseUnit}
                      </p>
                    </div>
                  ))}
                </div>

                {activePriceGroup.entries.length >= 2 && (
                  <div className="h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={[...activePriceGroup.entries].reverse().map((e) => ({
                          date: formatDateShort(e.purchasedDate),
                          price: e.pricePerBaseUnit,
                        }))}
                      >
                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                        <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(val) => [`₹${val}/${activePriceGroup.baseUnit}`, 'Price']} />
                        <Line type="monotone" dataKey="price" stroke="#0F5C4C" strokeWidth={2.5} dot={{ r: 4, fill: '#D95D1A' }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}

                <div>
                  <h4 className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-2">Shop comparison</h4>
                  <div className="space-y-2">
                    {activePriceGroup.shopComparison.map((sc, idx) => (
                      <div key={sc.shop} className="flex items-center justify-between text-sm py-1.5 border-b border-[#111827]/6 dark:border-white/8 last:border-0">
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="truncate">{sc.shop} ({sc.count}x)</span>
                          {idx === 0 && activePriceGroup.shopComparison.length > 1 && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 text-[10px] font-bold shrink-0">
                              Cheapest
                            </span>
                          )}
                        </span>
                        <span className="font-bold tabular-nums shrink-0">{formatINR(sc.avgPrice)}/{activePriceGroup.baseUnit}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
              </div>
            )}
          </div>
        )
      )}

      {/* Bills Tab */}
      {tab === 'bills' && (
        bills.length === 0 ? (
          <div className="bg-white dark:bg-[#151C25] rounded-3xl p-8 shadow-sm text-center">
            <ReceiptText className="w-8 h-8 text-[#5B6472] dark:text-[#9CA7B5] mx-auto mb-2" />
            <p className="text-sm font-semibold">No scanned bills yet</p>
            <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-1">
              Scan grocery receipts during or after shopping to keep digital records and verify totals.
            </p>
          </div>
        ) : (
          <div className="bg-white dark:bg-[#151C25] rounded-3xl shadow-sm divide-y divide-[#111827]/6 dark:divide-white/8 overflow-hidden">
            {bills.map((b) => {
              const mathCheck = validateSavedBillMath(b);
              const excluded = b.includedInActual === false || b.status === 'duplicate' || b.status === 'void' || b.status === 'excluded';
              const billTone = getBillStatusTone(b.status, mathCheck.status);
              return (
                <div key={b.id} className="px-5 py-4 flex items-center justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => void openReceiptPreview(b)}
                    className="text-left min-w-0 flex-1 cursor-pointer space-y-1"
                  >
                    <p className="text-sm font-semibold truncate flex items-center gap-2">
                      <span>{b.shopName || 'Store receipt'}</span>
                      {b.receiptNumber && (
                        <span className="text-[11px] font-normal text-[#5B6472] dark:text-[#9CA7B5]">#{b.receiptNumber}</span>
                      )}
                    </p>
                    <div className="text-xs text-[#5B6472] dark:text-[#9CA7B5] flex flex-wrap items-center gap-1.5">
                      <span>{formatDateShort(b.purchaseDate)} · {b.lineItems.length} items</span>
                      <StatusBadge
                        tone={billTone}
                        label={BILL_STATUS_LABELS[b.status]}
                        iconVariant={billTone === 'pending' ? 'alert' : 'default'}
                      />
                      {!excluded && (
                        <StatusBadge
                          tone={
                            mathCheck.status === 'passed'
                              ? 'completed'
                              : mathCheck.varianceLevel === 'minor'
                              ? 'pending'
                              : 'error'
                          }
                          label={
                            mathCheck.status === 'passed'
                              ? 'Bill OK'
                              : mathCheck.varianceLevel === 'minor'
                              ? `Small diff ${mathCheck.difference > 0 ? '+' : ''}₹${mathCheck.difference.toFixed(2)}`
                              : `Check total ${mathCheck.difference > 0 ? '+' : ''}₹${mathCheck.difference.toFixed(2)}`
                          }
                        />
                      )}
                      {b.driveFileId && (
                        <span className="inline-flex items-center gap-0.5 text-[#0A5C48] dark:text-[#5FD1B6] font-semibold">
                          <HardDrive className="w-3 h-3" />
                          Drive
                        </span>
                      )}
                    </div>
                  </button>
                  <div className="flex items-center gap-3 shrink-0">
                    <p className={`text-base font-bold tabular-nums ${excluded ? 'line-through opacity-60' : ''}`}>
                      {formatINR(b.totalAmount)}
                    </p>
                    {b.status !== 'verified' &&
                      !excluded &&
                      mathCheck.varianceLevel !== 'major' && (
                        <button
                          type="button"
                          onClick={() => void onVerifyBill(b)}
                          className="min-h-[36px] px-3 rounded-lg bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Verify
                        </button>
                      )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* Receipt Preview Modal */}
      {receiptPreview && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-[#151C25] rounded-3xl p-5 max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold">
                  {receiptPreview.bill.shopName || 'Receipt'}
                  {receiptPreview.bill.receiptNumber ? ` #${receiptPreview.bill.receiptNumber}` : ''}
                </h3>
                <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5]">
                  {formatDateShort(receiptPreview.bill.purchaseDate)} · {BILL_STATUS_LABELS[receiptPreview.bill.status]}
                  {receiptPreview.bill.driveFileId ? ' · Backed up on Drive' : ' · Device cache'}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {onSaveBillEdits && !editingBill && (
                  <button
                    type="button"
                    onClick={() => {
                      const b = receiptPreview.bill;
                      setEditShop(b.shopName || '');
                      setEditReceiptNo(b.receiptNumber || '');
                      setEditDate(b.purchaseDate || '');
                      setEditTotal(String(b.totalAmount || 0));
                      setEditTax(String(b.tax || 0));
                      setEditDiscount(String(b.discount || 0));
                      setEditOther(String(b.otherCharges || 0));
                      setEditLines(b.lineItems.map((li) => ({ ...li })));
                      setEditingBill(true);
                    }}
                    className="min-h-[38px] px-3 rounded-xl bg-[#0A5C48]/10 text-[#0A5C48] dark:text-[#5FD1B6] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditingBill(false);
                    setConfirmDeleteBill(false);
                    setReceiptPreview(null);
                  }}
                  className="min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#1B2430] text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            {receiptPreview.loading ? (
              <div className="py-10 flex justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#0A5C48]" />
              </div>
            ) : receiptPreview.url ? (
              receiptPreview.url.startsWith('data:application/pdf') ||
              (receiptPreview.source === 'drive' && receiptPreview.bill.driveWebViewLink) ? (
                <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-4 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-[#5B6472] dark:text-[#9CA7B5]">
                    {receiptPreview.source === 'drive' ? 'Loaded from personal Google Drive' : 'Saved PDF receipt'}
                  </span>
                  <div className="flex gap-2">
                    <a
                      href={receiptPreview.url}
                      download={`receipt-${receiptPreview.bill.purchaseDate}`}
                      className="min-h-[38px] px-3 rounded-xl bg-[#0A5C48] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </a>
                    {receiptPreview.bill.driveWebViewLink && (
                      <a
                        href={receiptPreview.bill.driveWebViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#1B2430] text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        Open in Drive
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              ) : (
                <img
                  src={receiptPreview.url}
                  alt="Saved receipt"
                  className="w-full rounded-2xl max-h-72 object-contain bg-[#F4F6F9]"
                />
              )
            ) : (
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] bg-[#F4F6F9] dark:bg-[#0D1218] rounded-xl p-3">
                Receipt file is not cached on this device. Extracted totals and line items remain synced below.
              </p>
            )}

            {receiptPreview.driveNotice && (
              <div className="rounded-xl bg-[#E05A16]/10 text-[#9B3E0E] dark:text-[#FFB48C] p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span>{receiptPreview.driveNotice}</span>
                {onReconnectDrive && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onReconnectDrive();
                      await openReceiptPreview(receiptPreview.bill);
                    }}
                    className="min-h-[36px] px-3 rounded-lg bg-[#E05A16] text-white font-semibold shrink-0 cursor-pointer"
                  >
                    Reconnect Drive
                  </button>
                )}
              </div>
            )}

            {editingBill ? (
              <div className="space-y-3 rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={editShop}
                    onChange={(e) => setEditShop(e.target.value)}
                    placeholder="Shop name"
                    className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-sm font-medium"
                  />
                  <input
                    type="text"
                    value={editReceiptNo}
                    onChange={(e) => setEditReceiptNo(e.target.value)}
                    placeholder="Receipt no."
                    className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-sm"
                  />
                  <input
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-xs"
                  />
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={editTotal}
                    onChange={(e) => setEditTotal(e.target.value)}
                    placeholder="Total ₹"
                    className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-sm font-bold tabular-nums"
                  />
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={editTax}
                    onChange={(e) => setEditTax(e.target.value)}
                    placeholder="Tax / GST ₹"
                    className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-xs tabular-nums"
                  />
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={editDiscount}
                    onChange={(e) => setEditDiscount(e.target.value)}
                    placeholder="Discount ₹"
                    className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-xs tabular-nums"
                  />
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={editOther}
                    onChange={(e) => setEditOther(e.target.value)}
                    placeholder="Other / round-off ₹"
                    className="sm:col-span-2 min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-2 max-h-52 overflow-y-auto">
                  {editLines.map((li, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                      <input
                        type="text"
                        value={li.name}
                        onChange={(e) =>
                          setEditLines((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)),
                          )
                        }
                        className="col-span-6 min-h-[36px] px-2 rounded-lg bg-white dark:bg-[#151C25] text-xs"
                      />
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={li.totalPrice}
                        onChange={(e) =>
                          setEditLines((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, totalPrice: Number(e.target.value) } : row,
                            ),
                          )
                        }
                        className="col-span-4 min-h-[36px] px-2 rounded-lg bg-white dark:bg-[#151C25] text-xs tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => setEditLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-2 min-h-[36px] flex items-center justify-center text-[#5B6472] hover:text-[#E05A16] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={savingBillEdit}
                    onClick={async () => {
                      if (!onSaveBillEdits) return;
                      setSavingBillEdit(true);
                      try {
                        const tax = Math.max(0, Number(editTax) || 0);
                        const discount = Math.max(0, Number(editDiscount) || 0);
                        const otherCharges = Math.max(0, Number(editOther) || 0);
                        const totalAmount = Math.max(0, Number(editTotal) || 0);
                        const recon = reconcileBillPaise({
                          lineRowTotalsRupees: editLines.map((l) => Number(l.totalPrice) || 0),
                          taxRupees: tax,
                          discountRupees: discount,
                          otherChargesRupees: otherCharges,
                          billTotalRupees: totalAmount,
                        });
                        const patch = {
                          shopName: editShop.trim() || receiptPreview.bill.shopName,
                          receiptNumber: editReceiptNo.trim(),
                          purchaseDate: editDate || receiptPreview.bill.purchaseDate,
                          tax,
                          discount,
                          otherCharges,
                          totalAmount,
                          itemsSum: fromPaise(recon.lineTotalPaise),
                          lineItems: editLines,
                          discrepancyFlag: recon.hasDiscrepancy,
                        };
                        await onSaveBillEdits(receiptPreview.bill, patch);
                        setReceiptPreview((prev) =>
                          prev ? { ...prev, bill: { ...prev.bill, ...patch } } : null,
                        );
                        setEditingBill(false);
                      } finally {
                        setSavingBillEdit(false);
                      }
                    }}
                    className="flex-1 min-h-[42px] rounded-xl bg-[#0A5C48] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {savingBillEdit ? 'Saving…' : 'Save changes'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingBill(false)}
                    className="min-h-[42px] px-4 rounded-xl bg-white dark:bg-[#151C25] text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
            <div className="divide-y divide-[#111827]/6 dark:divide-white/8 text-sm">
              {receiptPreview.bill.lineItems.map((li, i) => (
                <div key={i} className="py-2 flex justify-between gap-2">
                  <span>{li.name} ({li.quantity} {li.unit})</span>
                  <span className="font-semibold tabular-nums">{formatINR(li.totalPrice, true)}</span>
                </div>
              ))}
              {receiptPreview.bill.tax > 0 && (
                <div className="py-1.5 flex justify-between text-xs text-[#5B6472] dark:text-[#9CA7B5]">
                  <span>Tax / GST</span>
                  <span className="tabular-nums">{formatINR(receiptPreview.bill.tax, true)}</span>
                </div>
              )}
              {(receiptPreview.bill.otherCharges || 0) > 0 && (
                <div className="py-1.5 flex justify-between text-xs text-[#5B6472] dark:text-[#9CA7B5]">
                  <span>Other / round-off</span>
                  <span className="tabular-nums">{formatINR(receiptPreview.bill.otherCharges || 0, true)}</span>
                </div>
              )}
              {receiptPreview.bill.discount > 0 && (
                <div className="py-1.5 flex justify-between text-xs text-emerald-700 dark:text-emerald-400">
                  <span>Discount</span>
                  <span className="tabular-nums">−{formatINR(receiptPreview.bill.discount, true)}</span>
                </div>
              )}
              <div className="pt-3 flex justify-between font-extrabold">
                <span>Total</span>
                <span className="tabular-nums">{formatINR(receiptPreview.bill.totalAmount, true)}</span>
              </div>
            </div>
            )}

            {onUpdateBill && (
              <div className="pt-3 border-t border-[#111827]/8 dark:border-white/10 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5]">Bill status</label>
                  <select
                    value={receiptPreview.bill.status}
                    onChange={async (e) => {
                      const nextStatus = e.target.value as BillStatus;
                      const nextInclude =
                        nextStatus === 'duplicate' || nextStatus === 'void' || nextStatus === 'excluded'
                          ? false
                          : receiptPreview.bill.includedInActual !== false;
                      await onUpdateBill(receiptPreview.bill, {
                        status: nextStatus,
                        includedInActual: nextInclude,
                      });
                      setReceiptPreview((prev) =>
                        prev
                          ? {
                              ...prev,
                              bill: {
                                ...prev.bill,
                                status: nextStatus,
                                includedInActual: nextInclude,
                              },
                            }
                          : null,
                      );
                    }}
                    className="min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#1B2430] text-xs font-semibold text-[#111827] dark:text-[#F3F6FA] border border-[#111827]/10 dark:border-white/10"
                  >
                    {(['pending_review', 'needs_correction', 'verified', 'unverified', 'duplicate', 'excluded', 'void'] as BillStatus[]).map(
                      (st) => (
                        <option
                          key={st}
                          value={st}
                          disabled={st === 'verified' && validateSavedBillMath(receiptPreview.bill).varianceLevel === 'major'}
                        >
                          {BILL_STATUS_LABELS[st]}
                          {st === 'verified' && validateSavedBillMath(receiptPreview.bill).varianceLevel === 'major'
                            ? ' (Check total first)'
                            : ''}
                        </option>
                      ),
                    )}
                  </select>
                </div>
                <label className="flex items-center gap-2 text-xs text-[#5B6472] dark:text-[#9CA7B5] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={
                      receiptPreview.bill.includedInActual !== false &&
                      receiptPreview.bill.status !== 'duplicate' &&
                      receiptPreview.bill.status !== 'void' &&
                      receiptPreview.bill.status !== 'excluded'
                    }
                    disabled={
                      receiptPreview.bill.status === 'duplicate' ||
                      receiptPreview.bill.status === 'void' ||
                      receiptPreview.bill.status === 'excluded'
                    }
                    onChange={async (e) => {
                      const nextVal = e.target.checked;
                      await onUpdateBill(receiptPreview.bill, { includedInActual: nextVal });
                      setReceiptPreview((prev) =>
                        prev
                          ? { ...prev, bill: { ...prev.bill, includedInActual: nextVal } }
                          : null,
                      );
                    }}
                    className="accent-[#0F5C4C]"
                  />
                  Include this bill in trip actual totals
                </label>
                {onDeleteBill && (
                  <div className="pt-2 border-t border-[#111827]/6 dark:border-white/8 flex items-center justify-end gap-2">
                    {confirmDeleteBill ? (
                      <>
                        <span className="text-xs text-[#9B3E0E] dark:text-[#FFB48C] mr-auto">
                          Delete this bill permanently?
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteBill(receiptPreview.bill);
                            setConfirmDeleteBill(false);
                            setEditingBill(false);
                            setReceiptPreview(null);
                          }}
                          className="min-h-[36px] px-3 rounded-xl bg-[#E05A16] text-white text-xs font-bold cursor-pointer"
                        >
                          Yes, delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteBill(false)}
                          className="min-h-[36px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#1B2430] text-xs font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteBill(true)}
                        className="min-h-[36px] px-3 rounded-xl text-xs font-semibold text-[#C24A0E] dark:text-[#FFB48C] hover:bg-[#E05A16]/10 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete bill
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {tripsShareOpen && (
        <ShareListSheet
          open={tripsShareOpen}
          onClose={() => setTripsShareOpen(false)}
          title="Completed Trips History"
          mode="trips_report"
          tripsReport={{
            title: 'Completed Trips History',
            sessions: filteredSessions,
            purchasesBySession: purchasesCache,
          }}
          contacts={whatsappContacts}
          onAddContact={onAddWhatsAppContact}
          onDeleteContact={onDeleteWhatsAppContact}
          onLoadPurchases={onLoadPurchases}
          onLogExport={onLogExport}
          onCopied={onNotify}
        />
      )}

      {billsShareOpen && (
        <ShareListSheet
          open={billsShareOpen}
          onClose={() => setBillsShareOpen(false)}
          title="Scanned Bills Ledger"
          mode="bills_report"
          billsReport={{
            title: 'Scanned Bills Ledger',
            bills,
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
