import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Sparkles,
  Mic,
  ScanLine,
  Pencil,
  Trash2,
  Check,
  X,
  ArrowRight,
  ArrowLeft,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  FolderPlus,
  Camera,
  Lock,
  Download,
  FileSpreadsheet,
  ReceiptText,
  Scale,
  Ban,
} from 'lucide-react';
import {
  BILL_STATUS_LABELS,
  GROCERY_CATEGORIES,
  ITEM_STATUS_LABELS,
  PRICE_SOURCE_LABELS,
  STANDARD_UNITS,
  TRIP_WORKFLOW_LABELS,
  type ActualPurchase,
  type Bill,
  type BillStatus,
  type EstimateVersion,
  type ItemStatus,
  type LocalQuote,
  type PriceHistoryEntry,
  type ShoppingItem,
  type ShoppingList,
  type ShoppingSession,
  type UserProfile,
} from '../types';
import { convertUnitPrice, formatDateShort, formatINR, guessCategory, makeItemKey, todayISO } from '../lib/units';
import { computeTripAccountingPaise, fromPaise } from '../lib/money';
import { estimatePricesWithAI } from '../lib/api';
import { exportTripsCSV, exportTripsPDF } from '../lib/exports';
import {
  canEnterStage,
  computeItemsSignature,
  deriveTripWorkflowStatus,
  getItemMissingFields,
  getMatchedBillLineIds,
  isBillExcluded,
  isBoughtStatus,
  isEstimateOutdated,
  isItemComplete,
  validateBillsForCompletion,
  validateEstimateReady,
  validateItemPurchase,
  validateListForEstimate,
  validateShoppingStage,
  validateTripForm,
} from '../lib/validation';
import { validateSavedBillMath } from '../lib/billMath';
import { countUnlinkedBillLines } from '../lib/billCrossCheck';
import { compareActualPurchases, compareShoppingItems } from '../lib/itemComparison';
import { PriceComparisonPanel } from './PriceComparisonPanel';
import { ItemComparisonPanel } from './ItemComparisonPanel';
import { StatusBadge } from './StatusBadge';
import {
  getBillStatusTone,
  getItemStatusTone,
  getTripWorkflowTone,
  STATUS_TONE_CLASSES,
} from '../lib/statusTheme';

interface ShoppingViewProps {
  lists: ShoppingList[];
  items: ShoppingItem[];
  bills: Bill[];
  sessions: ShoppingSession[];
  priceHistory: PriceHistoryEntry[];
  localQuotes: LocalQuote[];
  estimateVersions: EstimateVersion[];
  profile: UserProfile | null;
  activeSession: ShoppingSession | null;
  defaultShop: string;
  isOnline: boolean;
  onSelectActiveSession: (sessionId: string) => void;
  onCreateNewTrip: (input: {
    title: string;
    tripDate: string;
    notes?: string;
    selectedListIds: string[];
  }) => Promise<ShoppingSession>;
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
  onSaveEstimateVersion: (input: {
    sessionId: string;
    label: string;
    totalEstimated: number;
    itemCount: number;
    sourceSummary: string;
  }) => Promise<void>;
  onCreateList: (name: string, category?: string, notes?: string) => Promise<ShoppingList>;
  onRenameList: (listId: string, name: string) => Promise<void>;
  onDeleteList: (listId: string) => Promise<void>;
  onClearList?: (listId: string) => Promise<void>;
  onDeleteEmptySession?: (sessionId: string) => Promise<void>;
  onAddItem: (input: {
    listId: string;
    name: string;
    quantity: number;
    unit: string;
    brand?: string;
    category: string;
    notes?: string;
    estimatedUnitPrice?: number;
    initialPurchase?: {
      status: ItemStatus;
      actualQuantity: number;
      actualUnitPrice: number;
      actualTotal: number;
      shopName: string;
      sessionId: string;
    };
  }) => Promise<void>;
  onUpdateItemDetails: (
    itemId: string,
    patch: Partial<
      Pick<ShoppingItem, 'name' | 'quantity' | 'unit' | 'brand' | 'category' | 'notes' | 'listId' | 'excludedFromEstimate'>
    >,
  ) => Promise<void>;
  onUpdateItemEstimate: (
    itemId: string,
    patch: {
      estimatedUnitPrice: number;
      estimatedTotal: number;
      priceSource: ShoppingItem['priceSource'];
      priceConfidence: ShoppingItem['priceConfidence'];
      excludedFromEstimate?: boolean;
      priceUnavailable?: boolean;
    },
  ) => Promise<void>;
  onUpdateItemPurchase: (
    itemId: string,
    patch: {
      status: ItemStatus;
      actualQuantity: number;
      actualUnitPrice: number;
      actualTotal: number;
      shopName: string;
      substituteName?: string;
      notes?: string;
      sessionId?: string;
    },
  ) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onStartOrUpdateSession: (patch: {
    title?: string;
    tripDate?: string;
    notes?: string;
    stage?: number;
    status?: ShoppingSession['status'];
    selectedListIds?: string[];
    estimatedTotal?: number;
    estimateReviewed?: boolean;
    estimateSkipped?: boolean;
    estimateOutdated?: boolean;
    estimateItemsSignature?: string;
  }) => Promise<ShoppingSession>;
  onUpdateBill?: (bill: Bill, patch: Partial<Pick<Bill, 'status' | 'includedInActual'>>) => Promise<void>;
  onDeleteBill?: (bill: Bill) => Promise<void>;
  onCompleteTrip: (opts: {
    session: ShoppingSession;
    tripItems: ShoppingItem[];
    finalActualTotal: number;
    finalAdjustmentNote: string;
    billCount: number;
    unverifiedBillCount: number;
    sessionBills: Bill[];
  }) => Promise<ShoppingSession>;
  onOpenAiEntry: (mode: 'bulk' | 'voice' | 'scan', listId: string) => void;
  onOpenScanner: () => void;
  onInspectBill?: (bill: Bill) => void;
  onCrossCheckBill?: (bill: Bill) => void;
  onRequestDeleteTrip?: (trip: ShoppingSession) => void;
  onOpenCompletedTrip?: (session: ShoppingSession) => void;
  onLoadPurchases?: (sessionId: string) => Promise<ActualPurchase[]>;
  onLogExport?: (kind: 'export_csv' | 'export_pdf', summary: string) => Promise<void>;
}

const STAGES = [
  { id: 1, label: 'Plan' },
  { id: 2, label: 'Estimate' },
  { id: 3, label: 'Shop' },
  { id: 4, label: 'Review & Finish' },
];

const QUICK_TRIP_NAMES = ['Monthly Grocery', 'Weekly Shopping', 'Household Shopping'];
const QUICK_LIST_NAMES = ['Grocery', 'Vegetables', 'Dairy', 'Household', 'Personal'];

export const ShoppingView: React.FC<ShoppingViewProps> = ({
  lists,
  items,
  bills,
  sessions,
  priceHistory,
  localQuotes,
  estimateVersions,
  profile,
  activeSession,
  defaultShop,
  isOnline,
  onSelectActiveSession,
  onCreateNewTrip,
  onAddLocalQuote,
  onDeleteLocalQuote,
  onCreateList,
  onRenameList,
  onDeleteList,
  onClearList,
  onDeleteEmptySession,
  onAddItem,
  onUpdateItemDetails,
  onUpdateItemEstimate,
  onUpdateItemPurchase,
  onDeleteItem,
  onStartOrUpdateSession,
  onUpdateBill,
  onDeleteBill,
  onCompleteTrip,
  onOpenAiEntry,
  onOpenScanner,
  onInspectBill,
  onCrossCheckBill,
  onRequestDeleteTrip,
  onOpenCompletedTrip,
  onLoadPurchases,
  onLogExport,
}) => {
  const [stage, setStage] = useState<number>(activeSession?.stage || 1);
  const [planSubStep, setPlanSubStep] = useState<'lists' | 'items' | 'review'>('lists');
  const [selectedListId, setSelectedListId] = useState<string>('all');
  const [showCreateTrip, setShowCreateTrip] = useState<boolean>(false);
  const [showCompare, setShowCompare] = useState<boolean>(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create Trip form (Stage 1 Step 1)
  const [newTripTitle, setNewTripTitle] = useState('');
  const [newTripDate, setNewTripDate] = useState(todayISO());
  const [newTripNotes, setNewTripNotes] = useState('');
  const [tripFormAttempted, setTripFormAttempted] = useState(false);
  const [creatingTrip, setCreatingTrip] = useState(false);
  const [confirmDeleteTripId, setConfirmDeleteTripId] = useState<string | null>(null);

  // Lists state (Stage 1 Step 2)
  const [newListName, setNewListName] = useState('');
  const [renamingListId, setRenamingListId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [confirmDeleteListId, setConfirmDeleteListId] = useState<string | null>(null);
  const [confirmClearListId, setConfirmClearListId] = useState<string | null>(null);

  // Add item manual form (Stage 1 Step 3)
  const [itemName, setItemName] = useState('');
  const [itemQty, setItemQty] = useState('');
  const [itemUnit, setItemUnit] = useState('');
  const [itemBrand, setItemBrand] = useState('');
  const [itemCategory, setItemCategory] = useState('Grocery & Staples');
  const [itemNotes, setItemNotes] = useState('');
  const [itemNameTouched, setItemNameTouched] = useState(false);
  const [addingItem, setAddingItem] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);

  // Stage 2 Estimate state
  const [estimating, setEstimating] = useState(false);
  const [estimateNotice, setEstimateNotice] = useState<string | null>(null);
  const [editingEstItemId, setEditingEstItemId] = useState<string | null>(null);

  // Stage 3 Shop state
  const [expandedShopItemId, setExpandedShopItemId] = useState<string | null>(null);
  const [showExtraItemForm, setShowExtraItemForm] = useState(false);
  const [extraName, setExtraName] = useState('');
  const [extraQty, setExtraQty] = useState('1');
  const [extraUnit, setExtraUnit] = useState('piece');
  const [extraAmount, setExtraAmount] = useState('');
  const [extraShop, setExtraShop] = useState(defaultShop || '');

  // Stage 4 Bills & Finish state
  const [manualAdjustedTotal, setManualAdjustedTotal] = useState('');
  const [adjustmentNote, setAdjustmentNote] = useState('');
  const [confirmZeroPurchases, setConfirmZeroPurchases] = useState(false);
  const [confirmNoBillManual, setConfirmNoBillManual] = useState(false);
  const [confirmSummaryReviewed, setConfirmSummaryReviewed] = useState(false);
  const [confirmDiffAck, setConfirmDiffAck] = useState(false);
  const [confirmDeleteBillId, setConfirmDeleteBillId] = useState<string | null>(null);
  const [completing, setCompleting] = useState(false);
  const [completedSummary, setCompletedSummary] = useState<ShoppingSession | null>(null);
  const [completedBillsSnapshot, setCompletedBillsSnapshot] = useState<Bill[]>([]);
  const [completedPurchasesSnapshot, setCompletedPurchasesSnapshot] = useState<ActualPurchase[]>([]);

  // Sync stage when user switches activeSession
  useEffect(() => {
    if (activeSession) {
      setStage(Math.min(4, Math.max(1, activeSession.stage || 1)));
    }
  }, [activeSession?.id]);

  const pulseSaved = () => {
    setSaveState('saved');
    window.setTimeout(() => setSaveState('idle'), 1800);
  };

  const openSessions = useMemo(
    () => sessions.filter((s) => s.status !== 'completed'),
    [sessions],
  );
  const listMap = useMemo(() => new Map(lists.map((l) => [l.id, l])), [lists]);

  const activeListIds = useMemo(() => {
    const liveIds = new Set(lists.map((l) => l.id));
    if (activeSession?.selectedListIds && activeSession.selectedListIds.length > 0) {
      const stillLive = activeSession.selectedListIds.filter((id) => liveIds.has(id));
      if (stillLive.length > 0) return stillLive;
    }
    return lists.map((l) => l.id);
  }, [activeSession, lists]);

  const tripItems = useMemo(() => {
    if (activeListIds.length === 0) return items;
    return items.filter((i) => activeListIds.includes(i.listId));
  }, [items, activeListIds]);

  const sessionBills = useMemo(() => {
    if (!activeSession) return [];
    return bills.filter((b) => b.sessionId === activeSession.id);
  }, [bills, activeSession]);

  const matchedBillIds = useMemo(() => getMatchedBillLineIds(sessionBills), [sessionBills]);

  const accounting = useMemo(
    () => computeTripAccountingPaise({ items: tripItems, bills: sessionBills }),
    [tripItems, sessionBills],
  );
  const totalEstimated = fromPaise(accounting.estimatedTotalPaise);
  const calculatedActual = fromPaise(accounting.calculatedActualPaise);
  const totalPurchasedItems = fromPaise(accounting.purchasedLinesTotalPaise);
  const matchedBillItemsTotal = fromPaise(accounting.matchedBillItemsPaise);
  const unmatchedBillAmountTotal = fromPaise(accounting.unmatchedBillAmountPaise);
  const verifiedBillsTotal = fromPaise(accounting.verifiedBillTotalPaise);
  const unbilledItemsTotal = fromPaise(accounting.unbilledItemTotalPaise);

  const itemComparison = useMemo(
    () => compareShoppingItems(tripItems, sessionBills),
    [tripItems, sessionBills],
  );

  const unmatchedBillLines = useMemo(() => {
    const out: Array<{ billId: string; shopName: string; name: string; quantity: number; unit: string; totalPrice: number }> = [];
    for (const b of sessionBills) {
      if (isBillExcluded(b)) continue;
      for (const li of b.lineItems || []) {
        if (!li.matchedItemId && li.name.trim()) {
          out.push({
            billId: b.id,
            shopName: b.shopName || 'Store',
            name: li.name,
            quantity: li.quantity,
            unit: li.unit,
            totalPrice: li.totalPrice,
          });
        }
      }
    }
    return out;
  }, [sessionBills]);

  const listCheck = useMemo(() => validateListForEstimate(tripItems), [tripItems]);
  const estimateCheck = useMemo(
    () => validateEstimateReady(activeSession, tripItems),
    [activeSession, tripItems],
  );
  const shopCheck = useMemo(
    () => validateShoppingStage(tripItems, sessionBills),
    [tripItems, sessionBills],
  );
  const billsCheck = useMemo(
    () => validateBillsForCompletion(sessionBills),
    [sessionBills],
  );
  const workflowStatus = useMemo(
    () => deriveTripWorkflowStatus({ session: activeSession, tripItems, sessionBills }),
    [activeSession, tripItems, sessionBills],
  );

  const estimateOutdated = isEstimateOutdated(activeSession, tripItems);

  const visibleItemsInStage1 = useMemo(() => {
    if (selectedListId === 'all') return tripItems;
    return items.filter((i) => i.listId === selectedListId);
  }, [selectedListId, tripItems, items]);

  const finalTotalToUse =
    manualAdjustedTotal.trim() !== ''
      ? Math.max(0, Number(manualAdjustedTotal) || 0)
      : calculatedActual;
  const hasManualAdjustment = manualAdjustedTotal.trim() !== '' && Math.abs(finalTotalToUse - calculatedActual) > 0.01;
  const differenceAmount = Math.abs(verifiedBillsTotal + unbilledItemsTotal - finalTotalToUse);
  const hasTotalDifference = verifiedBillsTotal > 0 && differenceAmount > 0.01;
  const isZeroPurchaseTrip = shopCheck.purchasedCount === 0;
  const needsNoBillManualConfirm = !isZeroPurchaseTrip && billsCheck.verifiedBills.length === 0;

  // Build explicit human-readable blockers for Finish Trip button gating
  const finishBlockers: string[] = [];
  if (!shopCheck.ready && shopCheck.message) finishBlockers.push(shopCheck.message);
  if (!billsCheck.ready && billsCheck.message) finishBlockers.push(billsCheck.message);
  if (needsNoBillManualConfirm && !confirmNoBillManual) {
    finishBlockers.push('Confirm “I have no bill / Enter spending manually” (or add & verify a receipt).');
  }
  if (hasTotalDifference && !confirmDiffAck) {
    finishBlockers.push('Acknowledge the difference between calculated total and manual final total.');
  }
  if (isZeroPurchaseTrip && !confirmZeroPurchases) {
    finishBlockers.push('Confirm finishing with ₹0 expenditure (no items bought).');
  }
  if (!confirmSummaryReviewed) {
    finishBlockers.push('Tick the final summary review confirmation checkbox above.');
  }

  const canFinishTrip =
    shopCheck.ready &&
    billsCheck.ready &&
    Number.isFinite(finalTotalToUse) &&
    finalTotalToUse >= 0 &&
    (!needsNoBillManualConfirm || confirmNoBillManual) &&
    (!hasTotalDifference || confirmDiffAck) &&
    (!isZeroPurchaseTrip || confirmZeroPurchases) &&
    confirmSummaryReviewed &&
    !completing;

  // Navigation guard between 4 stages
  const navigateToStage = async (target: number) => {
    setErrorMsg(null);
    if (target < stage) {
      setStage(target);
      if (activeSession) {
        setSaveState('saving');
        await onStartOrUpdateSession({
          stage: target,
          status:
            target === 1
              ? 'planning'
              : target === 2
              ? 'estimating'
              : target === 3
              ? 'shopping'
              : 'finishing',
        });
        pulseSaved();
      }
      return;
    }
    const guard = canEnterStage({ targetStage: target, session: activeSession, tripItems, sessionBills });
    if (!guard.allowed) {
      setErrorMsg(guard.reason || 'Complete the current step before continuing.');
      return;
    }
    setStage(target);
    if (activeSession) {
      setSaveState('saving');
      await onStartOrUpdateSession({
        stage: target,
        status:
          target === 1
            ? 'planning'
            : target === 2
            ? 'estimating'
            : target === 3
            ? 'shopping'
            : 'finishing',
      });
      pulseSaved();
    }
  };

  // -------------------- CREATE TRIP SCREEN --------------------
  const handleCreateTripSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTripFormAttempted(true);
    setErrorMsg(null);
    const v = validateTripForm({ title: newTripTitle, tripDate: newTripDate });
    if (!v.valid) return;

    setCreatingTrip(true);
    try {
      const created = await onCreateNewTrip({
        title: newTripTitle.trim(),
        tripDate: newTripDate,
        notes: newTripNotes.trim(),
        selectedListIds: lists.map((l) => l.id),
      });
      setNewTripTitle('');
      setNewTripNotes('');
      setTripFormAttempted(false);
      setShowCreateTrip(false);
      setStage(1);
      setPlanSubStep(lists.length === 0 ? 'lists' : 'items');
      onSelectActiveSession(created.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create trip.');
    } finally {
      setCreatingTrip(false);
    }
  };

  // -------------------- COMPLETED SUMMARY --------------------
  if (completedSummary) {
    const saved = completedSummary.savingsOrOverspend >= 0;
    const exportSingle = async (fmt: 'csv' | 'pdf') => {
      const rows =
        completedPurchasesSnapshot.length > 0
          ? completedPurchasesSnapshot
          : onLoadPurchases
          ? await onLoadPurchases(completedSummary.id)
          : [];
      if (completedPurchasesSnapshot.length === 0 && rows.length > 0) {
        setCompletedPurchasesSnapshot(rows);
      }
      const map = { [completedSummary.id]: rows };
      if (fmt === 'csv') {
        exportTripsCSV([completedSummary], map, `${completedSummary.title.replace(/\s+/g, '-')}.csv`);
        await onLogExport?.('export_csv', `Exported ${completedSummary.title}`);
      } else {
        exportTripsPDF(completedSummary.title, [completedSummary], map, `${completedSummary.title.replace(/\s+/g, '-')}.pdf`);
        await onLogExport?.('export_pdf', `Exported ${completedSummary.title}`);
      }
    };

    return (
      <div className="max-w-2xl mx-auto space-y-5 pb-24 lg:pb-8">
        <section className="super-card rounded-3xl p-6 sm:p-8 text-center space-y-5">
          <div
            className={`w-14 h-14 rounded-full mx-auto flex items-center justify-center ${
              saved
                ? 'bg-[#0A5C48]/12 text-[#0A5C48] dark:text-[#5FD1B6]'
                : 'bg-[#E05A16]/12 text-[#C24A0E] dark:text-[#FFB48C]'
            }`}
          >
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <div>
            <p className="text-xs font-semibold text-[#0A5C48] dark:text-[#5FD1B6]">
              Completed
            </p>
            <h1 className="text-2xl font-extrabold text-[#111827] dark:text-[#F3F6FA] mt-1">
              {completedSummary.title}
            </h1>
            <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-1">
              {formatDateShort(completedSummary.tripDate)} · {completedSummary.purchasedCount} purchased · {completedSummary.pendingCount} not bought · {completedSummary.billCount} bill{completedSummary.billCount === 1 ? '' : 's'}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 py-4 border-y border-[#111827]/7 dark:border-white/8">
            <div>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5]">Estimated</p>
              <p className="text-lg sm:text-xl font-extrabold tabular-nums mt-0.5">
                {formatINR(completedSummary.estimatedTotal)}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5]">Actual spent</p>
              <p className="text-lg sm:text-xl font-extrabold tabular-nums mt-0.5">
                {formatINR(completedSummary.finalActualTotal)}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5]">
                {saved ? 'Saved' : 'Overspent'}
              </p>
              <p
                className={`text-lg sm:text-xl font-extrabold tabular-nums mt-0.5 ${
                  saved
                    ? 'text-[#0A5C48] dark:text-[#5FD1B6]'
                    : 'text-[#C24A0E] dark:text-[#FFB48C]'
                }`}
              >
                {formatINR(Math.abs(completedSummary.savingsOrOverspend))}
              </p>
            </div>
          </div>

          {completedSummary.shopNames.length > 0 && (
            <div className="text-left text-xs space-y-1">
              <p className="font-bold text-[#111827] dark:text-[#F3F6FA]">Shops visited</p>
              <p className="text-[#5B6472] dark:text-[#9CA7B5]">
                {completedSummary.shopNames.join(' · ')}
              </p>
            </div>
          )}

          {completedBillsSnapshot.length > 0 && (
            <div className="text-left space-y-2">
              <p className="text-xs font-bold text-[#111827] dark:text-[#F3F6FA]">Attached receipts</p>
              <div className="divide-y divide-[#111827]/6 dark:divide-white/8 rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] px-3.5">
                {completedBillsSnapshot.map((b) => (
                  <div key={b.id} className="py-2.5 flex items-center justify-between text-xs gap-2">
                    <span className="truncate font-medium">
                      {b.shopName} · {BILL_STATUS_LABELS[b.status]}
                    </span>
                    <span className="tabular-nums font-bold shrink-0">{formatINR(b.totalAmount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {completedPurchasesSnapshot.length > 0 && (
            <div className="text-left pt-2">
              <ItemComparisonPanel
                summary={compareActualPurchases(completedPurchasesSnapshot, completedBillsSnapshot)}
                title="Item spending breakdown"
                compact
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => {
                const target = completedSummary;
                setCompletedSummary(null);
                onOpenCompletedTrip?.(target);
              }}
              className="min-h-[46px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm font-semibold text-[#111827] dark:text-[#F3F6FA] cursor-pointer"
            >
              View Trip Details
            </button>
            <button
              type="button"
              onClick={() => {
                setCompletedSummary(null);
                setCompletedBillsSnapshot([]);
                setCompletedPurchasesSnapshot([]);
                setShowCreateTrip(true);
                setStage(1);
              }}
              className="min-h-[46px] px-4 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-sm font-bold cursor-pointer"
            >
              Start Another Trip
            </button>
            <button
              type="button"
              onClick={() => void exportSingle('csv')}
              className="min-h-[44px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => void exportSingle('pdf')}
              className="min-h-[44px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Export PDF
            </button>
          </div>
        </section>
      </div>
    );
  }

  // -------------------- NO ACTIVE TRIP OR CREATING NEW TRIP --------------------
  if (!activeSession || showCreateTrip) {
    const tripErrors = validateTripForm({ title: newTripTitle, tripDate: newTripDate }).errors;
    return (
      <div className="max-w-xl mx-auto space-y-6 pb-24 lg:pb-8">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#111827] dark:text-[#F3F6FA]">
            {showCreateTrip ? 'Create a new trip' : 'Start a shopping trip'}
          </h1>
          <p className="text-sm text-[#5B6472] dark:text-[#9CA7B5] mt-1">
            Step 1 of Plan: Name your trip and choose a date to begin.
          </p>
        </div>

        <form onSubmit={handleCreateTripSubmit} noValidate className="super-card rounded-3xl p-6 space-y-4">
          <div>
            <label htmlFor="trip-name" className="block text-xs font-semibold text-[#111827] dark:text-[#E5EBF3] mb-1.5">
              Trip name <span className="text-[#E05A16]">*</span>
            </label>
            <input
              id="trip-name"
              type="text"
              value={newTripTitle}
              onChange={(e) => setNewTripTitle(e.target.value)}
              placeholder="e.g. Monthly Grocery"
              className={`w-full min-h-[48px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm font-medium border focus:outline-none ${
                tripFormAttempted && tripErrors.title
                  ? 'border-[#E05A16]'
                  : 'border-transparent focus:border-[#0A5C48]'
              }`}
            />
            {tripFormAttempted && tripErrors.title && (
              <p role="alert" className="text-xs text-[#C24A0E] dark:text-[#FFB48C] mt-1">
                {tripErrors.title}
              </p>
            )}
            <div className="flex flex-wrap gap-2 mt-2">
              {QUICK_TRIP_NAMES.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setNewTripTitle(preset)}
                  className="min-h-[34px] px-3 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] hover:text-[#0A5C48] cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="trip-date" className="block text-xs font-semibold text-[#111827] dark:text-[#E5EBF3] mb-1.5">
              Shopping date <span className="text-[#E05A16]">*</span>
            </label>
            <input
              id="trip-date"
              type="date"
              value={newTripDate}
              onChange={(e) => setNewTripDate(e.target.value)}
              className={`w-full min-h-[48px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums border focus:outline-none ${
                tripFormAttempted && tripErrors.tripDate
                  ? 'border-[#E05A16]'
                  : 'border-transparent focus:border-[#0A5C48]'
              }`}
            />
            {tripFormAttempted && tripErrors.tripDate && (
              <p role="alert" className="text-xs text-[#C24A0E] dark:text-[#FFB48C] mt-1">
                {tripErrors.tripDate}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="trip-notes" className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1.5">
              Trip notes <span className="font-normal">(Optional)</span>
            </label>
            <input
              id="trip-notes"
              type="text"
              value={newTripNotes}
              onChange={(e) => setNewTripNotes(e.target.value)}
              placeholder="e.g. DMart run with festival snacks"
              className="w-full min-h-[44px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm"
            />
          </div>

          {errorMsg && (
            <div role="alert" className="rounded-xl bg-[#E05A16]/10 text-[#C24A0E] dark:text-[#FFB48C] p-3 text-xs">
              {errorMsg}
            </div>
          )}

          <div className="flex gap-2.5 pt-1">
            {showCreateTrip && activeSession && (
              <button
                type="button"
                onClick={() => setShowCreateTrip(false)}
                className="min-h-[48px] px-5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm font-semibold cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={creatingTrip}
              className="flex-1 min-h-[48px] px-6 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {creatingTrip ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              Create Trip
            </button>
          </div>
        </form>

        {/* Resume existing unfinished trips */}
        {openSessions.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA]">
              Unfinished trips ({openSessions.length})
            </h2>
            <div className="super-card rounded-3xl divide-y divide-[#111827]/6 dark:divide-white/8 overflow-hidden">
              {openSessions.map((s) => {
                const tripBills = bills.filter((b) => b.sessionId === s.id);
                const tripBillCount = tripBills.length;
                const tripHasError = tripBills.some(
                  (b) => !isBillExcluded(b) && (b.status === 'needs_correction' || validateSavedBillMath(b).status === 'mismatch'),
                );
                const tripItemsForSession = items.filter(
                  (i) => s.selectedListIds.length === 0 || s.selectedListIds.includes(i.listId),
                );
                const sStatus = deriveTripWorkflowStatus({
                  session: s,
                  tripItems: tripItemsForSession,
                  sessionBills: tripBills,
                });
                const sTone = getTripWorkflowTone(sStatus, tripHasError);
                const canDeleteAny = Boolean(onRequestDeleteTrip);
                const canDeleteEmpty = !canDeleteAny && Boolean(onDeleteEmptySession) && tripBillCount === 0 && (s.purchasedCount || 0) === 0;
                return (
                  <div key={s.id} className="px-4 py-3.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectActiveSession(s.id);
                        setShowCreateTrip(false);
                        setStage(s.stage || 1);
                      }}
                      className="min-w-0 flex-1 text-left cursor-pointer space-y-1"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold truncate">{s.title}</p>
                        <StatusBadge
                          tone={sTone}
                          label={tripHasError ? 'Bill mismatch' : TRIP_WORKFLOW_LABELS[sStatus]}
                          iconVariant={sTone === 'pending' ? 'alert' : 'default'}
                        />
                      </div>
                      <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] tabular-nums">
                        {formatDateShort(s.tripDate)} · Stage {s.stage || 1} of 4 · {tripItemsForSession.length} item{tripItemsForSession.length === 1 ? '' : 's'} · {tripBillCount} bill{tripBillCount === 1 ? '' : 's'}
                      </p>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectActiveSession(s.id);
                          setShowCreateTrip(false);
                          setStage(s.stage || 1);
                        }}
                        className="min-h-[38px] px-3 rounded-lg bg-blue-50 text-blue-900 dark:bg-blue-500/20 dark:text-blue-200 border border-blue-200 dark:border-blue-400/30 text-xs font-bold cursor-pointer"
                      >
                        Resume
                      </button>
                      {canDeleteAny ? (
                        <button
                          type="button"
                          onClick={() => onRequestDeleteTrip?.(s)}
                          aria-label={`Delete trip ${s.title}`}
                          className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/15 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ) : canDeleteEmpty ? (
                        confirmDeleteTripId === s.id ? (
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteEmptySession?.(s.id);
                              setConfirmDeleteTripId(null);
                            }}
                            className="min-h-[38px] px-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTripId(s.id)}
                            aria-label={`Delete empty trip ${s.title}`}
                            className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-[#5B6472] hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    );
  }

  // -------------------- ACTIVE GUIDED 4-STAGE TRIP WORKFLOW --------------------
  const stageDone = (id: number) => {
    if (id === 1) return listCheck.ready && stage > 1;
    if (id === 2) return Boolean(activeSession.estimateReviewed || activeSession.estimateSkipped) && !estimateOutdated && stage > 2;
    if (id === 3) return shopCheck.ready && stage > 3;
    return false;
  };

  const handleAddManualItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setItemNameTouched(true);
    setErrorMsg(null);
    const targetList =
      selectedListId !== 'all' && lists.some((l) => l.id === selectedListId)
        ? selectedListId
        : lists[0]?.id;
    if (!targetList) {
      setErrorMsg('Create a shopping list first in the Lists step.');
      setPlanSubStep('lists');
      return;
    }
    if (!itemName.trim()) {
      setErrorMsg('Enter an item name before adding.');
      return;
    }
    const qtyNum = itemQty.trim() === '' ? 0 : Math.max(0, Number(itemQty) || 0);
    setAddingItem(true);
    setSaveState('saving');
    try {
      await onAddItem({
        listId: targetList,
        name: itemName.trim(),
        quantity: qtyNum,
        unit: itemUnit.trim(),
        brand: itemBrand.trim(),
        category: itemCategory || guessCategory(itemName),
        notes: itemNotes.trim(),
      });
      setItemName('');
      setItemQty('');
      setItemUnit('');
      setItemBrand('');
      setItemNotes('');
      setItemNameTouched(false);
      pulseSaved();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not add item.');
    } finally {
      setAddingItem(false);
    }
  };

  const handleRunAiEstimate = async () => {
    setErrorMsg(null);
    setEstimateNotice(null);
    if (!isOnline) {
      setErrorMsg('You are offline. Enter prices manually or apply past purchase prices.');
      return;
    }
    const candidates = tripItems.filter(
      (i) => !i.excludedFromEstimate && !i.priceUnavailable && i.priceSource !== 'user',
    );
    if (candidates.length === 0) {
      setEstimateNotice('All included items already have prices or are marked unavailable.');
      return;
    }
    setEstimating(true);
    try {
      const results = await estimatePricesWithAI(
        candidates.map((c) => ({
          id: c.id,
          name: c.name,
          quantity: c.quantity,
          unit: c.unit,
          category: c.category,
        })),
      );
      let updated = 0;
      for (const r of results) {
        const target = candidates.find((c) => c.id === r.id);
        if (!target || r.estimatedUnitPrice <= 0) continue;
        await onUpdateItemEstimate(target.id, {
          estimatedUnitPrice: Number(r.estimatedUnitPrice.toFixed(2)),
          estimatedTotal: Number((r.estimatedUnitPrice * target.quantity).toFixed(2)),
          priceSource: 'ai',
          priceConfidence: r.confidence,
          priceUnavailable: false,
        });
        updated += 1;
      }
      setEstimateNotice(
        `Applied indicative AI estimates for ${updated} item${updated === 1 ? '' : 's'}. Review prices before starting shopping.`,
      );
      pulseSaved();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI price estimation failed.');
    } finally {
      setEstimating(false);
    }
  };

  const handleApplyHistoryPrices = async () => {
    setErrorMsg(null);
    setEstimateNotice(null);
    let updated = 0;
    for (const item of tripItems) {
      if (item.excludedFromEstimate || item.priceSource === 'user') continue;
      const match = priceHistory.find((ph) => ph.itemKey === makeItemKey(item.name));
      if (!match) continue;
      const conv = convertUnitPrice(match.pricePerBaseUnit, match.baseUnit, item.unit);
      if (conv !== null && conv > 0) {
        await onUpdateItemEstimate(item.id, {
          estimatedUnitPrice: Number(conv.toFixed(2)),
          estimatedTotal: Number((conv * item.quantity).toFixed(2)),
          priceSource: 'history',
          priceConfidence: 'high',
          priceUnavailable: false,
        });
        updated += 1;
      }
    }
    setEstimateNotice(
      updated > 0
        ? `Updated ${updated} item${updated === 1 ? '' : 's'} from your past purchases.`
        : 'No matching past purchase prices yet. Enter prices manually or try Estimate Prices.',
    );
    pulseSaved();
  };

  const handleConfirmEstimateAndShop = async (skipped: boolean) => {
    setErrorMsg(null);
    if (!skipped && !estimateCheck.ready) {
      setErrorMsg(estimateCheck.message || 'Review your estimate before starting shopping.');
      return;
    }
    const sig = computeItemsSignature(tripItems);
    setSaveState('saving');
    try {
      await onStartOrUpdateSession({
        stage: 3,
        status: 'shopping',
        estimatedTotal: totalEstimated,
        estimateReviewed: !skipped,
        estimateSkipped: skipped,
        estimateOutdated: false,
        estimateItemsSignature: sig,
      });
      setStage(3);
      pulseSaved();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not advance to shopping.');
    }
  };

  const handleAddExtraItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const targetList =
      activeListIds.find((id) => lists.some((l) => l.id === id)) || lists[0]?.id;
    if (!targetList) {
      setErrorMsg('Create a list first to record extra items.');
      return;
    }
    const qty = Number(extraQty);
    const amt = Number(extraAmount);
    if (!extraName.trim() || !(qty > 0) || !(amt > 0)) {
      setErrorMsg('Enter item name, quantity (>0), and actual ₹ amount (>0).');
      return;
    }
    setSaveState('saving');
    await onAddItem({
      listId: targetList,
      name: extraName.trim(),
      quantity: qty,
      unit: extraUnit || 'piece',
      category: guessCategory(extraName),
      notes: 'Added while shopping',
      initialPurchase: {
        status: 'purchased',
        actualQuantity: qty,
        actualUnitPrice: Number((amt / qty).toFixed(2)),
        actualTotal: Number(amt.toFixed(2)),
        shopName: extraShop.trim() || defaultShop || '',
        sessionId: activeSession.id,
      },
    });
    setExtraName('');
    setExtraQty('1');
    setExtraAmount('');
    setShowExtraItemForm(false);
    pulseSaved();
  };

  const handleFinishTrip = async () => {
    setErrorMsg(null);
    if (!canFinishTrip) {
      setErrorMsg('Resolve all mandatory items, bill reviews, and confirmations above before finishing.');
      return;
    }
    setCompleting(true);
    try {
      const done = await onCompleteTrip({
        session: activeSession,
        tripItems,
        finalActualTotal: finalTotalToUse,
        finalAdjustmentNote: hasManualAdjustment
          ? adjustmentNote.trim() || `Manual total adjustment (from ₹${calculatedActual.toFixed(0)})`
          : adjustmentNote.trim(),
        billCount: sessionBills.filter((b) => !isBillExcluded(b)).length,
        unverifiedBillCount: billsCheck.needsReviewBills.length,
        sessionBills,
      });
      setCompletedBillsSnapshot(sessionBills);
      setCompletedSummary(done);
      if (onLoadPurchases) {
        try {
          const rows = await onLoadPurchases(done.id);
          setCompletedPurchasesSnapshot(rows);
        } catch {
          // Non-blocking
        }
      }
      setManualAdjustedTotal('');
      setAdjustmentNote('');
      setConfirmDiffAck(false);
      setConfirmZeroPurchases(false);
      setConfirmNoBillManual(false);
      setConfirmSummaryReviewed(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not complete trip. Please try again.');
    } finally {
      setCompleting(false);
    }
  };

  return (
    <div className="space-y-5 pb-24 lg:pb-10">
      {/* Compact Trip Header & Status */}
      <div className="super-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#5B6472] dark:text-[#9CA7B5]">
            <StatusBadge
              tone={getTripWorkflowTone(
                workflowStatus,
                sessionBills.some(
                  (b) => !isBillExcluded(b) && (b.status === 'needs_correction' || validateSavedBillMath(b).status === 'mismatch'),
                ),
              )}
              label={
                sessionBills.some(
                  (b) => !isBillExcluded(b) && (b.status === 'needs_correction' || validateSavedBillMath(b).status === 'mismatch'),
                )
                  ? 'Bill mismatch'
                  : TRIP_WORKFLOW_LABELS[workflowStatus]
              }
            />
            <span>{formatDateShort(activeSession.tripDate)}</span>
            {saveState !== 'idle' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                  {saveState === 'saving' ? 'Saving…' : 'Saved'}
                </span>
              </>
            )}
          </div>
          <h1 className="text-lg font-extrabold text-[#111827] dark:text-[#F3F6FA] truncate mt-1">
            {activeSession.title}
          </h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowCreateTrip(true)}
            className="min-h-[38px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold text-[#111827] dark:text-[#F3F6FA] cursor-pointer whitespace-nowrap"
          >
            Switch / New trip
          </button>
          {onRequestDeleteTrip && (
            <button
              type="button"
              onClick={() => onRequestDeleteTrip(activeSession)}
              aria-label={`Delete trip ${activeSession.title}`}
              className="min-h-[38px] px-3 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-500/15 dark:hover:bg-red-500/25 border border-red-200 dark:border-red-400/30 text-xs font-semibold text-red-700 dark:text-red-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          )}
        </div>
      </div>

      {/* 4-Stage Guided Progress Indicator */}
      <nav aria-label="Trip progress" className="super-card p-1.5 rounded-2xl grid grid-cols-4 gap-1">
        {STAGES.map((st) => {
          const active = stage === st.id;
          const done = stageDone(st.id);
          const check = canEnterStage({ targetStage: st.id, session: activeSession, tripItems, sessionBills });
          const locked = st.id > stage && !check.allowed;

          return (
            <button
              key={st.id}
              type="button"
              onClick={() => void navigateToStage(st.id)}
              aria-current={active ? 'step' : undefined}
              className={`min-h-[44px] px-1.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#0A5C48] text-white'
                  : done
                  ? 'text-[#0A5C48] dark:text-[#5FD1B6] bg-[#0A5C48]/8 dark:bg-[#5FD1B6]/10'
                  : locked
                  ? 'text-[#9CA7B5] dark:text-[#5B6472] opacity-75'
                  : 'text-[#5B6472] dark:text-[#9CA7B5]'
              }`}
            >
              {done && !active && <Check className="w-3.5 h-3.5 shrink-0" />}
              {locked && !active && <Lock className="w-3 h-3 shrink-0" />}
              <span className="truncate">
                {st.id}. {st.label}
              </span>
            </button>
          );
        })}
      </nav>

      {errorMsg && (
        <div role="alert" className="rounded-2xl bg-[#E05A16]/12 text-[#9B3E0E] dark:text-[#FFB48C] p-3.5 text-sm flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="flex-1">{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} aria-label="Dismiss" className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ==================== STAGE 1: PLAN ==================== */}
      {stage === 1 && (
        <div className="space-y-5">
          {/* Sub-step selector inside Plan */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            {[
              { id: 'lists' as const, label: `Lists (${lists.length})` },
              { id: 'items' as const, label: `Add Items (${tripItems.length})` },
              {
                id: 'review' as const,
                label: `Review${listCheck.incompleteItems.length > 0 ? ` (${listCheck.incompleteItems.length} incomplete)` : ''}`,
              },
            ].map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setPlanSubStep(sub.id)}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                  planSubStep === sub.id
                    ? 'bg-[#111827] dark:bg-[#F3F6FA] text-white dark:text-[#111827]'
                    : 'super-card text-[#5B6472] dark:text-[#9CA7B5]'
                }`}
              >
                {sub.label}
              </button>
            ))}
          </div>

          {/* Step 2: Create Shopping Lists */}
          {planSubStep === 'lists' && (
            <div className="space-y-4">
              <div className="super-card rounded-3xl p-5 space-y-4">
                <div>
                  <h2 className="text-base font-extrabold">Create shopping lists</h2>
                  <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5">
                    Organize your trip into lists like Grocery, Vegetables, Dairy, Household, or Personal.
                  </p>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newListName.trim()) return;
                    const created = await onCreateList(newListName.trim());
                    const nextSelected = Array.from(new Set([...activeListIds, created.id]));
                    await onStartOrUpdateSession({ selectedListIds: nextSelected });
                    setNewListName('');
                    pulseSaved();
                  }}
                  className="flex flex-col sm:flex-row gap-2.5"
                >
                  <input
                    type="text"
                    value={newListName}
                    onChange={(e) => setNewListName(e.target.value)}
                    placeholder="New list name (e.g. Grocery, Vegetables)"
                    className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm"
                  />
                  <button
                    type="submit"
                    className="min-h-[46px] px-5 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FolderPlus className="w-4 h-4" />
                    Add list
                  </button>
                </form>

                <div className="flex flex-wrap gap-2">
                  {QUICK_LIST_NAMES.filter(
                    (q) => !lists.some((l) => l.name.toLowerCase() === q.toLowerCase()),
                  ).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={async () => {
                        const created = await onCreateList(preset);
                        await onStartOrUpdateSession({
                          selectedListIds: Array.from(new Set([...activeListIds, created.id])),
                        });
                        pulseSaved();
                      }}
                      className="min-h-[34px] px-3 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold text-[#5B6472] hover:text-[#0A5C48] cursor-pointer"
                    >
                      + {preset}
                    </button>
                  ))}
                </div>
              </div>

              {lists.length > 0 && (
                <div className="super-card rounded-3xl divide-y divide-[#111827]/6 dark:divide-white/8 overflow-hidden">
                  {lists.map((l) => {
                    const count = items.filter((i) => i.listId === l.id).length;
                    const included = activeListIds.includes(l.id);
                    return (
                      <div key={l.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <input
                            type="checkbox"
                            checked={included}
                            onChange={async (e) => {
                              const next = e.target.checked
                                ? Array.from(new Set([...activeListIds, l.id]))
                                : activeListIds.filter((id) => id !== l.id);
                              await onStartOrUpdateSession({ selectedListIds: next });
                              pulseSaved();
                            }}
                            aria-label={`Include ${l.name} in trip`}
                            className="w-5 h-5 accent-[#0A5C48] cursor-pointer shrink-0"
                          />
                          {renamingListId === l.id ? (
                            <div className="flex items-center gap-2 flex-1">
                              <input
                                type="text"
                                value={renameText}
                                onChange={(e) => setRenameText(e.target.value)}
                                className="min-h-[38px] px-3 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] text-sm flex-1"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  if (renameText.trim()) await onRenameList(l.id, renameText.trim());
                                  setRenamingListId(null);
                                }}
                                className="min-h-[38px] px-3 rounded-lg bg-[#0A5C48] text-white text-xs font-semibold cursor-pointer"
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <div className="min-w-0">
                              <p className="text-sm font-bold truncate">{l.name}</p>
                              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] tabular-nums">
                                {count} item{count === 1 ? '' : 's'}
                              </p>
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {onClearList && count > 0 && (
                            confirmClearListId === l.id ? (
                              <button
                                type="button"
                                onClick={async () => {
                                  await onClearList(l.id);
                                  setConfirmClearListId(null);
                                }}
                                className="min-h-[34px] px-2.5 rounded-lg bg-[#E05A16] text-white text-xs font-semibold cursor-pointer"
                              >
                                Clear all
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmClearListId(l.id)}
                                className="min-h-[34px] px-2.5 rounded-lg text-xs font-semibold text-[#5B6472] cursor-pointer"
                              >
                                Clear
                              </button>
                            )
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingListId(l.id);
                              setRenameText(l.name);
                            }}
                            aria-label={`Rename ${l.name}`}
                            className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-[#5B6472] hover:bg-[#F4F6F9] cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          {confirmDeleteListId === l.id ? (
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteList(l.id);
                                setConfirmDeleteListId(null);
                                if (selectedListId === l.id) setSelectedListId('all');
                              }}
                              className="min-h-[34px] px-2.5 rounded-lg bg-[#E05A16] text-white text-xs font-semibold cursor-pointer"
                            >
                              Delete
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteListId(l.id)}
                              aria-label={`Delete ${l.name}`}
                              className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-[#5B6472] hover:text-[#E05A16] cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={lists.length === 0}
                  onClick={() => setPlanSubStep('items')}
                  className="min-h-[48px] px-6 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  Continue to Add Items
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Add Items (4 Clear Input Methods) */}
          {planSubStep === 'items' && (
            <div className="space-y-4">
              {/* List filter tabs */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => setSelectedListId('all')}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedListId === 'all'
                      ? 'bg-[#0A5C48] text-white'
                      : 'super-card text-[#5B6472] dark:text-[#9CA7B5]'
                  }`}
                >
                  All Items ({tripItems.length})
                </button>
                {lists.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setSelectedListId(l.id)}
                    className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                      selectedListId === l.id
                        ? 'bg-[#0A5C48] text-white'
                        : 'super-card text-[#5B6472] dark:text-[#9CA7B5]'
                    }`}
                  >
                    {l.name} ({items.filter((i) => i.listId === l.id).length})
                  </button>
                ))}
              </div>

              {/* 4 input methods card */}
              <div className="super-card rounded-3xl p-5 space-y-4">
                <div>
                  <h2 className="text-base font-extrabold">Add items</h2>
                  <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5">
                    Add manually, paste multiple items, speak, or scan a handwritten list. Items missing quantity or unit save as Needs Details.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={lists.length === 0}
                    onClick={() => onOpenAiEntry('bulk', selectedListId !== 'all' ? selectedListId : lists[0]?.id || '')}
                    className="min-h-[46px] px-2 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6]" />
                    <span>Multiple</span>
                  </button>
                  <button
                    type="button"
                    disabled={lists.length === 0}
                    onClick={() => onOpenAiEntry('voice', selectedListId !== 'all' ? selectedListId : lists[0]?.id || '')}
                    className="min-h-[46px] px-2 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Mic className="w-4 h-4 text-[#E05A16]" />
                    <span>Voice</span>
                  </button>
                  <button
                    type="button"
                    disabled={lists.length === 0}
                    onClick={() => onOpenAiEntry('scan', selectedListId !== 'all' ? selectedListId : lists[0]?.id || '')}
                    className="min-h-[46px] px-2 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Camera className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6]" />
                    <span>Scan list</span>
                  </button>
                </div>

                {/* Manual add form */}
                <form onSubmit={handleAddManualItem} noValidate className="space-y-3 pt-2 border-t border-[#111827]/7 dark:border-white/8">
                  <div className="grid grid-cols-12 gap-2.5">
                    <div className="col-span-12 sm:col-span-5">
                      <label htmlFor="add-item-name" className="block text-xs font-semibold mb-1">
                        Item name <span className="text-[#E05A16]">*</span>
                      </label>
                      <input
                        id="add-item-name"
                        type="text"
                        value={itemName}
                        onChange={(e) => {
                          setItemName(e.target.value);
                          if (e.target.value.length >= 3) setItemCategory(guessCategory(e.target.value));
                        }}
                        placeholder="e.g. Basmati Rice"
                        className={`w-full min-h-[46px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm border focus:outline-none ${
                          itemNameTouched && !itemName.trim() ? 'border-[#E05A16]' : 'border-transparent focus:border-[#0A5C48]'
                        }`}
                      />
                    </div>
                    <div className="col-span-6 sm:col-span-3">
                      <label htmlFor="add-item-qty" className="block text-xs font-semibold mb-1">
                        Quantity <span className="text-[#E05A16]">*</span>
                      </label>
                      <input
                        id="add-item-qty"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={itemQty}
                        onChange={(e) => setItemQty(e.target.value)}
                        placeholder="e.g. 2"
                        className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums"
                      />
                    </div>
                    <div className="col-span-6 sm:col-span-4">
                      <label htmlFor="add-item-unit" className="block text-xs font-semibold mb-1">
                        Unit <span className="text-[#E05A16]">*</span>
                      </label>
                      <select
                        id="add-item-unit"
                        value={itemUnit}
                        onChange={(e) => setItemUnit(e.target.value)}
                        className="w-full min-h-[46px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm"
                      >
                        <option value="">Select unit</option>
                        {STANDARD_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label htmlFor="add-item-brand" className="block text-[11px] font-semibold text-[#5B6472] mb-1">
                        Brand <span className="font-normal">(Optional)</span>
                      </label>
                      <input
                        id="add-item-brand"
                        type="text"
                        value={itemBrand}
                        onChange={(e) => setItemBrand(e.target.value)}
                        placeholder="e.g. India Gate"
                        className="w-full min-h-[40px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="add-item-cat" className="block text-[11px] font-semibold text-[#5B6472] mb-1">
                        Category <span className="font-normal">(Optional)</span>
                      </label>
                      <select
                        id="add-item-cat"
                        value={itemCategory}
                        onChange={(e) => setItemCategory(e.target.value)}
                        className="w-full min-h-[40px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs"
                      >
                        {GROCERY_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="add-item-notes" className="block text-[11px] font-semibold text-[#5B6472] mb-1">
                        Notes <span className="font-normal">(Optional)</span>
                      </label>
                      <input
                        id="add-item-notes"
                        type="text"
                        value={itemNotes}
                        onChange={(e) => setItemNotes(e.target.value)}
                        placeholder="e.g. Aged rice"
                        className="w-full min-h-[40px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs"
                      />
                    </div>
                  </div>

                  {(itemQty === '' || itemUnit === '') && itemName.trim() !== '' && (
                    <p className="text-xs text-[#C24A0E] dark:text-[#FFB48C]">
                      Missing quantity or unit will save as a draft marked Needs Details. You can complete it in Review List.
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={addingItem || lists.length === 0}
                    className="w-full sm:w-auto min-h-[46px] px-6 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {addingItem ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                    Add item
                  </button>
                </form>
              </div>

              {/* Saved items */}
              {visibleItemsInStage1.length > 0 && (
                <div className="super-card rounded-3xl divide-y divide-[#111827]/6 dark:divide-white/8 overflow-hidden">
                  {visibleItemsInStage1.map((item) => {
                    const missing = getItemMissingFields(item);
                    const needsDetails = missing.length > 0;
                    const editing = editingItemId === item.id;
                    return (
                      <div key={item.id} className="p-4">
                        {editing ? (
                          <div className="space-y-2">
                            <div className="grid grid-cols-12 gap-2">
                              <input
                                type="text"
                                defaultValue={item.name}
                                onBlur={(e) => {
                                  if (e.target.value.trim() && e.target.value !== item.name) {
                                    void onUpdateItemDetails(item.id, { name: e.target.value.trim() });
                                  }
                                }}
                                className="col-span-12 sm:col-span-5 min-h-[40px] px-3 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] text-sm font-semibold"
                              />
                              <input
                                type="number"
                                min="0"
                                step="any"
                                defaultValue={item.quantity > 0 ? item.quantity : ''}
                                placeholder="Qty"
                                onBlur={(e) =>
                                  void onUpdateItemDetails(item.id, { quantity: Number(e.target.value) || 0 })
                                }
                                className="col-span-5 sm:col-span-3 min-h-[40px] px-2.5 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums"
                              />
                              <select
                                value={item.unit}
                                onChange={(e) => void onUpdateItemDetails(item.id, { unit: e.target.value })}
                                className="col-span-7 sm:col-span-4 min-h-[40px] px-2 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] text-sm"
                              >
                                <option value="">Select unit</option>
                                {STANDARD_UNITS.map((u) => (
                                  <option key={u} value={u}>
                                    {u}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => setEditingItemId(null)}
                                className="min-h-[36px] px-4 rounded-lg bg-[#0A5C48] text-white text-xs font-semibold cursor-pointer"
                              >
                                Done
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA]">
                                {item.name}
                                {item.brand ? ` · ${item.brand}` : ''}
                              </p>
                              <p
                                className={`text-xs mt-0.5 tabular-nums ${
                                  needsDetails
                                    ? 'text-[#C24A0E] dark:text-[#FFB48C] font-semibold'
                                    : 'text-[#5B6472] dark:text-[#9CA7B5]'
                                }`}
                              >
                                {needsDetails
                                  ? `Needs Details: missing ${missing.join(' & ')}`
                                  : `${item.quantity} ${item.unit} · ${item.category}${selectedListId === 'all' ? ` · ${listMap.get(item.listId)?.name || 'List'}` : ''}`}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => setEditingItemId(item.id)}
                                aria-label={`Edit ${item.name}`}
                                className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-[#5B6472] cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void onDeleteItem(item.id)}
                                aria-label={`Delete ${item.name}`}
                                className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-[#5B6472] hover:text-[#E05A16] cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setPlanSubStep('lists')}
                  className="min-h-[48px] px-5 rounded-xl super-card text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => setPlanSubStep('review')}
                  className="min-h-[48px] px-6 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  Review List
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Step 4: Review Shopping List */}
          {planSubStep === 'review' && (
            <div className="space-y-4">
              <div className="super-card rounded-3xl p-5 space-y-4">
                <div>
                  <h2 className="text-base font-extrabold">Review shopping list</h2>
                  <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5">
                    Every item must have a name, quantity above 0, and a unit before moving to Estimate.
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                  <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3">
                    <p className="text-[11px] text-[#5B6472]">Total lists</p>
                    <p className="text-xl font-extrabold tabular-nums mt-0.5">{activeListIds.length}</p>
                  </div>
                  <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3">
                    <p className="text-[11px] text-[#5B6472]">Total items</p>
                    <p className="text-xl font-extrabold tabular-nums mt-0.5">{tripItems.length}</p>
                  </div>
                  <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3">
                    <p className="text-[11px] text-[#5B6472]">Complete</p>
                    <p className="text-xl font-extrabold tabular-nums text-[#0A5C48] dark:text-[#5FD1B6] mt-0.5">
                      {listCheck.completeItems.length}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3">
                    <p className="text-[11px] text-[#5B6472]">Incomplete</p>
                    <p
                      className={`text-xl font-extrabold tabular-nums mt-0.5 ${
                        listCheck.incompleteItems.length > 0 ? 'text-[#E05A16]' : ''
                      }`}
                    >
                      {listCheck.incompleteItems.length}
                    </p>
                  </div>
                </div>
              </div>

              {/* Grouped incomplete items — distinctly highlighted in amber */}
              {listCheck.incompleteItems.length > 0 && (
                <div className={`rounded-3xl p-5 space-y-3 ${STATUS_TONE_CLASSES.pending.surface}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      tone="pending"
                      label="Needs Details"
                      count={listCheck.incompleteItems.length}
                      size="sm"
                      iconVariant="alert"
                    />
                    <span className="text-xs font-medium text-amber-900 dark:text-amber-200">
                      Fill in missing quantities or units to unlock Estimate
                    </span>
                  </div>
                  <div className="divide-y divide-[#111827]/7 dark:divide-white/8">
                    {listCheck.incompleteItems.map((item) => (
                      <div key={item.id} className="py-3 grid grid-cols-12 gap-2 items-center">
                        <span className="col-span-12 sm:col-span-4 text-sm font-bold truncate">
                          {item.name}
                        </span>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="any"
                          defaultValue={item.quantity > 0 ? item.quantity : ''}
                          placeholder="Qty *"
                          aria-label={`Quantity for ${item.name}`}
                          onBlur={(e) => {
                            const val = Number(e.target.value);
                            if (val > 0) void onUpdateItemDetails(item.id, { quantity: val });
                          }}
                          className={`col-span-4 sm:col-span-3 min-h-[42px] px-2.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums border ${
                            !(Number(item.quantity) > 0) ? 'border-[#E05A16]' : 'border-transparent'
                          }`}
                        />
                        <select
                          value={item.unit}
                          aria-label={`Unit for ${item.name}`}
                          onChange={(e) => void onUpdateItemDetails(item.id, { unit: e.target.value })}
                          className={`col-span-6 sm:col-span-4 min-h-[42px] px-2 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs border ${
                            !item.unit.trim() ? 'border-[#E05A16]' : 'border-transparent'
                          }`}
                        >
                          <option value="">Unit *</option>
                          {STANDARD_UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => void onDeleteItem(item.id)}
                          aria-label={`Remove ${item.name}`}
                          className="col-span-2 sm:col-span-1 min-h-[42px] flex items-center justify-center text-[#5B6472] hover:text-[#E05A16] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {listCheck.ready && (
                <div className="rounded-2xl bg-[#0A5C48]/10 text-[#0A5C48] dark:text-[#5FD1B6] p-4 text-sm font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  All {tripItems.length} item{tripItems.length === 1 ? '' : 's'} have valid names, quantities, and units.
                </div>
              )}

              {!listCheck.ready && listCheck.message && (
                <p className="text-xs text-[#C24A0E] dark:text-[#FFB48C] px-1">
                  {listCheck.message}
                </p>
              )}

              <div className="flex justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setPlanSubStep('items')}
                  className="min-h-[48px] px-5 rounded-xl super-card text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </button>
                <button
                  type="button"
                  disabled={!listCheck.ready}
                  onClick={() => void navigateToStage(2)}
                  className="min-h-[48px] px-6 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-sm font-bold inline-flex items-center gap-2 disabled:opacity-45 cursor-pointer"
                >
                  Continue to Estimate
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== STAGE 2: ESTIMATE ==================== */}
      {stage === 2 && (
        <div className="space-y-5">
          {estimateOutdated && (
            <div role="alert" className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 p-4 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>Estimate Outdated:</strong> Your shopping list changed after you last reviewed this estimate. Review prices below or skip estimation to continue.
              </span>
            </div>
          )}

          <div className="super-card rounded-3xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5]">
                  Estimated trip total
                </p>
                <p className="text-3xl font-extrabold tabular-nums mt-0.5">
                  {formatINR(totalEstimated)}
                </p>
                <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-1 tabular-nums">
                  {estimateCheck.pricedCount} priced · {estimateCheck.unpricedCount} without price · {estimateCheck.unavailableCount} marked unavailable · {estimateCheck.excludedCount} excluded
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleApplyHistoryPrices()}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold cursor-pointer"
                >
                  Use past prices
                </button>
                <button
                  type="button"
                  disabled={estimating || !isOnline}
                  onClick={() => void handleRunAiEstimate()}
                  className="min-h-[42px] px-4 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {estimating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  Estimate Prices
                </button>
                <button
                  type="button"
                  onClick={() => setShowCompare((v) => !v)}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Scale className="w-3.5 h-3.5 text-[#0A5C48]" />
                  {showCompare ? 'Hide Local Prices' : 'Compare Local Prices'}
                </button>
              </div>
            </div>

            {estimateNotice && (
              <p className="text-xs text-[#0A5C48] dark:text-[#5FD1B6] bg-[#0A5C48]/8 rounded-xl p-3">
                {estimateNotice}
              </p>
            )}
          </div>

          {showCompare && (
            <PriceComparisonPanel
              items={tripItems}
              localQuotes={localQuotes}
              priceHistory={priceHistory}
              profile={profile}
              isOnline={isOnline}
              onAddLocalQuote={onAddLocalQuote}
              onDeleteLocalQuote={onDeleteLocalQuote}
              onApplyQuoteEstimate={async (itemId, unitPrice, source) => {
                const target = tripItems.find((t) => t.id === itemId);
                if (!target) return;
                await onUpdateItemEstimate(itemId, {
                  estimatedUnitPrice: unitPrice,
                  estimatedTotal: Number((unitPrice * target.quantity).toFixed(2)),
                  priceSource: source,
                  priceConfidence: source === 'ai' ? 'medium' : 'high',
                  priceUnavailable: false,
                });
                pulseSaved();
              }}
            />
          )}

          {/* Items estimate table */}
          <div className="super-card rounded-3xl divide-y divide-[#111827]/6 dark:divide-white/8 overflow-hidden">
            {tripItems.map((item) => {
              const editing = editingEstItemId === item.id;
              return (
                <div
                  key={item.id}
                  className={`p-4 space-y-2.5 ${item.excludedFromEstimate ? 'opacity-55' : ''}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold truncate">{item.name}</p>
                      <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] tabular-nums mt-0.5">
                        {item.quantity} {item.unit} ·{' '}
                        {item.excludedFromEstimate
                          ? 'Excluded from estimate'
                          : item.priceUnavailable
                          ? 'Price unavailable'
                          : PRICE_SOURCE_LABELS[item.priceSource]}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-extrabold tabular-nums">
                        {item.excludedFromEstimate || item.priceUnavailable
                          ? '—'
                          : formatINR(item.estimatedTotal)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingEstItemId(editing ? null : item.id)}
                      className="min-h-[34px] px-3 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold cursor-pointer"
                    >
                      {editing ? 'Close' : 'Edit Price'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateItemEstimate(item.id, {
                          estimatedUnitPrice: 0,
                          estimatedTotal: 0,
                          priceSource: 'none',
                          priceConfidence: 'none',
                          priceUnavailable: !item.priceUnavailable,
                        })
                      }
                      className="min-h-[34px] px-3 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold cursor-pointer"
                    >
                      {item.priceUnavailable ? 'Undo unavailable' : 'Mark price unavailable'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateItemDetails(item.id, {
                          excludedFromEstimate: !item.excludedFromEstimate,
                        })
                      }
                      className="min-h-[34px] px-3 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold cursor-pointer"
                    >
                      {item.excludedFromEstimate ? 'Include Item' : 'Exclude Item'}
                    </button>
                  </div>

                  {editing && (
                    <div className="flex items-center gap-2 pt-1">
                      <span className="text-xs text-[#5B6472]">₹</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        defaultValue={item.estimatedUnitPrice || ''}
                        placeholder={`Rate per ${item.unit}`}
                        onBlur={(e) => {
                          const rate = Math.max(0, Number(e.target.value) || 0);
                          void onUpdateItemEstimate(item.id, {
                            estimatedUnitPrice: rate,
                            estimatedTotal: Number((rate * item.quantity).toFixed(2)),
                            priceSource: rate > 0 ? 'user' : 'none',
                            priceConfidence: rate > 0 ? 'high' : 'none',
                            priceUnavailable: false,
                          });
                          pulseSaved();
                        }}
                        className="w-32 min-h-[40px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums"
                      />
                      <span className="text-xs text-[#5B6472]">/ {item.unit}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {estimateVersions.length > 0 && (
            <p className="text-[11px] text-[#5B6472] px-1">
              Latest saved snapshot: {estimateVersions[0].label} ({formatINR(estimateVersions[0].totalEstimated)})
            </p>
          )}

          <div className="flex flex-col sm:flex-row justify-between gap-2.5">
            <button
              type="button"
              onClick={() => void navigateToStage(1)}
              className="min-h-[48px] px-5 rounded-xl super-card text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Plan
            </button>
            <div className="flex flex-col sm:flex-row gap-2.5 flex-1 sm:justify-end">
              <button
                type="button"
                onClick={() => void handleConfirmEstimateAndShop(true)}
                className="min-h-[48px] px-4 rounded-xl super-card text-xs font-bold cursor-pointer"
              >
                Skip estimation for this trip
              </button>
              <button
                type="button"
                disabled={!estimateCheck.ready}
                onClick={() => void handleConfirmEstimateAndShop(false)}
                className="min-h-[48px] px-6 rounded-xl bg-[#E05A16] hover:bg-[#BA450D] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer"
              >
                Start Shopping
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== STAGE 3: SHOP ==================== */}
      {stage === 3 && (
        <div className="space-y-4">
          <div className="rounded-3xl bg-[#0A5C48] text-white p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-baseline gap-6">
              <div>
                <p className="text-xs text-white/75">Running actual</p>
                <p className="text-2xl font-extrabold tabular-nums">{formatINR(calculatedActual)}</p>
              </div>
              <div>
                <p className="text-xs text-white/75">Estimated</p>
                <p className="text-lg font-bold tabular-nums text-white/90">{formatINR(totalEstimated)}</p>
              </div>
              <div>
                <p className="text-xs text-white/75">Resolved</p>
                <p className="text-lg font-bold tabular-nums">
                  {tripItems.length - shopCheck.pendingCount}/{tripItems.length}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onOpenScanner}
                className="min-h-[42px] px-4 rounded-xl bg-white text-[#0A5C48] hover:bg-emerald-50 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <ScanLine className="w-4 h-4" />
                {sessionBills.length > 0 ? 'Scan another bill' : 'Scan bill'}
              </button>
              <button
                type="button"
                onClick={() => setShowExtraItemForm((v) => !v)}
                className="min-h-[42px] px-4 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add extra item
              </button>
            </div>
          </div>

          {/* Stage 3 Scanned Bills & Cross-Check Strip */}
          {(() => {
            const unlinkedInfo = countUnlinkedBillLines(sessionBills);
            const mismatchBills = sessionBills.filter(
              (b) => !isBillExcluded(b) && (b.status === 'needs_correction' || validateSavedBillMath(b).status === 'mismatch'),
            );
            if (sessionBills.length === 0) {
              return (
                <div className="rounded-2xl bg-blue-50/80 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-400/25 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-blue-900 dark:text-blue-200">
                  <span>
                    Have receipts from one or more shops? Tap <strong>Scan bill</strong> to auto-update purchased items, catch quantity differences, and add extra items.
                  </span>
                </div>
              );
            }
            return (
              <div className="super-card rounded-3xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <ReceiptText className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6]" />
                    <p className="text-xs font-extrabold text-[#111827] dark:text-[#F3F6FA]">
                      Scanned bills ({sessionBills.length})
                    </p>
                    {mismatchBills.length > 0 && (
                      <StatusBadge
                        tone="error"
                        label="Math mismatch"
                        count={mismatchBills.length}
                      />
                    )}
                    {unlinkedInfo.unlinkedCount > 0 && (
                      <StatusBadge
                        tone="pending"
                        label="Unlinked / extra items"
                        count={unlinkedInfo.unlinkedCount}
                        iconVariant="alert"
                      />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onOpenScanner}
                    className="min-h-[34px] px-3 rounded-lg bg-[#0A5C48]/10 text-[#0A5C48] dark:text-[#5FD1B6] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ScanLine className="w-3.5 h-3.5" />
                    + Add bill
                  </button>
                </div>

                {unlinkedInfo.unlinkedCount > 0 && (
                  <p className="text-[11px] font-medium text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/25 rounded-xl px-3 py-2">
                    {unlinkedInfo.unlinkedCount} bill line{unlinkedInfo.unlinkedCount === 1 ? ' is' : 's are'} not linked to your checklist yet. Tap <strong>Cross-check</strong> on a bill below to rectify additional purchases or quantity differences.
                  </p>
                )}

                <div className="divide-y divide-[#111827]/6 dark:divide-white/8 rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] px-3.5">
                  {sessionBills.map((b) => {
                    const excluded = isBillExcluded(b);
                    const mathOk = validateSavedBillMath(b).status === 'passed';
                    const unlinkedLines = (b.lineItems || []).filter(
                      (li) => (li.name || '').trim() && !li.matchedItemId,
                    ).length;
                    return (
                      <div key={b.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold truncate">{b.shopName || 'Store'}</span>
                            <span className="font-extrabold tabular-nums">{formatINR(b.totalAmount, true)}</span>
                            <StatusBadge
                              tone={getBillStatusTone(b.status, mathOk ? 'passed' : 'mismatch')}
                              label={
                                excluded
                                  ? BILL_STATUS_LABELS[b.status]
                                  : !mathOk
                                  ? 'Mismatch'
                                  : b.status === 'verified'
                                  ? 'Verified'
                                  : 'Review'
                              }
                            />
                            {!excluded && unlinkedLines > 0 && (
                              <StatusBadge
                                tone="pending"
                                label={`${unlinkedLines} to check`}
                                iconVariant="alert"
                              />
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {onCrossCheckBill && !excluded && (b.lineItems || []).length > 0 && (
                            <button
                              type="button"
                              onClick={() => onCrossCheckBill(b)}
                              className="min-h-[32px] px-2.5 rounded-lg bg-[#0A5C48] hover:bg-[#074335] text-white font-bold cursor-pointer"
                            >
                              Cross-check
                            </button>
                          )}
                          {onInspectBill && (
                            <button
                              type="button"
                              onClick={() => onInspectBill(b)}
                              className={`min-h-[32px] px-2.5 rounded-lg font-semibold cursor-pointer ${
                                !mathOk && !excluded
                                  ? 'bg-red-600 text-white'
                                  : 'bg-white dark:bg-[#192320] text-[#111827] dark:text-[#F3F6FA]'
                              }`}
                            >
                              {!mathOk && !excluded ? 'Fix' : 'Edit'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {showExtraItemForm && (
            <form onSubmit={handleAddExtraItem} className="super-card rounded-3xl p-4 space-y-3">
              <p className="text-xs font-bold">Add an extra item not in your original list</p>
              <div className="grid grid-cols-12 gap-2">
                <input
                  type="text"
                  value={extraName}
                  onChange={(e) => setExtraName(e.target.value)}
                  placeholder="Item name *"
                  className="col-span-12 sm:col-span-5 min-h-[42px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm"
                />
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={extraQty}
                  onChange={(e) => setExtraQty(e.target.value)}
                  placeholder="Qty *"
                  className="col-span-4 sm:col-span-2 min-h-[42px] px-2.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums"
                />
                <select
                  value={extraUnit}
                  onChange={(e) => setExtraUnit(e.target.value)}
                  className="col-span-4 sm:col-span-2 min-h-[42px] px-2 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs"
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
                  value={extraAmount}
                  onChange={(e) => setExtraAmount(e.target.value)}
                  placeholder="₹ Paid *"
                  className="col-span-4 sm:col-span-3 min-h-[42px] px-2.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums"
                />
              </div>
              <div className="flex flex-wrap gap-2 justify-between items-center">
                <input
                  type="text"
                  value={extraShop}
                  onChange={(e) => setExtraShop(e.target.value)}
                  placeholder="Shop name (optional)"
                  className="flex-1 min-w-[160px] min-h-[40px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs"
                />
                <button
                  type="submit"
                  className="min-h-[40px] px-5 rounded-xl bg-[#0A5C48] text-white text-xs font-bold cursor-pointer"
                >
                  Add to checklist
                </button>
              </div>
            </form>
          )}

          {/* Checklist rows */}
          <div className="super-card rounded-3xl divide-y divide-[#111827]/6 dark:divide-white/8 overflow-hidden">
            {tripItems.map((item) => {
              const pCheck = validateItemPurchase(item, matchedBillIds);
              const bought = isBoughtStatus(item.status);
              const expanded = expandedShopItemId === item.id || (!pCheck.valid && item.status !== 'pending');
              return (
                <div key={item.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold">
                        {item.name}
                        {item.substituteName ? ` → ${item.substituteName}` : ''}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="text-xs text-[#5B6472] dark:text-[#9CA7B5] tabular-nums">
                          Plan {item.quantity} {item.unit} · Est. {formatINR(item.estimatedTotal)}
                        </span>
                        <StatusBadge
                          tone={getItemStatusTone(item.status, !pCheck.valid && item.status !== 'pending')}
                          label={ITEM_STATUS_LABELS[item.status]}
                          iconVariant={!pCheck.valid && item.status !== 'pending' ? 'alert' : 'default'}
                        />
                      </div>
                      {!pCheck.valid && item.status !== 'pending' && pCheck.reason && (
                        <p className="text-xs font-semibold text-amber-900 dark:text-amber-200 mt-1">
                          {pCheck.reason}
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-extrabold tabular-nums">
                        {bought ? formatINR(item.actualTotal) : '—'}
                      </p>
                      <button
                        type="button"
                        onClick={() => setExpandedShopItemId(expandedShopItemId === item.id ? null : item.id)}
                        className="text-xs font-semibold text-[#0A5C48] dark:text-[#5FD1B6] mt-0.5 cursor-pointer"
                      >
                        {expanded ? 'Hide' : 'Update'}
                      </button>
                    </div>
                  </div>

                  {/* Quick status buttons */}
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'purchased', label: 'Purchased' },
                        { id: 'partial', label: 'Partial' },
                        { id: 'unavailable', label: 'Unavailable' },
                        { id: 'not_purchased', label: 'Not Purchased' },
                        { id: 'substituted', label: 'Substitute' },
                      ] as Array<{ id: ItemStatus; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={async () => {
                          const needsPrice = isBoughtStatus(opt.id);
                          const nextQty = needsPrice ? item.actualQuantity || item.quantity : 0;
                          const nextTotal = needsPrice ? item.actualTotal || item.estimatedTotal : 0;
                          const nextUnit = needsPrice && nextQty > 0 ? Number((nextTotal / nextQty).toFixed(2)) : 0;
                          await onUpdateItemPurchase(item.id, {
                            status: opt.id,
                            actualQuantity: nextQty,
                            actualUnitPrice: nextUnit,
                            actualTotal: nextTotal,
                            shopName: needsPrice ? item.shopName || defaultShop : '',
                            substituteName: opt.id === 'substituted' ? item.substituteName : '',
                            notes: item.notes,
                            sessionId: activeSession.id,
                          });
                          if (needsPrice) setExpandedShopItemId(item.id);
                          pulseSaved();
                        }}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                          item.status === opt.id
                            ? 'bg-[#0A5C48] text-white'
                            : 'bg-[#F4F6F9] dark:bg-[#0D1218] text-[#5B6472] dark:text-[#9CA7B5]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {expanded && bought && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-[#111827]/6 dark:border-white/8">
                      {item.status === 'substituted' && (
                        <div className="col-span-2 sm:col-span-4">
                          <label className="block text-[11px] font-semibold mb-1">
                            Replacement product <span className="text-[#E05A16]">*</span>
                          </label>
                          <input
                            type="text"
                            defaultValue={item.substituteName}
                            placeholder="What did you buy instead?"
                            onBlur={(e) =>
                              void onUpdateItemPurchase(item.id, {
                                status: 'substituted',
                                actualQuantity: item.actualQuantity || item.quantity,
                                actualUnitPrice: item.actualUnitPrice,
                                actualTotal: item.actualTotal,
                                shopName: item.shopName || defaultShop,
                                substituteName: e.target.value.trim(),
                                notes: item.notes,
                                sessionId: activeSession.id,
                              })
                            }
                            className="w-full min-h-[40px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm"
                          />
                        </div>
                      )}
                      <div>
                        <label className="block text-[11px] font-semibold mb-1">
                          Actual qty ({item.unit}) <span className="text-[#E05A16]">*</span>
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="any"
                          defaultValue={item.actualQuantity || item.quantity}
                          onBlur={(e) => {
                            const q = Math.max(0, Number(e.target.value) || 0);
                            const tot = item.actualTotal;
                            void onUpdateItemPurchase(item.id, {
                              status: item.status,
                              actualQuantity: q,
                              actualUnitPrice: q > 0 ? Number((tot / q).toFixed(2)) : 0,
                              actualTotal: tot,
                              shopName: item.shopName || defaultShop,
                              substituteName: item.substituteName,
                              notes: item.notes,
                              sessionId: activeSession.id,
                            });
                            pulseSaved();
                          }}
                          className="w-full min-h-[42px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold mb-1">
                          Actual ₹ amount <span className="text-[#E05A16]">*</span>
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="any"
                          defaultValue={item.actualTotal || ''}
                          placeholder={matchedBillIds.has(item.id) ? 'Matched bill' : 'Total ₹'}
                          onBlur={(e) => {
                            const tot = Math.max(0, Number(e.target.value) || 0);
                            const q = item.actualQuantity || item.quantity || 1;
                            void onUpdateItemPurchase(item.id, {
                              status: item.status,
                              actualQuantity: q,
                              actualUnitPrice: q > 0 ? Number((tot / q).toFixed(2)) : tot,
                              actualTotal: tot,
                              shopName: item.shopName || defaultShop,
                              substituteName: item.substituteName,
                              notes: item.notes,
                              sessionId: activeSession.id,
                            });
                            pulseSaved();
                          }}
                          className="w-full min-h-[42px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm font-bold tabular-nums"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[11px] font-semibold text-[#5B6472] mb-1">
                          Shop <span className="font-normal">(Optional)</span>
                        </label>
                        <input
                          type="text"
                          defaultValue={item.shopName || defaultShop}
                          placeholder="e.g. DMart / Local Kirana"
                          onBlur={(e) =>
                            void onUpdateItemPurchase(item.id, {
                              status: item.status,
                              actualQuantity: item.actualQuantity,
                              actualUnitPrice: item.actualUnitPrice,
                              actualTotal: item.actualTotal,
                              shopName: e.target.value.trim(),
                              substituteName: item.substituteName,
                              notes: item.notes,
                              sessionId: activeSession.id,
                            })
                          }
                          className="w-full min-h-[42px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {!shopCheck.ready && shopCheck.message && (
            <p className="text-xs text-[#C24A0E] dark:text-[#FFB48C] px-1">
              {shopCheck.message}
            </p>
          )}

          <div className="flex justify-between gap-3">
            <button
              type="button"
              onClick={() => void navigateToStage(2)}
              className="min-h-[48px] px-5 rounded-xl super-card text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
            <button
              type="button"
              disabled={!shopCheck.ready}
              onClick={() => void navigateToStage(4)}
              className="min-h-[48px] px-6 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-sm font-bold inline-flex items-center gap-2 disabled:opacity-45 cursor-pointer"
            >
              Continue to Bills &amp; Review
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ==================== STAGE 4: BILLS & FINAL REVIEW ==================== */}
      {stage === 4 && (
        <div className="max-w-3xl mx-auto space-y-5">
          {/* Attached Bills Section (multi-receipt, multi-shop, strict math gate) */}
          <section className="super-card rounded-3xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold">Trip bills ({sessionBills.length})</h2>
                <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5">
                  Upload multiple photos or PDFs from different shops. Small shop rounding (±₹1) is accepted automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenScanner}
                className="min-h-[42px] px-4 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ScanLine className="w-4 h-4" />
                Add / Scan bills
              </button>
            </div>

            {/* Multi-shop consolidation strip */}
            {accounting.shopsBreakdown.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {accounting.shopsBreakdown.map((shop) => (
                  <div
                    key={shop.shopName}
                    className="rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold truncate">{shop.shopName}</p>
                      <p className="text-[11px] text-[#5B6472] tabular-nums">
                        {shop.verifiedCount}/{shop.billCount - shop.excludedCount} verified
                        {shop.needsActionCount > 0 ? ` · ${shop.needsActionCount} pending` : ''}
                      </p>
                    </div>
                    <p className="font-extrabold tabular-nums text-[#0A5C48] dark:text-[#5FD1B6] shrink-0">
                      {formatINR(fromPaise(shop.verifiedTotalPaise))}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {sessionBills.length === 0 ? (
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] bg-[#F4F6F9] dark:bg-[#0D1218] rounded-2xl p-4">
                No receipts attached yet. Tap <strong>Add / Scan bills</strong> to upload one or more receipts, or confirm manual spending without a bill below.
              </p>
            ) : (
              <div className="divide-y divide-[#111827]/7 dark:divide-white/8 rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] px-4">
                {sessionBills.map((b) => {
                  const excluded = isBillExcluded(b);
                  const mathCheck = validateSavedBillMath(b);
                  const mathOk = mathCheck.status === 'passed';
                  const isMinor = mathCheck.varianceLevel === 'minor';
                  return (
                    <div key={b.id} className="py-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-bold truncate flex items-center gap-1.5">
                            <ReceiptText className="w-4 h-4 text-[#0A5C48] shrink-0" />
                            {b.shopName || 'Store'}
                            {b.receiptNumber ? (
                              <span className="text-[11px] font-normal text-[#5B6472]">#{b.receiptNumber}</span>
                            ) : null}
                          </p>
                          <div className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-1 flex flex-wrap items-center gap-1.5">
                            <span>{formatDateShort(b.purchaseDate)}</span>
                            <StatusBadge
                              tone={getBillStatusTone(b.status, mathOk || isMinor ? 'passed' : 'mismatch')}
                              label={BILL_STATUS_LABELS[b.status]}
                              iconVariant={b.status === 'pending_review' || b.status === 'unverified' ? 'alert' : 'default'}
                            />
                            {!excluded && (
                              <StatusBadge
                                tone={mathOk ? 'completed' : isMinor ? 'pending' : 'error'}
                                label={
                                  mathOk
                                    ? 'Bill OK'
                                    : isMinor
                                    ? `Small diff ${mathCheck.difference > 0 ? '+' : ''}₹${mathCheck.difference.toFixed(2)}`
                                    : `Check total ${mathCheck.difference > 0 ? '+' : ''}₹${mathCheck.difference.toFixed(2)}`
                                }
                              />
                            )}
                          </div>
                        </div>
                        <p className={`text-sm font-extrabold tabular-nums shrink-0 ${excluded ? 'line-through opacity-60' : ''}`}>
                          {formatINR(b.totalAmount, true)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {onCrossCheckBill && !excluded && (b.lineItems || []).length > 0 && (
                          <button
                            type="button"
                            onClick={() => onCrossCheckBill(b)}
                            className="min-h-[34px] px-3 rounded-lg bg-[#0A5C48]/10 hover:bg-[#0A5C48]/20 text-[#0A5C48] dark:text-[#5FD1B6] text-xs font-bold cursor-pointer"
                          >
                            Cross-check items
                          </button>
                        )}
                        {onInspectBill && (
                          <button
                            type="button"
                            onClick={() => onInspectBill(b)}
                            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                              !mathOk && !excluded
                                ? 'bg-red-600 hover:bg-red-700 text-white'
                                : 'bg-white dark:bg-[#151C25] text-[#111827] dark:text-[#F3F6FA]'
                            }`}
                          >
                            {!mathOk && !excluded ? 'Correct & verify' : 'Review / Edit'}
                          </button>
                        )}
                        {onUpdateBill && b.status !== 'verified' && !excluded && mathOk && (
                          <button
                            type="button"
                            onClick={() =>
                              void onUpdateBill(b, { status: 'verified', includedInActual: true })
                            }
                            className="min-h-[34px] px-3 rounded-lg bg-[#0A5C48] text-white text-xs font-semibold cursor-pointer"
                          >
                            Verify bill
                          </button>
                        )}
                        {onUpdateBill && !excluded && (
                          <button
                            type="button"
                            onClick={() =>
                              void onUpdateBill(b, { status: 'excluded' as BillStatus, includedInActual: false })
                            }
                            className="min-h-[34px] px-3 rounded-lg bg-white dark:bg-[#151C25] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            Exclude
                          </button>
                        )}
                        {onUpdateBill && excluded && (
                          <button
                            type="button"
                            onClick={() =>
                              void onUpdateBill(b, {
                                status: mathOk ? 'pending_review' : 'needs_correction',
                                includedInActual: true,
                              })
                            }
                            className="min-h-[34px] px-3 rounded-lg bg-white dark:bg-[#151C25] text-xs font-semibold cursor-pointer"
                          >
                            Restore
                          </button>
                        )}
                        {onDeleteBill &&
                          (confirmDeleteBillId === b.id ? (
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteBill(b);
                                setConfirmDeleteBillId(null);
                              }}
                              className="min-h-[34px] px-3 rounded-lg bg-[#E05A16] text-white text-xs font-semibold cursor-pointer"
                            >
                              Confirm delete
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteBillId(b.id)}
                              className="min-h-[34px] px-2.5 rounded-lg text-xs font-semibold text-[#C24A0E] cursor-pointer"
                            >
                              Delete
                            </button>
                          ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Unmatched bill line items for transparent review */}
            {unmatchedBillLines.length > 0 && (
              <details className="rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 p-3.5">
                <summary className="text-xs font-bold text-amber-900 dark:text-amber-200 cursor-pointer">
                  Unmatched bill items ({unmatchedBillLines.length}) — included in bill totals, not linked to list
                </summary>
                <div className="mt-2.5 divide-y divide-amber-200/60 dark:divide-amber-800/40 text-xs">
                  {unmatchedBillLines.slice(0, 20).map((li, idx) => (
                    <div key={`${li.billId}_${idx}`} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="truncate text-amber-950 dark:text-amber-100">
                        {li.name} ({li.quantity} {li.unit}) · {li.shopName}
                      </span>
                      <span className="font-bold tabular-nums shrink-0">{formatINR(li.totalPrice, true)}</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </section>

          {/* Individual Item Estimated vs Actual Comparison */}
          <ItemComparisonPanel
            summary={itemComparison}
            title="Item-by-item estimated vs actual"
          />

          {/* Consolidated Accounting & Completion */}
          <section className="super-card rounded-3xl p-6 space-y-5">
            <div>
              <h2 className="text-lg font-extrabold">Consolidated accounting &amp; finish trip</h2>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5">
                {activeSession.title} · {formatDateShort(activeSession.tripDate)}
              </p>
            </div>

            {/* Explainable consolidated breakdown */}
            <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-4 space-y-2 text-xs tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#5B6472] dark:text-[#9CA7B5]">Total purchased item amount (recorded)</span>
                <span className="font-bold">{formatINR(totalPurchasedItems, true)}</span>
              </div>
              {verifiedBillsTotal > 0 && (
                <>
                  <div className="flex justify-between text-[#5B6472] dark:text-[#9CA7B5] pl-3">
                    <span>↳ Matched to verified bills (not double-counted)</span>
                    <span>{formatINR(matchedBillItemsTotal, true)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5B6472] dark:text-[#9CA7B5]">Total verified bill amount ({billsCheck.verifiedBills.length} bill{billsCheck.verifiedBills.length === 1 ? '' : 's'})</span>
                    <span className="font-bold text-[#0A5C48] dark:text-[#5FD1B6]">{formatINR(verifiedBillsTotal, true)}</span>
                  </div>
                  <div className="flex justify-between text-[#5B6472] dark:text-[#9CA7B5] pl-3">
                    <span>↳ Unmatched bill portion (extra items, GST, round-off)</span>
                    <span>{formatINR(unmatchedBillAmountTotal, true)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5B6472] dark:text-[#9CA7B5]">Unbilled purchased items (no bill attached)</span>
                    <span className="font-bold">{formatINR(unbilledItemsTotal, true)}</span>
                  </div>
                </>
              )}
              {hasManualAdjustment && (
                <div className="flex justify-between text-[#C24A0E] dark:text-[#FFB48C]">
                  <span>Manual adjustment</span>
                  <span className="font-bold">
                    {finalTotalToUse - calculatedActual >= 0 ? '+' : '-'}
                    {formatINR(Math.abs(finalTotalToUse - calculatedActual), true)}
                  </span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-[#111827]/10 dark:border-white/10 text-sm font-extrabold">
                <span>Final confirmed expenditure</span>
                <span>{formatINR(finalTotalToUse, true)}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-[#5B6472]">Estimated expenditure</p>
                <p className="text-xl font-extrabold tabular-nums mt-0.5">{formatINR(totalEstimated, true)}</p>
                <p className="text-[11px] text-[#5B6472] mt-1">
                  {totalEstimated - finalTotalToUse >= 0 ? 'Net savings' : 'Net overspending'}:{' '}
                  <strong
                    className={
                      totalEstimated - finalTotalToUse >= 0
                        ? 'text-[#0A5C48] dark:text-[#5FD1B6]'
                        : 'text-[#C24A0E] dark:text-[#FFB48C]'
                    }
                  >
                    {formatINR(Math.abs(totalEstimated - finalTotalToUse), true)}
                  </strong>
                </p>
              </div>
              <div>
                <label htmlFor="final-actual-input" className="block text-xs font-semibold mb-1">
                  Final actual total (₹) <span className="text-[#E05A16]">*</span>
                </label>
                <input
                  id="final-actual-input"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={manualAdjustedTotal}
                  onChange={(e) => setManualAdjustedTotal(e.target.value)}
                  placeholder={calculatedActual.toFixed(2)}
                  className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-base font-extrabold tabular-nums border border-[#0A5C48]/30"
                />
                {hasManualAdjustment && (
                  <p className="text-[11px] text-[#C24A0E] font-semibold mt-1">
                    Manual override active (calculated was {formatINR(calculatedActual, true)})
                  </p>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="adj-note" className="block text-xs font-semibold text-[#5B6472] mb-1">
                Adjustment / audit note <span className="font-normal">(Optional)</span>
              </label>
              <input
                id="adj-note"
                type="text"
                value={adjustmentNote}
                onChange={(e) => setAdjustmentNote(e.target.value)}
                placeholder="e.g. Carry bag ₹10, vegetable stall cash"
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm"
              />
            </div>

            {/* Required confirmations */}
            <div className="space-y-2.5">
              {needsNoBillManualConfirm && (
                <label className="flex items-start gap-2.5 rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmNoBillManual}
                    onChange={(e) => setConfirmNoBillManual(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[#0A5C48]"
                  />
                  <span>
                    <strong>I have no bill / Enter spending manually.</strong> Confirm using my recorded actual amount of{' '}
                    <strong>{formatINR(finalTotalToUse, true)}</strong> without a receipt upload.
                  </span>
                </label>
              )}

              {hasTotalDifference && (
                <label className="flex items-start gap-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 p-3.5 text-xs text-amber-900 dark:text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmDiffAck}
                    onChange={(e) => setConfirmDiffAck(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[#E05A16]"
                  />
                  <span>
                    Verified bills + unbilled items ({formatINR(verifiedBillsTotal + unbilledItemsTotal, true)}) differ from the manual final total ({formatINR(finalTotalToUse, true)}) by {formatINR(differenceAmount, true)}. I acknowledge this adjustment.
                  </span>
                </label>
              )}

              {isZeroPurchaseTrip && (
                <label className="flex items-start gap-2.5 rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmZeroPurchases}
                    onChange={(e) => setConfirmZeroPurchases(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[#0A5C48]"
                  />
                  <span>No items were purchased on this trip. Confirm finishing with ₹0 expenditure.</span>
                </label>
              )}

              <label className="flex items-start gap-2.5 rounded-2xl bg-[#0A5C48]/6 dark:bg-[#0A5C48]/15 p-3.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmSummaryReviewed}
                  onChange={(e) => setConfirmSummaryReviewed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#0A5C48]"
                />
                <span>
                  I have reviewed the final summary, individual item comparisons, and bill reconciliation.
                </span>
              </label>
            </div>

            {/* Finish Trip Action (strict grey disabled / green enabled) */}
            <div className="space-y-2.5 pt-2">
              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => void navigateToStage(3)}
                  className="min-h-[48px] px-5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </button>
                <button
                  type="button"
                  disabled={!canFinishTrip}
                  aria-disabled={!canFinishTrip}
                  onClick={() => {
                    if (!canFinishTrip) return;
                    void handleFinishTrip();
                  }}
                  className={`flex-1 min-h-[50px] px-6 rounded-xl text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors ${
                    canFinishTrip
                      ? 'bg-[#0A5C48] hover:bg-[#074335] text-white cursor-pointer'
                      : 'bg-[#E5E7EB] dark:bg-[#2A333D] text-[#6B7280] dark:text-[#8E99A8] cursor-not-allowed'
                  }`}
                >
                  {completing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Finishing trip…
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      Finish Trip
                    </>
                  )}
                </button>
              </div>

              {finishBlockers.length > 0 && (() => {
                const hasBillMathBlocker = sessionBills.some(
                  (b) => !isBillExcluded(b) && (b.status === 'needs_correction' || validateSavedBillMath(b).status === 'mismatch'),
                );
                const blockerTone = hasBillMathBlocker ? STATUS_TONE_CLASSES.error : STATUS_TONE_CLASSES.pending;
                return (
                  <div
                    role="alert"
                    className={`rounded-xl px-4 py-3 space-y-1.5 text-xs ${blockerTone.surface}`}
                  >
                    <div className="flex items-center gap-2">
                      <StatusBadge
                        tone={hasBillMathBlocker ? 'error' : 'pending'}
                        label={hasBillMathBlocker ? 'Not ready — bill error' : 'Not ready to finish'}
                        count={finishBlockers.length}
                        iconVariant="alert"
                      />
                    </div>
                    <p className={`font-bold ${blockerTone.text}`}>
                      Complete these items to enable Finish Trip:
                    </p>
                    {finishBlockers.map((msg, i) => (
                      <p key={i} className={blockerTone.text}>
                        • {msg}
                      </p>
                    ))}
                  </div>
                );
              })()}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
