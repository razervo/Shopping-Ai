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
  ReceiptText,
  Scale,
  Ban,
  RotateCcw,
  Share2,
  Minus,
  Bell,
  Search,
  ChevronDown,
  ChevronUp,
  ListChecks,
  ShoppingBag,
  ScanSearch,
  Wallet,
} from 'lucide-react';
import { ClearableNumberInput } from './ClearableNumberInput';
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
  type PantryQueueItem,
  type PriceHistoryEntry,
  type ShoppingItem,
  type ShoppingList,
  type ShoppingSession,
  type UserProfile,
  type WhatsAppContact,
} from '../types';
import { convertUnitPrice, formatDateShort, formatINR, guessCategory, makeItemKey, todayISO } from '../lib/units';
import { computeTripAccountingPaise, fromPaise } from '../lib/money';
import { estimatePricesWithAI } from '../lib/api';
import { expandGroceryShorthand } from '../lib/groceryShorthand';
import { computePriceInsights } from '../lib/priceInsights';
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
import {
  countUnlinkedBillLines,
  findRepeatedTripItem,
  previewCombinedQuantity,
} from '../lib/billCrossCheck';
import { compareActualPurchases, compareShoppingItems } from '../lib/itemComparison';
import { computeLocalBasketSummary } from './PriceComparisonPanel';
import { EstimateComparisonHub } from './EstimateComparisonHub';
import { ItemComparisonPanel } from './ItemComparisonPanel';
import { StatusBadge } from './StatusBadge';
import { CoachTipBanner } from './CoachTipBanner';
import { ShareListSheet } from './ShareListSheet';
import { RunningLowReminderModal } from './RunningLowReminderModal';
import { buildSessionReportInput, fromShoppingItems } from '../lib/shareList';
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
  }) => Promise<ShoppingItem | void>;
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
  onOpenProductLens?: () => void;
  onInspectBill?: (bill: Bill) => void;
  onCrossCheckBill?: (bill: Bill) => void;
  onRequestDeleteTrip?: (trip: ShoppingSession) => void;
  onOpenCompletedTrip?: (session: ShoppingSession) => void;
  onLoadPurchases?: (sessionId: string) => Promise<ActualPurchase[]>;
  onLogExport?: (kind: 'export_csv' | 'export_pdf', summary: string) => Promise<void>;
  coachTipStep?: number | null;
  onCoachNext?: () => void;
  onCoachSkip?: () => void;
  whatsappContacts?: WhatsAppContact[];
  onAddWhatsAppContact?: (input: { name: string; phone: string }) => void;
  onDeleteWhatsAppContact?: (id: string) => void;
  pantryQueue?: PantryQueueItem[];
  onRemovePantryItems?: (ids: string[]) => void;
  onSaveLocation?: (patch: {
    state?: string;
    district?: string;
    locality?: string;
    postalCode?: string;
  }) => void;
  onNotify?: (msg: string) => void;
}

const STAGES = [
  { id: 1, label: 'Plan', shortLabel: 'Plan' },
  { id: 2, label: 'Estimate', shortLabel: 'Est.' },
  { id: 3, label: 'Shop', shortLabel: 'Shop' },
  { id: 4, label: 'Review & Finish', shortLabel: 'Finish' },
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
  onOpenProductLens,
  onInspectBill,
  onCrossCheckBill,
  onRequestDeleteTrip,
  onOpenCompletedTrip,
  onLoadPurchases,
  onLogExport,
  coachTipStep = null,
  onCoachNext,
  onCoachSkip,
  whatsappContacts = [],
  onAddWhatsAppContact,
  onDeleteWhatsAppContact,
  pantryQueue = [],
  onRemovePantryItems,
  onSaveLocation,
  onNotify,
}) => {
  const [stage, setStage] = useState<number>(activeSession?.stage || 1);
  const [planSubStep, setPlanSubStep] = useState<'lists' | 'items' | 'review'>('items');
  const [stage1Filter, setStage1Filter] = useState<'all' | 'incomplete'>('all');
  const [selectedListId, setSelectedListId] = useState<string>('all');
  const [showCreateTrip, setShowCreateTrip] = useState<boolean>(false);
  const [estimateTab, setEstimateTab] = useState<'estimate' | 'compare'>('estimate');
  const [showManualOptional, setShowManualOptional] = useState<boolean>(false);
  const [shareSheetOpen, setShareSheetOpen] = useState<boolean>(false);
  const [shareSheetMode, setShareSheetMode] = useState<'list' | 'estimate' | 'completed_trip'>('list');
  const [queuedPantryIds, setQueuedPantryIds] = useState<string[]>([]);
  const [pantryReminderOpen, setPantryReminderOpen] = useState<boolean>(false);
  const [pantryReminderHandled, setPantryReminderHandled] = useState<boolean>(false);
  const [prefilledEstUnitPrice, setPrefilledEstUnitPrice] = useState<number | null>(null);
  const [addingBuyAgainKey, setAddingBuyAgainKey] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create Trip form (Stage 1 Step 1)
  const [newTripTitle, setNewTripTitle] = useState('');
  const [newTripDate, setNewTripDate] = useState(todayISO());
  const [newTripNotes, setNewTripNotes] = useState('');
  const [tripCreateMode, setTripCreateMode] = useState<'reuse' | 'fresh'>('fresh');
  const [selectedTemplateListIds, setSelectedTemplateListIds] = useState<string[]>([]);
  const [showTemplatesDrawer, setShowTemplatesDrawer] = useState<boolean>(false);
  const [highlightedShopItemId, setHighlightedShopItemId] = useState<string | null>(null);
  const [repeatPrompt, setRepeatPrompt] = useState<{
    existing: ShoppingItem;
    incoming: {
      listId: string;
      name: string;
      quantity: number;
      unit: string;
      brand?: string;
      category: string;
      notes?: string;
      estimatedUnitPrice?: number;
    };
    combined: { quantity: number; unit: string } | null;
    clearManualAfter?: boolean;
  } | null>(null);
  const [lastTripMissed, setLastTripMissed] = useState<ActualPurchase[]>([]);
  const [lastTripTitle, setLastTripTitle] = useState<string>('');
  const [queuedMissedIds, setQueuedMissedIds] = useState<string[]>([]);
  const [addingMissedKey, setAddingMissedKey] = useState<string | null>(null);
  const [tripFormAttempted, setTripFormAttempted] = useState(false);
  const [creatingTrip, setCreatingTrip] = useState(false);
  const [confirmDeleteTripId, setConfirmDeleteTripId] = useState<string | null>(null);

  // Lists state (Stage 1 Step 2)
  const [newListName, setNewListName] = useState('');
  const [renamingListId, setRenamingListId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [confirmDeleteListId, setConfirmDeleteListId] = useState<string | null>(null);
  const [confirmClearListId, setConfirmClearListId] = useState<string | null>(null);

  // Add item manual form (Stage 1 — hidden until user taps "+ Add item" to save space)
  const [showManualAddForm, setShowManualAddForm] = useState(false);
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
  const [estimateError, setEstimateError] = useState<string | null>(null);
  const [editingEstItemId, setEditingEstItemId] = useState<string | null>(null);
  const [editEstValue, setEditEstValue] = useState<string>('');

  // Stage 3 Shop state
  const [expandedShopItemId, setExpandedShopItemId] = useState<string | null>(null);
  const [shopFilter, setShopFilter] = useState<'all' | 'pending' | 'bought'>('all');
  const [shopQuery, setShopQuery] = useState('');
  const [swipeState, setSwipeState] = useState<{
    id: string;
    startX: number;
    startY: number;
    dx: number;
    locked: boolean;
  } | null>(null);
  const [markingAllPending, setMarkingAllPending] = useState(false);
  const [showExtraItemForm, setShowExtraItemForm] = useState(false);
  const [extraName, setExtraName] = useState('');
  const [extraQty, setExtraQty] = useState('1');
  const [extraUnit, setExtraUnit] = useState('piece');
  const [extraAmount, setExtraAmount] = useState('');
  const [extraShop, setExtraShop] = useState(defaultShop || '');

  const priceInsights = useMemo(() => computePriceInsights(priceHistory), [priceHistory]);

  // Stage 4 Bills & Finish state
  const [manualAdjustedTotal, setManualAdjustedTotal] = useState('');
  const [adjustmentNote, setAdjustmentNote] = useState('');
  const [confirmZeroPurchases, setConfirmZeroPurchases] = useState(false);
  const [confirmNoBillManual, setConfirmNoBillManual] = useState(false);
  const [confirmSummaryReviewed, setConfirmSummaryReviewed] = useState(false);
  const [confirmDiffAck, setConfirmDiffAck] = useState(false);
  const [confirmDeleteBillId, setConfirmDeleteBillId] = useState<string | null>(null);
  const [showFinishBills, setShowFinishBills] = useState(false);
  const [showFinishItems, setShowFinishItems] = useState(false);
  const [showFinishAccounting, setShowFinishAccounting] = useState(false);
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
  const lastCompletedTrip = useMemo(() => {
    const done = sessions.filter((s) => s.status === 'completed');
    if (done.length === 0) return null;
    return [...done].sort(
      (a, b) =>
        (Number(b.completedAtMs) || Number(b.createdAt) || 0) -
        (Number(a.completedAtMs) || Number(a.createdAt) || 0),
    )[0];
  }, [sessions]);

  // Keep selected template lists synced when lists exist
  useEffect(() => {
    if (lists.length === 0) {
      setTripCreateMode('fresh');
      setSelectedTemplateListIds([]);
      return;
    }
    setSelectedTemplateListIds((prev) => {
      const liveIds = new Set(lists.map((l) => l.id));
      const kept = prev.filter((id) => liveIds.has(id));
      return kept.length > 0 ? kept : lists.map((l) => l.id);
    });
  }, [lists]);

  // Load missed/unbought items from the most recent completed trip
  useEffect(() => {
    let cancelled = false;
    if (!lastCompletedTrip || !onLoadPurchases) {
      setLastTripMissed([]);
      setLastTripTitle('');
      return;
    }
    setLastTripTitle(lastCompletedTrip.title);
    onLoadPurchases(lastCompletedTrip.id)
      .then((rows) => {
        if (cancelled) return;
        const missed = rows.filter(
          (r) =>
            r.itemName.trim().length > 0 &&
            (r.status === 'not_purchased' ||
              r.status === 'unavailable' ||
              r.status === 'partial' ||
              r.status === 'pending'),
        );
        setLastTripMissed(missed);
      })
      .catch(() => {
        if (!cancelled) setLastTripMissed([]);
      });
    return () => {
      cancelled = true;
    };
  }, [lastCompletedTrip, onLoadPurchases]);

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

  const localBasketSummary = useMemo(
    () => computeLocalBasketSummary(tripItems, localQuotes),
    [tripItems, localQuotes],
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
    const base =
      selectedListId === 'all' ? tripItems : items.filter((i) => i.listId === selectedListId);
    if (stage1Filter === 'incomplete') {
      return base.filter((i) => getItemMissingFields(i).length > 0);
    }
    return base;
  }, [selectedListId, tripItems, items, stage1Filter]);

  // Auto-open Running low reminder popup inside Create Trip whenever saved notes exist
  const isCreateTripVisible = !activeSession || showCreateTrip;
  useEffect(() => {
    if (isCreateTripVisible && pantryQueue.length > 0 && !pantryReminderHandled) {
      setPantryReminderOpen(true);
    }
    if (!isCreateTripVisible) {
      setPantryReminderHandled(false);
    }
  }, [isCreateTripVisible, pantryQueue.length, pantryReminderHandled]);

  // Smart auto-fill memory from past purchases + local quotes
  const historyMemory = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        name: string;
        quantity: number;
        unit: string;
        category: string;
        unitPrice: number;
        lastTotal: number;
        shopName: string;
        count: number;
        lastDate: string;
      }
    >();
    const sorted = [...priceHistory].sort((a, b) =>
      (b.purchasedDate || '').localeCompare(a.purchasedDate || ''),
    );
    for (const ph of sorted) {
      const k = ph.itemKey || makeItemKey(ph.itemName);
      if (!k) continue;
      const existing = map.get(k);
      if (!existing) {
        const qty = ph.originalQuantity > 0 ? ph.originalQuantity : 1;
        const unitPrice = ph.originalTotal > 0 ? Number((ph.originalTotal / qty).toFixed(2)) : 0;
        map.set(k, {
          key: k,
          name: ph.itemName,
          quantity: qty,
          unit: ph.originalUnit || 'unit',
          category: ph.category || guessCategory(ph.itemName),
          unitPrice,
          lastTotal: ph.originalTotal || 0,
          shopName: ph.shopName || '',
          count: 1,
          lastDate: ph.purchasedDate || '',
        });
      } else {
        existing.count += 1;
      }
    }
    for (const q of localQuotes) {
      const k = q.itemKey || makeItemKey(q.itemName);
      if (!k || map.has(k)) continue;
      const qty = q.quantity > 0 ? q.quantity : 1;
      map.set(k, {
        key: k,
        name: q.itemName,
        quantity: qty,
        unit: q.unit || 'unit',
        category: guessCategory(q.itemName),
        unitPrice: q.priceTotal > 0 ? Number((q.priceTotal / qty).toFixed(2)) : 0,
        lastTotal: q.priceTotal || 0,
        shopName: q.shopName || '',
        count: 1,
        lastDate: q.checkedDate || '',
      });
    }
    return map;
  }, [priceHistory, localQuotes]);

  const smartMatch = useMemo(() => {
    const q = makeItemKey(itemName);
    if (q.length < 2) return null;
    const exact = historyMemory.get(q);
    if (exact) return exact;
    let best: ReturnType<typeof historyMemory.get> = undefined;
    for (const entry of historyMemory.values()) {
      if (entry.key.startsWith(q) || makeItemKey(entry.name).includes(q)) {
        if (!best || entry.count > best.count) best = entry;
      }
    }
    return best || null;
  }, [itemName, historyMemory]);

  const frequentBuyAgain = useMemo(() => {
    const existingKeys = new Set(tripItems.map((i) => makeItemKey(i.name)));
    return Array.from(historyMemory.values())
      .filter((entry) => !existingKeys.has(entry.key))
      .sort((a, b) => b.count - a.count || b.lastDate.localeCompare(a.lastDate))
      .slice(0, 8);
  }, [historyMemory, tripItems]);

  const groupedStage1Items = useMemo(() => {
    const orderMap = new Map<string, number>();
    GROCERY_CATEGORIES.forEach((c, idx) => orderMap.set(c, idx));
    const groups = new Map<string, ShoppingItem[]>();
    for (const item of visibleItemsInStage1) {
      const cat = item.category || guessCategory(item.name) || 'Other';
      const list = groups.get(cat) || [];
      list.push(item);
      groups.set(cat, list);
    }
    return Array.from(groups.entries()).sort((a, b) => {
      const oa = orderMap.get(a[0]) ?? 99;
      const ob = orderMap.get(b[0]) ?? 99;
      return oa - ob || a[0].localeCompare(b[0]);
    });
  }, [visibleItemsInStage1]);

  const finalTotalToUse =
    manualAdjustedTotal.trim() !== ''
      ? Math.max(0, Number(manualAdjustedTotal) || 0)
      : calculatedActual;
  const hasManualAdjustment = manualAdjustedTotal.trim() !== '' && Math.abs(finalTotalToUse - calculatedActual) > 0.01;
  const differenceAmount = Math.abs(verifiedBillsTotal + unbilledItemsTotal - finalTotalToUse);
  const hasTotalDifference = verifiedBillsTotal > 0 && differenceAmount > 0.01;
  const isZeroPurchaseTrip = shopCheck.purchasedCount === 0;
  const needsNoBillManualConfirm = !isZeroPurchaseTrip && billsCheck.verifiedBills.length === 0;

  // Build explicit human-readable blockers with direct jump actions for Finish Trip button gating
  const finishBlockers: Array<{
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  }> = [];
  if (!shopCheck.ready && shopCheck.message) {
    finishBlockers.push({
      message: shopCheck.message,
      actionLabel: 'Go to Shop',
      onAction: () => void navigateToStage(3),
    });
  }
  if (!billsCheck.ready && billsCheck.message) {
    finishBlockers.push({
      message: billsCheck.message,
      actionLabel: 'Review bills',
      onAction: () => {
        const el = document.getElementById('stage-4-bills');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
    });
  }
  if (needsNoBillManualConfirm && !confirmNoBillManual) {
    finishBlockers.push({
      message: 'Confirm “I have no bill / Enter spending manually” (or add & verify a receipt).',
      actionLabel: 'Confirm below',
      onAction: () => {
        const el = document.getElementById('stage-4-confirmations');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      },
    });
  }
  if (hasTotalDifference && !confirmDiffAck) {
    finishBlockers.push({
      message: 'Acknowledge the difference between calculated total and manual final total.',
      actionLabel: 'Review diff',
      onAction: () => {
        const el = document.getElementById('stage-4-confirmations');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      },
    });
  }
  if (isZeroPurchaseTrip && !confirmZeroPurchases) {
    finishBlockers.push({
      message: 'Confirm finishing with ₹0 expenditure (no items bought).',
      actionLabel: 'Confirm below',
      onAction: () => {
        const el = document.getElementById('stage-4-confirmations');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      },
    });
  }
  if (!confirmSummaryReviewed) {
    finishBlockers.push({
      message: 'Tick the final summary review confirmation checkbox above.',
      actionLabel: 'Tick box',
      onAction: () => {
        const el = document.getElementById('stage-4-confirmations');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      },
    });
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

  // Helper to add a missed item from the last completed trip into a target list
  const addMissedItemToList = async (missed: ActualPurchase, targetListId: string) => {
    const qty =
      missed.status === 'partial' && missed.plannedQuantity > missed.quantityPurchased
        ? Number((missed.plannedQuantity - missed.quantityPurchased).toFixed(2))
        : missed.plannedQuantity > 0
        ? missed.plannedQuantity
        : 1;
    await onAddItem({
      listId: targetListId,
      name: missed.itemName.trim(),
      quantity: qty,
      unit: missed.unit || 'piece',
      category: missed.category || guessCategory(missed.itemName),
      notes: missed.status === 'partial' ? 'Remaining from last trip' : 'Missed on last trip',
      estimatedUnitPrice:
        missed.estimatedUnitPrice > 0
          ? missed.estimatedUnitPrice
          : missed.unitPrice > 0
          ? missed.unitPrice
          : undefined,
    });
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
      // One Trip = One dedicated scoped list. Templates COPY items in cleanly so editing
      // or checking off today's trip never mutates saved templates or other trips.
      const freshList = await onCreateList(newTripTitle.trim());
      const chosenListIds = [freshList.id];
      const shouldCopyTemplates = tripCreateMode === 'reuse' && selectedTemplateListIds.length > 0;

      const created = await onCreateNewTrip({
        title: newTripTitle.trim(),
        tripDate: newTripDate,
        notes: newTripNotes.trim(),
        selectedListIds: chosenListIds,
      });

      if (shouldCopyTemplates) {
        const templateItems = items.filter(
          (i) => selectedTemplateListIds.includes(i.listId) && !i.excludedFromEstimate,
        );
        const copiedKeys = new Set<string>();
        for (const ti of templateItems) {
          const key = makeItemKey(ti.name);
          if (copiedKeys.has(key)) continue;
          copiedKeys.add(key);
          await onAddItem({
            listId: freshList.id,
            name: ti.name,
            quantity: ti.quantity > 0 ? ti.quantity : 1,
            unit: ti.unit || 'piece',
            brand: ti.brand || '',
            category: ti.category || guessCategory(ti.name),
            notes: ti.notes || '',
            estimatedUnitPrice: ti.estimatedUnitPrice > 0 ? ti.estimatedUnitPrice : undefined,
          });
        }
      }

      // Add any missed items the user queued from the last trip
      const targetListId = chosenListIds[0];
      if (targetListId && queuedMissedIds.length > 0) {
        const existingKeys = new Set(
          items
            .filter((i) => chosenListIds.includes(i.listId))
            .map((i) => makeItemKey(i.name)),
        );
        for (const id of queuedMissedIds) {
          const missed = lastTripMissed.find((m) => m.id === id);
          if (!missed) continue;
          const key = makeItemKey(missed.itemName);
          if (!existingKeys.has(key)) {
            await addMissedItemToList(missed, targetListId);
            existingKeys.add(key);
          }
        }
      }

      // Add any Running low note items selected in the reminder popup, then remove ONLY those added items from the note
      const addedPantryIds: string[] = [];
      if (targetListId && queuedPantryIds.length > 0) {
        const existingKeys = new Set(
          items
            .filter((i) => chosenListIds.includes(i.listId))
            .map((i) => makeItemKey(i.name)),
        );
        for (const id of queuedPantryIds) {
          const note = pantryQueue.find((n) => n.id === id);
          if (!note) continue;
          const key = makeItemKey(note.name);
          const mem = historyMemory.get(key);
          if (!existingKeys.has(key)) {
            await onAddItem({
              listId: targetListId,
              name: note.name,
              quantity: note.quantity || mem?.quantity || 1,
              unit: note.unit || mem?.unit || 'piece',
              category: note.category || mem?.category || guessCategory(note.name),
              notes: note.urgency === 'urgent' ? 'Urgent from Running low note' : 'From Running low note',
              estimatedUnitPrice: mem && mem.unitPrice > 0 ? mem.unitPrice : undefined,
            });
            existingKeys.add(key);
          }
          addedPantryIds.push(id);
        }
        if (addedPantryIds.length > 0) {
          onRemovePantryItems?.(addedPantryIds);
        }
      }

      setNewTripTitle('');
      setNewTripNotes('');
      setQueuedMissedIds([]);
      setQueuedPantryIds([]);
      setPantryReminderHandled(false);
      setTripFormAttempted(false);
      setShowCreateTrip(false);
      setStage(1);
      setPlanSubStep('items');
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
            {completedSummary && (
              <button
                type="button"
                onClick={() => setShareSheetOpen(true)}
                aria-label="Share or download completed trip"
                title="Share & download trip"
                className="sm:col-span-2 min-h-[44px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#1B2430] border border-[#111827]/8 dark:border-white/10 text-sm font-bold text-[#0A5C48] dark:text-[#5FD1B6] inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>Share</span>
              </button>
            )}
          </div>
        </section>

        <ShareListSheet
          open={shareSheetOpen}
          onClose={() => setShareSheetOpen(false)}
          title={completedSummary.title || 'Completed Trip'}
          mode="completed_trip"
          completedSession={completedSummary}
          completedReport={buildSessionReportInput(
            completedSummary,
            completedPurchasesSnapshot,
            completedBillsSnapshot,
          )}
          contacts={whatsappContacts}
          onAddContact={onAddWhatsAppContact}
          onDeleteContact={onDeleteWhatsAppContact}
          onLoadPurchases={onLoadPurchases}
          onLogExport={onLogExport}
          onCopied={onNotify}
        />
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

          {/* Reuse saved template vs Start fresh choice */}
          {lists.length > 0 && (
            <div className="space-y-2.5 pt-1">
              <p className="text-xs font-semibold text-[#111827] dark:text-[#E5EBF3]">
                Starting list
              </p>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218]">
                <button
                  type="button"
                  onClick={() => setTripCreateMode('fresh')}
                  className={`min-h-[42px] px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    tripCreateMode === 'fresh'
                      ? 'bg-[#0A5C48] text-white'
                      : 'text-[#5B6472] dark:text-[#9CA7B5]'
                  }`}
                >
                  Start blank trip
                </button>
                <button
                  type="button"
                  onClick={() => setTripCreateMode('reuse')}
                  className={`min-h-[42px] px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    tripCreateMode === 'reuse'
                      ? 'bg-[#0A5C48] text-white'
                      : 'text-[#5B6472] dark:text-[#9CA7B5]'
                  }`}
                >
                  Copy from template
                </button>
              </div>
              {tripCreateMode === 'reuse' ? (
                <div className="space-y-1.5 rounded-xl bg-[#F4F6F9]/70 dark:bg-[#0D1218]/70 p-3">
                  <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5]">
                    Copies items into this trip — your saved templates stay untouched:
                  </p>
                  <div className="space-y-1.5">
                    {lists.map((l) => {
                      const count = items.filter((i) => i.listId === l.id).length;
                      const checked = selectedTemplateListIds.includes(l.id);
                      return (
                        <label
                          key={l.id}
                          className="flex items-center justify-between gap-2 text-xs py-1 px-1.5 rounded-lg hover:bg-white/60 dark:hover:bg-white/5 cursor-pointer"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setSelectedTemplateListIds((prev) =>
                                  e.target.checked
                                    ? Array.from(new Set([...prev, l.id]))
                                    : prev.filter((id) => id !== l.id),
                                );
                              }}
                              className="w-4 h-4 accent-[#0A5C48]"
                            />
                            <span className="font-semibold truncate text-[#111827] dark:text-[#F3F6FA]">
                              {l.name}
                            </span>
                          </span>
                          <span className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] tabular-nums shrink-0">
                            {count} item{count === 1 ? '' : 's'}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] px-1">
                  Creates a brand-new empty list for this trip. Your existing saved lists stay safe as templates.
                </p>
              )}
            </div>
          )}

          {/* Missed / unbought items from the last completed trip */}
          {lastTripMissed.length > 0 && (
            <div className="rounded-2xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/50 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-amber-950 dark:text-amber-100 flex items-center gap-1.5">
                    <RotateCcw className="w-3.5 h-3.5 text-[#E05A16] shrink-0" />
                    Missed from last trip ({lastTripMissed.length})
                  </p>
                  <p className="text-[11px] text-amber-900/75 dark:text-amber-200/80 truncate">
                    From {lastTripTitle}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const allIds = lastTripMissed.map((m) => m.id);
                    const allQueued = allIds.every((id) => queuedMissedIds.includes(id));
                    setQueuedMissedIds(allQueued ? [] : allIds);
                  }}
                  className="min-h-[34px] px-3 rounded-lg bg-[#0A5C48] text-white text-[11px] font-bold shrink-0 cursor-pointer"
                >
                  {lastTripMissed.every((m) => queuedMissedIds.includes(m.id))
                    ? 'Remove all'
                    : 'Add all'}
                </button>
              </div>
              <div className="divide-y divide-amber-200/60 dark:divide-amber-800/40 max-h-48 overflow-y-auto">
                {lastTripMissed.map((m) => {
                  const queued = queuedMissedIds.includes(m.id);
                  const qtyLabel =
                    m.status === 'partial' && m.plannedQuantity > m.quantityPurchased
                      ? `${Number((m.plannedQuantity - m.quantityPurchased).toFixed(2))} ${m.unit || 'unit'} left`
                      : `${m.plannedQuantity || 1} ${m.unit || 'unit'}`;
                  return (
                    <div
                      key={m.id}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-amber-950 dark:text-amber-100 truncate">
                          {m.itemName}
                        </p>
                        <p className="text-[11px] text-amber-900/75 dark:text-amber-200/75 tabular-nums">
                          {qtyLabel} · {ITEM_STATUS_LABELS[m.status]}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setQueuedMissedIds((prev) =>
                            queued ? prev.filter((id) => id !== m.id) : [...prev, m.id],
                          )
                        }
                        className={`min-h-[32px] px-3 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer ${
                          queued
                            ? 'bg-[#0A5C48] text-white'
                            : 'bg-white dark:bg-[#151C25] text-[#0A5C48] dark:text-[#5FD1B6] border border-[#0A5C48]/25'
                        }`}
                      >
                        {queued ? 'Added ✓' : 'Add'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Compact summary when Running low note items are queued or skipped */}
          {pantryQueue.length > 0 && (
            <div className="rounded-2xl bg-[#0A5C48]/6 dark:bg-[#5FD1B6]/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-2 min-w-0 font-semibold text-[#0A5C48] dark:text-[#5FD1B6]">
                <Bell className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {queuedPantryIds.length > 0
                    ? `${queuedPantryIds.length} of ${pantryQueue.length} Running low note${pantryQueue.length === 1 ? '' : 's'} will be added & cleared`
                    : `${pantryQueue.length} item${pantryQueue.length === 1 ? '' : 's'} waiting in Running low note`}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setPantryReminderOpen(true)}
                className="font-bold text-[#0A5C48] dark:text-[#5FD1B6] underline cursor-pointer shrink-0 whitespace-nowrap"
              >
                {queuedPantryIds.length > 0 ? 'Edit' : 'Review'}
              </button>
            </div>
          )}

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
              {queuedPantryIds.length + queuedMissedIds.length > 0
                ? `Create Trip (+${queuedPantryIds.length + queuedMissedIds.length})`
                : 'Create Trip'}
            </button>
          </div>
        </form>

        <RunningLowReminderModal
          open={pantryReminderOpen}
          notes={pantryQueue}
          onAddSelected={(ids) => {
            setQueuedPantryIds(ids);
            setPantryReminderOpen(false);
            setPantryReminderHandled(true);
            onNotify?.(`${ids.length} note item${ids.length === 1 ? '' : 's'} queued for this trip`);
          }}
          onSkip={() => {
            setPantryReminderOpen(false);
            setPantryReminderHandled(true);
          }}
        />

        {coachTipStep === 2 && onCoachNext && onCoachSkip && (
          <CoachTipBanner
            tip={{
              step: 2,
              totalSteps: 4,
              title: 'Start fresh or reuse a saved list',
              body: 'Pick an existing grocery list template so you do not retype staples, or start fresh—and tap Add on any missed items from your last trip.',
            }}
            onNext={onCoachNext}
            onSkip={onCoachSkip}
          />
        )}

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

  const ensureTripListId = async (): Promise<string> => {
    const live =
      activeListIds.find((id) => lists.some((l) => l.id === id)) || lists[0]?.id;
    if (live) return live;
    const createdList = await onCreateList(activeSession?.title?.trim() || 'Trip List');
    if (activeSession) {
      await onStartOrUpdateSession({ selectedListIds: [createdList.id] });
    }
    return createdList.id;
  };

  const commitAddItemOrPrompt = async (
    incoming: {
      listId: string;
      name: string;
      quantity: number;
      unit: string;
      brand?: string;
      category: string;
      notes?: string;
      estimatedUnitPrice?: number;
    },
    clearManualAfter = false,
  ): Promise<boolean> => {
    const existing = findRepeatedTripItem(incoming.name, tripItems);
    if (existing) {
      const addQty = incoming.quantity > 0 ? incoming.quantity : 1;
      const addUnit = incoming.unit?.trim() || existing.unit || 'piece';
      const combined = previewCombinedQuantity(
        existing.quantity > 0 ? existing.quantity : 0,
        existing.unit || addUnit,
        addQty,
        addUnit,
      );
      setRepeatPrompt({
        existing,
        incoming: { ...incoming, quantity: incoming.quantity, unit: incoming.unit || addUnit },
        combined,
        clearManualAfter,
      });
      return false;
    }

    await onAddItem(incoming);
    if (clearManualAfter) {
      setItemName('');
      setItemQty('');
      setItemUnit('');
      setItemBrand('');
      setItemNotes('');
      setPrefilledEstUnitPrice(null);
      setItemNameTouched(false);
    }
    pulseSaved();
    return true;
  };

  const handleAddManualItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setItemNameTouched(true);
    setErrorMsg(null);
    if (!itemName.trim()) {
      setErrorMsg('Enter an item name before adding.');
      return;
    }
    const qtyNum = itemQty.trim() === '' ? 0 : Math.max(0, Number(itemQty) || 0);
    setAddingItem(true);
    setSaveState('saving');
    try {
      const targetList = await ensureTripListId();
      const expandedName = expandGroceryShorthand(itemName.trim());
      await commitAddItemOrPrompt(
        {
          listId: targetList,
          name: expandedName,
          quantity: qtyNum,
          unit: itemUnit.trim(),
          brand: itemBrand.trim(),
          category: itemCategory || guessCategory(expandedName),
          notes: itemNotes.trim(),
          estimatedUnitPrice:
            prefilledEstUnitPrice && prefilledEstUnitPrice > 0 ? prefilledEstUnitPrice : undefined,
        },
        true,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not add item.');
    } finally {
      setAddingItem(false);
    }
  };

  const handleRunAiEstimate = async () => {
    setErrorMsg(null);
    setEstimateError(null);
    setEstimateNotice(null);
    if (!isOnline) {
      setEstimateError('You are offline. Enter prices manually or apply past purchase prices.');
      return;
    }
    const eligible = tripItems.filter(
      (i) => !i.excludedFromEstimate && !i.priceUnavailable && i.priceSource !== 'user',
    );
    if (eligible.length === 0) {
      setEstimateNotice(
        'All included items already have custom prices or are marked unavailable. Tap Edit Price to change any rate.',
      );
      return;
    }
    const candidates = eligible.filter((i) => Number(i.quantity) > 0 && Boolean(i.unit?.trim()));
    if (candidates.length === 0) {
      setEstimateError('Add quantity and unit to your items in Plan before running Estimate Prices.');
      return;
    }
    setEstimating(true);
    try {
      const results = await estimatePricesWithAI(
        candidates.map((c) => ({
          id: c.id,
          name: c.name,
          quantity: Number(c.quantity),
          unit: c.unit.trim(),
          category: c.category || 'Grocery & Staples',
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
      if (updated === 0) {
        setEstimateError('Could not get prices for these items right now. Please try again or enter prices manually.');
        return;
      }
      const skippedCount = eligible.length - candidates.length;
      setEstimateNotice(
        `Applied indicative AI estimates for ${updated} item${updated === 1 ? '' : 's'}${
          skippedCount > 0 ? ` (${skippedCount} skipped — missing qty/unit)` : ''
        }. Review prices before starting shopping.`,
      );
      pulseSaved();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI price estimation failed.';
      setEstimateError(msg);
      setErrorMsg(msg);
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
    const qty = Number(extraQty);
    const amt = Number(extraAmount);
    if (!extraName.trim() || !(qty > 0) || !(amt > 0)) {
      setErrorMsg('Enter item name, quantity (>0), and actual ₹ amount (>0).');
      return;
    }
    setSaveState('saving');
    const targetList = await ensureTripListId();
    // Ensure the target list belongs to the active session so the added extra always shows in Stage 3
    if (!activeListIds.includes(targetList)) {
      await onStartOrUpdateSession({
        selectedListIds: Array.from(new Set([...activeListIds, targetList])),
      });
    }
    const addedItemName = expandGroceryShorthand(extraName.trim());
    const addedItem = await onAddItem({
      listId: targetList,
      name: addedItemName,
      quantity: qty,
      unit: extraUnit || 'piece',
      category: guessCategory(addedItemName),
      notes: 'Extra · Added while shopping',
      initialPurchase: {
        status: 'purchased',
        actualQuantity: qty,
        actualUnitPrice: Number((amt / qty).toFixed(2)),
        actualTotal: Number(amt.toFixed(2)),
        shopName: extraShop.trim() || defaultShop || '',
        sessionId: activeSession.id,
      },
    });
    // Guarantee the newly added extra item is immediately visible (never trapped behind 'To buy' filter or search)
    setShopQuery('');
    if (shopFilter === 'pending') setShopFilter('all');
    if (addedItem && typeof addedItem === 'object' && 'id' in addedItem) {
      setHighlightedShopItemId(String(addedItem.id));
      window.setTimeout(() => setHighlightedShopItemId((curr) => (curr === String(addedItem.id) ? null : curr)), 4500);
    }
    setExtraName('');
    setExtraQty('1');
    setExtraAmount('');
    setShowExtraItemForm(false);
    pulseSaved();
    onNotify?.(`Added extra "${addedItemName}" (${formatINR(amt)}) to Bought`);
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
            className="min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#1B2430] text-xs font-semibold text-[#111827] dark:text-[#F3F6FA] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            <Plus className="w-3.5 h-3.5 text-[#0A5C48] dark:text-[#5FD1B6]" />
            Switch / New trip
          </button>
          {onRequestDeleteTrip && (
            <button
              type="button"
              onClick={() => onRequestDeleteTrip(activeSession)}
              className="min-h-[42px] px-3.5 rounded-xl bg-red-50 dark:bg-red-500/12 hover:bg-red-100 dark:hover:bg-red-500/20 text-xs font-semibold text-red-700 dark:text-red-300 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          )}
        </div>
      </div>

      {/* 4-Stage Guided Progress Indicator */}
      <nav aria-label="Trip progress" className="super-card p-2 rounded-2xl space-y-2">
        <div className="h-1.5 rounded-full bg-[#F4F6F9] dark:bg-[#0D1218] overflow-hidden mx-1">
          <div
            className="h-full rounded-full bg-[#0A5C48] dark:bg-[#5FD1B6] transition-all duration-300 motion-reduce:transition-none"
            style={{ width: `${Math.max(12, ((stage - 1) / 3) * 100)}%` }}
          />
        </div>
        <div className="grid grid-cols-4 gap-1">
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
                <span className="sm:hidden">
                  {st.id}. {st.shortLabel}
                </span>
                <span className="hidden sm:inline truncate">
                  {st.id}. {st.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Contextual coach tips inside active trip */}
      {coachTipStep === 2 && onCoachNext && onCoachSkip && (
        <CoachTipBanner
          tip={{
            step: 2,
            totalSteps: 4,
            title: 'Plan fast with voice or paste',
            body: 'Add items one by one, paste a WhatsApp grocery list, or speak naturally in English or Hindi—quantities auto-fill for you.',
          }}
          onNext={onCoachNext}
          onSkip={onCoachSkip}
        />
      )}
      {coachTipStep === 3 && onCoachNext && onCoachSkip && (
        <CoachTipBanner
          tip={{
            step: 3,
            totalSteps: 4,
            title: 'Follow the 4-step bar',
            body: 'Move smoothly from Plan → Estimate → Shop → Finish. The green bar shows your progress and each Next button guides your next action.',
          }}
          onNext={onCoachNext}
          onSkip={onCoachSkip}
        />
      )}
      {coachTipStep === 4 && onCoachNext && onCoachSkip && (
        <CoachTipBanner
          tip={{
            step: 4,
            totalSteps: 4,
            title: 'Scan bills & finish cleanly',
            body: 'On Step 4, scan or upload receipts, check the quick summary, tap any warning to jump straight to fix it, and tap Finish Trip.',
            actionLabel: 'Got it',
          }}
          onNext={onCoachNext}
          onSkip={onCoachSkip}
        />
      )}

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
          {/* Single Trip-First Header (Replaces confusing nested tabs) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <p className="text-xs font-bold text-[#111827] dark:text-[#F3F6FA] truncate">
                {activeSession.title || 'Trip checklist'} · {tripItems.length} item{tripItems.length === 1 ? '' : 's'}
              </p>
              {listCheck.incompleteItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPlanSubStep('items');
                    setStage1Filter('incomplete');
                  }}
                  className="text-[11px] font-bold text-[#C24A0E] dark:text-[#FFB48C] underline cursor-pointer shrink-0"
                >
                  {listCheck.incompleteItems.length} need qty/unit
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {lists.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setShowTemplatesDrawer((v) => !v);
                    setPlanSubStep('items');
                  }}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                    showTemplatesDrawer
                      ? 'bg-[#0A5C48] text-white'
                      : 'super-card text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F4F6F9] dark:hover:bg-[#1B2430]'
                  }`}
                >
                  <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>Templates</span>
                </button>
              )}
              {tripItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setShareSheetMode('list');
                    setShareSheetOpen(true);
                  }}
                  aria-label="Share or download shopping list"
                  title="Share & download list"
                  className="min-h-[38px] min-w-[38px] px-2.5 sm:px-3 rounded-xl super-card hover:bg-[#F4F6F9] dark:hover:bg-[#1B2430] text-[#111827] dark:text-[#F3F6FA] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                >
                  <Share2 className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6] shrink-0" />
                  <span className="hidden sm:inline">Share</span>
                </button>
              )}
            </div>
          </div>

          {/* Optional Saved Templates Drawer (Copy items safely into this trip) */}
          {showTemplatesDrawer && lists.length > 0 && (
            <div className="super-card rounded-3xl p-4 space-y-3 sm-fade-up">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-[#111827] dark:text-[#F3F6FA]">
                    Copy from saved templates
                  </h3>
                  <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5]">
                    Adds a copy into this trip without changing your saved template.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTemplatesDrawer(false)}
                  aria-label="Close templates"
                  className="min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center text-[#5B6472] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="divide-y divide-[#111827]/6 dark:divide-white/8">
                {lists.filter((l) => !activeListIds.includes(l.id) || lists.length === 1).map((tpl) => {
                  const tplItems = items.filter((i) => i.listId === tpl.id && !i.excludedFromEstimate);
                  return (
                    <div key={tpl.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{tpl.name}</p>
                        <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] tabular-nums">
                          {tplItems.length} item{tplItems.length === 1 ? '' : 's'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={tplItems.length === 0}
                        onClick={async () => {
                          const targetList = await ensureTripListId();
                          let added = 0;
                          for (const ti of tplItems) {
                            const didAdd = await commitAddItemOrPrompt({
                              listId: targetList,
                              name: ti.name,
                              quantity: ti.quantity > 0 ? ti.quantity : 1,
                              unit: ti.unit || 'piece',
                              brand: ti.brand || '',
                              category: ti.category || guessCategory(ti.name),
                              notes: ti.notes || '',
                              estimatedUnitPrice: ti.estimatedUnitPrice > 0 ? ti.estimatedUnitPrice : undefined,
                            });
                            if (didAdd) added += 1;
                          }
                          setShowTemplatesDrawer(false);
                          if (added > 0) onNotify?.(`Copied ${added} item${added === 1 ? '' : 's'} from ${tpl.name}`);
                        }}
                        className="min-h-[36px] px-3 rounded-xl bg-[#0A5C48] text-white text-xs font-bold cursor-pointer disabled:opacity-45 shrink-0"
                      >
                        Copy in
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setShowTemplatesDrawer(false);
                    setPlanSubStep(planSubStep === 'lists' ? 'items' : 'lists');
                  }}
                  className="text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5] hover:text-[#0A5C48] cursor-pointer"
                >
                  Manage saved templates →
                </button>
              </div>
            </div>
          )}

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
                  Next: Add Items
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Add Items (4 Clear Input Methods) */}
          {planSubStep === 'items' && (
            <div className="space-y-4">
              {/* Offer unbought items from the last completed trip that aren't already in this trip */}
              {(() => {
                const tripKeys = new Set(tripItems.map((i) => makeItemKey(i.name)));
                const unaddedMissed = lastTripMissed.filter(
                  (m) => !tripKeys.has(makeItemKey(m.itemName)),
                );
                const targetListId =
                  (selectedListId !== 'all' && lists.some((l) => l.id === selectedListId)
                    ? selectedListId
                    : activeListIds[0]) || lists[0]?.id;
                if (unaddedMissed.length === 0 || !targetListId) return null;
                return (
                  <div className="rounded-2xl bg-amber-50/75 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/50 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-amber-950 dark:text-amber-100 flex items-center gap-1.5">
                        <RotateCcw className="w-3.5 h-3.5 text-[#E05A16] shrink-0" />
                        Missed from {lastTripTitle} ({unaddedMissed.length})
                      </p>
                      <button
                        type="button"
                        disabled={addingMissedKey !== null}
                        onClick={async () => {
                          setAddingMissedKey('__all__');
                          try {
                            for (const m of unaddedMissed) {
                              await addMissedItemToList(m, targetListId);
                            }
                            pulseSaved();
                          } finally {
                            setAddingMissedKey(null);
                          }
                        }}
                        className="min-h-[34px] px-3 rounded-lg bg-[#0A5C48] text-white text-[11px] font-bold shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        {addingMissedKey === '__all__' ? 'Adding…' : 'Add all'}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {unaddedMissed.slice(0, 8).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          disabled={addingMissedKey !== null}
                          onClick={async () => {
                            setAddingMissedKey(m.id);
                            try {
                              await addMissedItemToList(m, targetListId);
                              pulseSaved();
                            } finally {
                              setAddingMissedKey(null);
                            }
                          }}
                          className="min-h-[34px] px-3 rounded-lg bg-white dark:bg-[#151C25] border border-amber-300/70 dark:border-amber-700/60 text-xs font-semibold text-amber-950 dark:text-amber-100 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#0A5C48] dark:text-[#5FD1B6]" />
                          {m.itemName}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Smart Add items card — compact quick-trigger bar, manual form hidden until clicked */}
              <div className="super-card rounded-3xl p-4 space-y-3">
                <div className={`grid grid-cols-2 ${onOpenProductLens ? 'sm:grid-cols-5' : 'sm:grid-cols-4'} gap-2`}>
                  <button
                    type="button"
                    onClick={async () => {
                      const dest = await ensureTripListId();
                      onOpenAiEntry('bulk', dest);
                    }}
                    aria-label="Paste multiple items"
                    className="min-h-[56px] px-2 py-2 rounded-2xl bg-indigo-50 dark:bg-indigo-950/35 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200/80 dark:border-indigo-700/40 text-indigo-700 dark:text-indigo-300 flex flex-col items-center justify-center gap-0.5 text-center cursor-pointer transition-colors"
                  >
                    <Sparkles className="w-4 h-4 shrink-0" />
                    <span className="text-xs font-bold leading-tight">Multiple</span>
                    <span className="text-[10px] font-medium opacity-75 leading-tight">Paste list</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const dest = await ensureTripListId();
                      onOpenAiEntry('voice', dest);
                    }}
                    aria-label="Voice grocery entry"
                    className="min-h-[56px] px-2 py-2 rounded-2xl bg-amber-50 dark:bg-amber-950/35 hover:bg-amber-100 dark:hover:bg-amber-900/50 border border-amber-200/80 dark:border-amber-700/40 text-amber-800 dark:text-amber-300 flex flex-col items-center justify-center gap-0.5 text-center cursor-pointer transition-colors"
                  >
                    <Mic className="w-4 h-4 shrink-0" />
                    <span className="text-xs font-bold leading-tight">Voice</span>
                    <span className="text-[10px] font-medium opacity-75 leading-tight">Speak items</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const dest = await ensureTripListId();
                      onOpenAiEntry('scan', dest);
                    }}
                    aria-label="Scan handwritten or printed list"
                    className="min-h-[56px] px-2 py-2 rounded-2xl bg-sky-50 dark:bg-sky-950/35 hover:bg-sky-100 dark:hover:bg-sky-900/50 border border-sky-200/80 dark:border-sky-700/40 text-sky-700 dark:text-sky-300 flex flex-col items-center justify-center gap-0.5 text-center cursor-pointer transition-colors"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    <span className="text-xs font-bold leading-tight">Scan list</span>
                    <span className="text-[10px] font-medium opacity-75 leading-tight">Photo / PDF</span>
                  </button>
                  {onOpenProductLens && (
                    <button
                      type="button"
                      onClick={onOpenProductLens}
                      aria-label="Scan product with ShopMint Lens"
                      className="min-h-[56px] px-2 py-2 rounded-2xl bg-violet-50 dark:bg-violet-950/35 hover:bg-violet-100 dark:hover:bg-violet-900/50 border border-violet-200/80 dark:border-violet-700/40 text-violet-700 dark:text-violet-300 flex flex-col items-center justify-center gap-0.5 text-center cursor-pointer transition-colors"
                    >
                      <ScanSearch className="w-4 h-4 shrink-0" />
                      <span className="text-xs font-bold leading-tight">Lens</span>
                      <span className="text-[10px] font-medium opacity-75 leading-tight">Check pack</span>
                    </button>
                  )}
                  <button
                    type="button"
                    aria-expanded={showManualAddForm}
                    onClick={() => setShowManualAddForm((v) => !v)}
                    className={`min-h-[56px] px-2 py-2 rounded-2xl border flex flex-col items-center justify-center gap-0.5 text-center cursor-pointer transition-colors ${
                      onOpenProductLens ? 'col-span-2 sm:col-span-1' : ''
                    } ${
                      showManualAddForm
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-emerald-50 dark:bg-emerald-950/35 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-700/40'
                    }`}
                  >
                    {showManualAddForm ? <X className="w-4 h-4 shrink-0" /> : <Plus className="w-4 h-4 shrink-0" />}
                    <span className="text-xs font-bold leading-tight">{showManualAddForm ? 'Close' : 'Add item'}</span>
                    <span className="text-[10px] font-medium opacity-75 leading-tight">{showManualAddForm ? 'Hide form' : 'Manually'}</span>
                  </button>
                </div>

                {/* Buy-again frequent chips from past trips */}
                {frequentBuyAgain.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5]">
                      Buy again from history
                    </p>
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                      {frequentBuyAgain.map((entry) => {
                        const targetListId =
                          (selectedListId !== 'all' && lists.some((l) => l.id === selectedListId)
                            ? selectedListId
                            : activeListIds[0]) || lists[0]?.id;
                        return (
                          <button
                            key={entry.key}
                            type="button"
                            disabled={addingBuyAgainKey !== null}
                            onClick={async () => {
                              setAddingBuyAgainKey(entry.key);
                              try {
                                const dest = await ensureTripListId();
                                await commitAddItemOrPrompt({
                                  listId: dest,
                                  name: entry.name,
                                  quantity: entry.quantity,
                                  unit: entry.unit,
                                  category: entry.category,
                                  estimatedUnitPrice:
                                    entry.unitPrice > 0 ? entry.unitPrice : undefined,
                                });
                              } finally {
                                setAddingBuyAgainKey(null);
                              }
                            }}
                            className="min-h-[36px] px-3 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#0A5C48]/10 text-xs font-semibold text-[#111827] dark:text-[#E5EBF3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            <Plus className="w-3.5 h-3.5 text-[#0A5C48] dark:text-[#5FD1B6]" />
                            <span>{entry.name}</span>
                            <span className="text-[11px] font-normal text-[#5B6472] dark:text-[#9CA7B5] tabular-nums">
                              {entry.quantity} {entry.unit}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Manual add form — hidden by default until user clicks "Add item" */}
                {showManualAddForm && (
                <form onSubmit={handleAddManualItem} noValidate className="space-y-2.5 pt-2.5 border-t border-[#111827]/7 dark:border-white/8 sm-fade-up">
                  <div className="grid grid-cols-12 gap-2">
                    <div className="col-span-12 sm:col-span-5">
                      <label htmlFor="add-item-name" className="block text-[11px] font-bold mb-1 text-[#5B6472] dark:text-[#9CA7B5]">
                        Item name <span className="text-[#E05A16]">*</span>
                      </label>
                      <input
                        id="add-item-name"
                        type="text"
                        autoFocus
                        value={itemName}
                        onChange={(e) => {
                          setItemName(e.target.value);
                          setPrefilledEstUnitPrice(null);
                          if (e.target.value.length >= 3) setItemCategory(guessCategory(e.target.value));
                        }}
                        placeholder="e.g. Basmati Rice (or r.oil)"
                        className={`w-full min-h-[42px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm border focus:outline-none ${
                          itemNameTouched && !itemName.trim() ? 'border-[#E05A16]' : 'border-transparent focus:border-[#0A5C48]'
                        }`}
                      />
                    </div>
                    <div className="col-span-6 sm:col-span-3">
                      <label htmlFor="add-item-qty" className="block text-[11px] font-bold mb-1 text-[#5B6472] dark:text-[#9CA7B5]">
                        Qty <span className="text-[#E05A16]">*</span>
                      </label>
                      <ClearableNumberInput
                        id="add-item-qty"
                        value={Number(itemQty) || 0}
                        onValueChange={(next) => setItemQty(next > 0 ? String(next) : '')}
                        placeholder="e.g. 2"
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums"
                      />
                    </div>
                    <div className="col-span-6 sm:col-span-4">
                      <label htmlFor="add-item-unit" className="block text-[11px] font-bold mb-1 text-[#5B6472] dark:text-[#9CA7B5]">
                        Unit <span className="text-[#E05A16]">*</span>
                      </label>
                      <select
                        id="add-item-unit"
                        value={itemUnit}
                        onChange={(e) => setItemUnit(e.target.value)}
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm"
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

                  {/* Smart auto-fill banner from past purchases */}
                  {smartMatch && (
                    <div className="rounded-xl bg-[#0A5C48]/7 dark:bg-[#5FD1B6]/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[#0A5C48] dark:text-[#5FD1B6] tabular-nums">
                        Last bought: <strong>{smartMatch.name}</strong> · {smartMatch.quantity} {smartMatch.unit}
                        {smartMatch.lastTotal > 0 ? ` · ${formatINR(smartMatch.lastTotal)}` : ''}
                        {smartMatch.shopName ? ` (${smartMatch.shopName})` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setItemName(smartMatch.name);
                          setItemQty(String(smartMatch.quantity));
                          setItemUnit(smartMatch.unit);
                          setItemCategory(smartMatch.category);
                          setPrefilledEstUnitPrice(
                            smartMatch.unitPrice > 0 ? smartMatch.unitPrice : null,
                          );
                        }}
                        className="min-h-[30px] px-3 rounded-lg bg-[#0A5C48] text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                      >
                        Use details
                      </button>
                    </div>
                  )}

                  <div>
                    <button
                      type="button"
                      onClick={() => setShowManualOptional((v) => !v)}
                      aria-expanded={showManualOptional}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] hover:text-[#0A5C48] dark:hover:text-[#5FD1B6] cursor-pointer py-0.5"
                    >
                      {showManualOptional ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      <span>
                        {showManualOptional ? 'Hide optional details' : 'More details (brand, category, notes)'}
                      </span>
                    </button>
                    {showManualOptional && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2 sm-fade-up">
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
                            className="w-full min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs"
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
                            className="w-full min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs"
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
                            className="w-full min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {(itemQty === '' || itemUnit === '') && itemName.trim() !== '' && (
                    <p className="text-[11px] text-[#C24A0E] dark:text-[#FFB48C]">
                      Missing qty or unit saves as Needs Details.
                    </p>
                  )}

                  <div className="flex items-center gap-2 pt-0.5">
                    <button
                      type="submit"
                      disabled={addingItem}
                      className="flex-1 sm:flex-none min-h-[42px] px-5 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      {addingItem ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                      Add to trip
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowManualAddForm(false)}
                      className="min-h-[42px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </form>
                )}
              </div>

              {/* Category-grouped Smart Trip List */}
              {tripItems.length > 0 && (
                <div className="flex items-center gap-1.5 px-0.5">
                  <button
                    type="button"
                    onClick={() => setStage1Filter('all')}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                      stage1Filter === 'all'
                        ? 'bg-[#0A5C48] text-white'
                        : 'bg-[#F4F6F9] dark:bg-[#0D1218] text-[#5B6472] dark:text-[#9CA7B5]'
                    }`}
                  >
                    All ({tripItems.length})
                  </button>
                  {listCheck.incompleteItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setStage1Filter('incomplete')}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                        stage1Filter === 'incomplete'
                          ? 'bg-[#E05A16] text-white'
                          : 'bg-[#E05A16]/12 text-[#B94B12] dark:text-[#FFB48C]'
                      }`}
                    >
                      Needs details ({listCheck.incompleteItems.length})
                    </button>
                  )}
                </div>
              )}

              {groupedStage1Items.length > 0 && (
                <div className="space-y-4">
                  {groupedStage1Items.map(([category, categoryItems]) => (
                    <section key={category} className="space-y-1.5">
                      <div className="flex items-center justify-between px-1">
                        <h3 className="text-xs font-bold text-[#5B6472] dark:text-[#9CA7B5]">
                          {category} · {categoryItems.length}
                        </h3>
                      </div>
                      <div className="super-card rounded-3xl divide-y divide-[#111827]/6 dark:divide-white/8 overflow-hidden">
                        {categoryItems.map((item) => {
                          const missing = getItemMissingFields(item);
                          const needsDetails = missing.length > 0;
                          const editing = editingItemId === item.id;
                          const step =
                            item.unit === 'g' || item.unit === 'ml'
                              ? 50
                              : item.unit === 'kg' || item.unit === 'litre'
                              ? 0.5
                              : 1;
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
                                <div className="flex items-center justify-between gap-2.5">
                                  <div className="min-w-0 flex-1">
                                    <p className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA] truncate">
                                      {item.name}
                                      {item.brand ? ` · ${item.brand}` : ''}
                                    </p>
                                    <p
                                      className={`text-xs mt-0.5 tabular-nums truncate ${
                                        needsDetails
                                          ? 'text-[#C24A0E] dark:text-[#FFB48C] font-semibold'
                                          : 'text-[#5B6472] dark:text-[#9CA7B5]'
                                      }`}
                                    >
                                      {needsDetails
                                        ? `Needs Details: missing ${missing.join(' & ')}`
                                        : `${item.quantity} ${item.unit}${item.estimatedTotal > 0 ? ` · est. ${formatINR(item.estimatedTotal)}` : ''}${lists.length > 1 && selectedListId === 'all' ? ` · ${listMap.get(item.listId)?.name || 'List'}` : ''}`}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {!needsDetails && (
                                      <div className="hidden sm:inline-flex items-center rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] overflow-hidden mr-1">
                                        <button
                                          type="button"
                                          aria-label={`Decrease ${item.name}`}
                                          onClick={() => {
                                            const next = Number(Math.max(step, item.quantity - step).toFixed(2));
                                            if (next !== item.quantity) {
                                              void onUpdateItemDetails(item.id, { quantity: next });
                                            }
                                          }}
                                          className="min-h-[34px] min-w-[30px] flex items-center justify-center text-[#5B6472] hover:text-[#111827] dark:hover:text-white cursor-pointer"
                                        >
                                          <Minus className="w-3.5 h-3.5" />
                                        </button>
                                        <span className="px-1.5 text-xs font-bold tabular-nums min-w-[26px] text-center">
                                          {item.quantity}
                                        </span>
                                        <button
                                          type="button"
                                          aria-label={`Increase ${item.name}`}
                                          onClick={() => {
                                            const next = Number((item.quantity + step).toFixed(2));
                                            void onUpdateItemDetails(item.id, { quantity: next });
                                          }}
                                          className="min-h-[34px] min-w-[30px] flex items-center justify-center text-[#5B6472] hover:text-[#111827] dark:hover:text-white cursor-pointer"
                                        >
                                          <Plus className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    )}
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
                    </section>
                  ))}
                </div>
              )}

              {/* Sticky Direct Continue Bar — never leaves users stuck after adding/scanning/voice */}
              {tripItems.length > 0 && (
                <div className="sticky bottom-20 lg:bottom-4 z-20 super-card rounded-2xl p-3 shadow-lg border border-[#0A5C48]/20 dark:border-[#5FD1B6]/25 flex items-center justify-between gap-3">
                  <div className="min-w-0 pl-1">
                    <p className="text-xs font-extrabold text-[#111827] dark:text-[#F3F6FA] tabular-nums truncate">
                      {tripItems.length} item{tripItems.length === 1 ? '' : 's'} ready
                    </p>
                    <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] truncate">
                      {listCheck.incompleteItems.length > 0
                        ? `${listCheck.incompleteItems.length} need qty/unit before comparing`
                        : 'Ready to compare AI, online & local rates'}
                    </p>
                  </div>
                  {listCheck.incompleteItems.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setPlanSubStep('review')}
                      className="min-h-[44px] px-4 rounded-xl bg-[#E05A16] hover:bg-[#C24A0E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      Fix {listCheck.incompleteItems.length}
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void navigateToStage(2)}
                      className="min-h-[44px] px-5 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      Compare Prices
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}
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
                  Next: Estimate Prices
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

          <EstimateComparisonHub
            items={tripItems}
            localQuotes={localQuotes}
            priceHistory={priceHistory}
            profile={profile}
            isOnline={isOnline}
            totalEstimated={totalEstimated}
            estimateCheckSummary={{
              pricedCount: estimateCheck.pricedCount,
              unpricedCount: estimateCheck.unpricedCount,
              excludedCount: estimateCheck.excludedCount,
            }}
            onUpdateItemEstimate={async (itemId, patch) => {
              await onUpdateItemEstimate(itemId, patch);
              pulseSaved();
            }}
            onUpdateItemDetails={async (itemId, patch) => {
              await onUpdateItemDetails(itemId, patch);
              pulseSaved();
            }}
            onAddLocalQuote={onAddLocalQuote}
            onDeleteLocalQuote={onDeleteLocalQuote}
            onSaveLocation={onSaveLocation}
            onApplyHistoryPrices={handleApplyHistoryPrices}
            onShare={() => {
              setShareSheetMode('estimate');
              setShareSheetOpen(true);
            }}
            onNotify={onNotify}
          />

          {estimateNotice && (
            <p className="text-xs text-[#0A5C48] dark:text-[#5FD1B6] bg-[#0A5C48]/8 rounded-xl p-3">
              {estimateNotice}
            </p>
          )}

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
                Next: Start Shopping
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
              {onOpenProductLens && (
                <button
                  type="button"
                  onClick={onOpenProductLens}
                  className="min-h-[42px] px-3.5 rounded-xl bg-sky-500/25 hover:bg-sky-500/35 border border-sky-200/35 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  title="Scan product pack or MRP tag"
                >
                  <ScanSearch className="w-4 h-4" />
                  Lens
                </button>
              )}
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
                <div className="flex flex-wrap items-center gap-2">
                  <ReceiptText className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6]" />
                  <p className="text-xs font-extrabold text-[#111827] dark:text-[#F3F6FA]">
                    Scanned bills ({sessionBills.length})
                  </p>
                  {mismatchBills.length > 0 && (
                    <StatusBadge
                      tone="error"
                      label="Mismatch"
                      count={mismatchBills.length}
                    />
                  )}
                  {unlinkedInfo.unlinkedCount > 0 && (
                    <StatusBadge
                      tone="pending"
                      label="To check"
                      count={unlinkedInfo.unlinkedCount}
                      iconVariant="alert"
                    />
                  )}
                </div>

                {unlinkedInfo.unlinkedCount > 0 && (
                  <p className="text-[11px] font-medium text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/25 rounded-xl px-3 py-1.5">
                    {unlinkedInfo.unlinkedCount} item{unlinkedInfo.unlinkedCount === 1 ? '' : 's'} not linked yet — tap the check icon on a bill below.
                  </p>
                )}

                <div className="divide-y divide-[#111827]/6 dark:divide-white/8 rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] px-3">
                  {sessionBills.map((b) => {
                    const excluded = isBillExcluded(b);
                    const mathOk = validateSavedBillMath(b).status === 'passed';
                    const unlinkedLines = (b.lineItems || []).filter(
                      (li) => (li.name || '').trim() && !li.matchedItemId,
                    ).length;
                    const confirmingDelete = confirmDeleteBillId === b.id;
                    return (
                      <div key={b.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold truncate">{b.shopName || 'Store'}</span>
                            <span className={`font-extrabold tabular-nums ${excluded ? 'line-through opacity-60' : ''}`}>
                              {formatINR(b.totalAmount, true)}
                            </span>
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
                              <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 tabular-nums">
                                · {unlinkedLines} left
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Modern icon-only bill actions */}
                        <div className="flex items-center gap-1 shrink-0">
                          {confirmingDelete && onDeleteBill ? (
                            <>
                              <button
                                type="button"
                                title="Confirm delete"
                                aria-label={`Confirm delete ${b.shopName || 'bill'}`}
                                onClick={async () => {
                                  await onDeleteBill(b);
                                  setConfirmDeleteBillId(null);
                                }}
                                className="w-9 h-9 rounded-xl bg-[#E05A16] hover:bg-[#C24A0E] text-white flex items-center justify-center cursor-pointer transition-colors"
                              >
                                <Check className="w-4 h-4 stroke-[2.5]" />
                              </button>
                              <button
                                type="button"
                                title="Cancel delete"
                                aria-label="Cancel delete"
                                onClick={() => setConfirmDeleteBillId(null)}
                                className="w-9 h-9 rounded-xl bg-white dark:bg-[#192320] text-[#5B6472] dark:text-[#9CA7B5] flex items-center justify-center border border-[#111827]/10 dark:border-white/10 cursor-pointer"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </>
                          ) : (
                            <>
                              {onCrossCheckBill && !excluded && (b.lineItems || []).length > 0 && (
                                <button
                                  type="button"
                                  title="Check bill items"
                                  aria-label={`Check items for ${b.shopName || 'bill'}`}
                                  onClick={() => onCrossCheckBill(b)}
                                  className="w-9 h-9 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <ListChecks className="w-4 h-4" />
                                </button>
                              )}
                              {onInspectBill && (
                                <button
                                  type="button"
                                  title={!mathOk && !excluded ? 'Fix bill total' : 'Edit bill'}
                                  aria-label={!mathOk && !excluded ? `Fix ${b.shopName || 'bill'}` : `Edit ${b.shopName || 'bill'}`}
                                  onClick={() => onInspectBill(b)}
                                  className={`w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer transition-colors ${
                                    !mathOk && !excluded
                                      ? 'bg-red-600 hover:bg-red-700 text-white'
                                      : 'bg-white dark:bg-[#192320] text-[#111827] dark:text-[#F3F6FA] border border-[#111827]/10 dark:border-white/10 hover:bg-[#0A5C48]/10'
                                  }`}
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                              )}
                              {onDeleteBill && (
                                <button
                                  type="button"
                                  title="Delete bill"
                                  aria-label={`Delete ${b.shopName || 'bill'}`}
                                  onClick={() => setConfirmDeleteBillId(b.id)}
                                  className="w-9 h-9 rounded-xl bg-white dark:bg-[#192320] text-[#C24A0E] dark:text-[#FFB48C] border border-[#111827]/10 dark:border-white/10 hover:bg-[#E05A16]/12 flex items-center justify-center cursor-pointer transition-colors"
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
              </div>
            );
          })()}

          {showExtraItemForm && (
            <form onSubmit={handleAddExtraItem} className="super-card rounded-3xl p-4 space-y-2.5 sm-fade-up">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold">Add an extra item while shopping</p>
                <button
                  type="button"
                  onClick={() => setShowExtraItemForm(false)}
                  aria-label="Close extra item form"
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-[#5B6472] hover:bg-[#F4F6F9] dark:hover:bg-[#0D1218] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-12 gap-2">
                <input
                  type="text"
                  autoFocus
                  value={extraName}
                  onChange={(e) => setExtraName(e.target.value)}
                  placeholder="Item name * (e.g. r.oil)"
                  className="col-span-12 sm:col-span-5 min-h-[40px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm"
                />
                <ClearableNumberInput
                  value={Number(extraQty) || 0}
                  onValueChange={(next) => setExtraQty(next > 0 ? String(next) : '')}
                  placeholder="Qty *"
                  aria-label="Extra item quantity"
                  className="col-span-4 sm:col-span-2 min-h-[40px] px-2.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums"
                />
                <select
                  value={extraUnit}
                  onChange={(e) => setExtraUnit(e.target.value)}
                  className="col-span-4 sm:col-span-2 min-h-[40px] px-2 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs"
                >
                  {STANDARD_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
                <ClearableNumberInput
                  value={Number(extraAmount) || 0}
                  onValueChange={(next) => setExtraAmount(next > 0 ? String(next) : '')}
                  placeholder="₹ Paid *"
                  aria-label="Extra item amount paid"
                  className="col-span-4 sm:col-span-3 min-h-[40px] px-2.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums"
                />
              </div>
              <div className="flex flex-wrap gap-2 justify-between items-center">
                <input
                  type="text"
                  value={extraShop}
                  onChange={(e) => setExtraShop(e.target.value)}
                  placeholder="Shop name (optional)"
                  className="flex-1 min-w-[140px] min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs"
                />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowExtraItemForm(false)}
                    className="min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold text-[#5B6472] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-[38px] px-4 rounded-xl bg-[#0A5C48] text-white text-xs font-bold cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Aisle filter, instant search, and 1-tap / swipe-to-buy controls */}
          {(() => {
            const q = shopQuery.trim().toLowerCase();
            const pendingList = tripItems.filter((i) => i.status === 'pending');
            const boughtList = tripItems.filter((i) => isBoughtStatus(i.status));
            const pricedPending = pendingList.filter((i) => i.estimatedTotal > 0);
            const filteredShopItems = [...tripItems]
              .filter((item) => {
                if (shopFilter === 'pending' && item.status !== 'pending') return false;
                if (shopFilter === 'bought' && !isBoughtStatus(item.status)) return false;
                if (q) {
                  const hay = `${item.name} ${item.brand || ''} ${item.category || ''} ${item.substituteName || ''}`.toLowerCase();
                  if (!hay.includes(q)) return false;
                }
                return true;
              })
              .sort((a, b) => {
                // Keep newly added extra item at the top briefly so the user sees it immediately
                if (highlightedShopItemId) {
                  if (a.id === highlightedShopItemId) return -1;
                  if (b.id === highlightedShopItemId) return 1;
                }
                const aPend = a.status === 'pending' ? 0 : 1;
                const bPend = b.status === 'pending' ? 0 : 1;
                return aPend - bPend;
              });

            const quickToggleBuy = async (item: ShoppingItem) => {
              if (item.status === 'pending') {
                const nextQty = item.quantity > 0 ? item.quantity : 1;
                const nextTotal = item.estimatedTotal > 0 ? item.estimatedTotal : 0;
                const nextUnit =
                  item.estimatedUnitPrice > 0
                    ? item.estimatedUnitPrice
                    : nextQty > 0 && nextTotal > 0
                      ? Number((nextTotal / nextQty).toFixed(2))
                      : 0;
                await onUpdateItemPurchase(item.id, {
                  status: 'purchased',
                  actualQuantity: nextQty,
                  actualUnitPrice: nextUnit,
                  actualTotal: nextTotal,
                  shopName: item.shopName || defaultShop,
                  substituteName: '',
                  notes: item.notes,
                  sessionId: activeSession.id,
                });
                if (nextTotal <= 0) {
                  setExpandedShopItemId(item.id);
                } else if (expandedShopItemId === item.id) {
                  setExpandedShopItemId(null);
                }
                pulseSaved();
              } else {
                await onUpdateItemPurchase(item.id, {
                  status: 'pending',
                  actualQuantity: 0,
                  actualUnitPrice: 0,
                  actualTotal: 0,
                  shopName: '',
                  substituteName: '',
                  notes: item.notes,
                  sessionId: activeSession.id,
                });
                pulseSaved();
              }
            };

            const handleMarkAllPricedPending = async () => {
              if (pricedPending.length === 0 || markingAllPending) return;
              setMarkingAllPending(true);
              try {
                for (const item of pricedPending) {
                  const nextQty = item.quantity > 0 ? item.quantity : 1;
                  const nextTotal = item.estimatedTotal;
                  const nextUnit =
                    item.estimatedUnitPrice > 0
                      ? item.estimatedUnitPrice
                      : nextQty > 0
                        ? Number((nextTotal / nextQty).toFixed(2))
                        : 0;
                  await onUpdateItemPurchase(item.id, {
                    status: 'purchased',
                    actualQuantity: nextQty,
                    actualUnitPrice: nextUnit,
                    actualTotal: nextTotal,
                    shopName: item.shopName || defaultShop,
                    substituteName: '',
                    notes: item.notes,
                    sessionId: activeSession.id,
                  });
                }
                pulseSaved();
                onNotify?.(`Marked ${pricedPending.length} item${pricedPending.length === 1 ? '' : 's'} as purchased`);
              } finally {
                setMarkingAllPending(false);
              }
            };

            return (
              <div className="space-y-3">
                <div className="super-card rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {([
                      ['all', `All (${tripItems.length})`],
                      ['pending', `To buy (${pendingList.length})`],
                      ['bought', `Bought (${boughtList.length})`],
                    ] as const).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setShopFilter(id)}
                        className={`min-h-[36px] px-3 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                          shopFilter === id
                            ? 'bg-[#0A5C48] text-white'
                            : 'bg-[#F4F6F9] dark:bg-[#0D1218] text-[#5B6472] dark:text-[#9CA7B5] hover:text-[#111827] dark:hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 sm:w-48">
                      <Search className="w-3.5 h-3.5 text-[#5B6472] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={shopQuery}
                        onChange={(e) => setShopQuery(e.target.value)}
                        placeholder="Find item in aisle…"
                        aria-label="Filter items in shop checklist"
                        className="w-full min-h-[36px] pl-8 pr-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#0A5C48]/30"
                      />
                    </div>
                    {pricedPending.length > 1 && (
                      <button
                        type="button"
                        onClick={() => void handleMarkAllPricedPending()}
                        disabled={markingAllPending}
                        className="min-h-[36px] px-3 rounded-xl bg-[#0A5C48]/10 hover:bg-[#0A5C48]/16 text-[#0A5C48] dark:bg-[#5FD1B6]/15 dark:text-[#5FD1B6] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {markingAllPending ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        Mark remaining ({pricedPending.length})
                      </button>
                    )}
                  </div>
                </div>

                {pendingList.length > 0 && (
                  <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] px-1">
                    Tip: Tap the circle or swipe right on an item to mark it bought instantly at its estimated price.
                  </p>
                )}

                {/* Checklist rows */}
                <div className="super-card rounded-3xl divide-y divide-[#111827]/6 dark:divide-white/8 overflow-hidden">
                  {filteredShopItems.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#5B6472] dark:text-[#9CA7B5]">
                      No items match this filter.
                    </div>
                  ) : (
                    filteredShopItems.map((item) => {
                      const pCheck = validateItemPurchase(item, matchedBillIds);
                      const bought = isBoughtStatus(item.status);
                      const expanded = expandedShopItemId === item.id || (!pCheck.valid && item.status !== 'pending');
                      const bestDeal = priceInsights.bestByItemKey.get(makeItemKey(item.name));
                      const isSwiping = swipeState?.id === item.id && swipeState.dx > 0;
                      const swipeOffset = isSwiping ? Math.min(84, swipeState.dx) : 0;

                      return (
                        <div
                          key={item.id}
                          className="relative overflow-hidden"
                          onTouchStart={(e) => {
                            if (e.touches.length !== 1) return;
                            setSwipeState({
                              id: item.id,
                              startX: e.touches[0].clientX,
                              startY: e.touches[0].clientY,
                              dx: 0,
                              locked: false,
                            });
                          }}
                          onTouchMove={(e) => {
                            if (!swipeState || swipeState.id !== item.id || e.touches.length !== 1) return;
                            const rawDx = e.touches[0].clientX - swipeState.startX;
                            const rawDy = e.touches[0].clientY - swipeState.startY;
                            if (!swipeState.locked && Math.abs(rawDy) > Math.abs(rawDx) && Math.abs(rawDy) > 10) {
                              setSwipeState(null);
                              return;
                            }
                            if (rawDx > 10 && Math.abs(rawDx) > Math.abs(rawDy)) {
                              setSwipeState((prev) =>
                                prev && prev.id === item.id ? { ...prev, dx: rawDx, locked: true } : prev,
                              );
                            }
                          }}
                          onTouchEnd={() => {
                            if (!swipeState || swipeState.id !== item.id) return;
                            const finalDx = swipeState.dx;
                            setSwipeState(null);
                            if (finalDx >= 64 && item.status === 'pending') {
                              void quickToggleBuy(item);
                            }
                          }}
                        >
                          {isSwiping && (
                            <div
                              aria-hidden="true"
                              className="absolute inset-y-0 left-0 flex items-center pl-4 bg-[#0A5C48] text-white text-xs font-bold"
                              style={{ width: `${Math.max(swipeOffset + 24, 72)}px` }}
                            >
                              <Check className="w-4 h-4 mr-1" />
                              Bought
                            </div>
                          )}

                          <div
                            className={`relative p-4 space-y-3 transition-all ${
                              isSwiping ? 'duration-0' : 'duration-300'
                            } ${
                              highlightedShopItemId === item.id
                                ? 'bg-emerald-50 dark:bg-emerald-950/45 ring-2 ring-inset ring-emerald-500/60'
                                : bought
                                ? 'bg-[#0A5C48]/[0.03] dark:bg-[#5FD1B6]/[0.03]'
                                : 'bg-white dark:bg-[#151C25]'
                            }`}
                            style={swipeOffset > 0 ? { transform: `translateX(${swipeOffset}px)` } : undefined}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-start gap-3 min-w-0">
                                <button
                                  type="button"
                                  onClick={() => void quickToggleBuy(item)}
                                  aria-label={bought ? `Mark ${item.name} pending` : `Mark ${item.name} bought`}
                                  className={`mt-0.5 w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                    bought
                                      ? 'bg-[#0A5C48] text-white shadow-sm'
                                      : 'border-2 border-[#0A5C48]/35 text-transparent hover:border-[#0A5C48] hover:bg-[#0A5C48]/8'
                                  }`}
                                >
                                  <Check className="w-4 h-4" />
                                </button>
                                <div className="min-w-0">
                                  <p className={`text-sm font-bold ${bought ? 'line-through decoration-[#0A5C48]/50 text-[#5B6472] dark:text-[#9CA7B5]' : ''}`}>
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
                                    {item.notes?.toLowerCase().includes('added while shopping') && (
                                      <span className="text-[10px] font-bold text-sky-700 dark:text-sky-300">
                                        · Extra
                                      </span>
                                    )}
                                    {item.status === 'pending' && bestDeal && (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 text-[11px] font-semibold tabular-nums">
                                        Best: {formatINR(bestDeal.pricePerBaseUnit)}/{bestDeal.baseUnit} @ {bestDeal.shopName}
                                      </span>
                                    )}
                                  </div>
                                  {!pCheck.valid && item.status !== 'pending' && pCheck.reason && (
                                    <p className="text-xs font-semibold text-amber-900 dark:text-amber-200 mt-1">
                                      {pCheck.reason}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <p className="text-sm font-extrabold tabular-nums">
                                  {bought ? formatINR(item.actualTotal) : '—'}
                                </p>
                                <button
                                  type="button"
                                  onClick={() => setExpandedShopItemId(expandedShopItemId === item.id ? null : item.id)}
                                  title={expanded ? 'Hide actual purchased details' : 'Actual Purchased'}
                                  aria-label={expanded ? `Hide actual purchased details for ${item.name}` : `Actual Purchased for ${item.name}`}
                                  aria-expanded={expanded}
                                  className={`w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer transition-colors ${
                                    expanded
                                      ? 'bg-indigo-600 text-white shadow-xs'
                                      : 'bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-700/40'
                                  }`}
                                >
                                  {expanded ? <ChevronUp className="w-4 h-4" /> : <ShoppingBag className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>

                            {/* Quick status buttons */}
                            <div className="flex flex-wrap gap-1.5 pl-11">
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
                                    if (needsPrice && (opt.id !== 'purchased' || nextTotal <= 0)) {
                                      setExpandedShopItemId(item.id);
                                    }
                                    pulseSaved();
                                  }}
                                  className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold cursor-pointer ${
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
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })()}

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
              Next: Review &amp; Finish
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ==================== STAGE 4: SUMMARY HERO + COLLAPSIBLE REVIEW ==================== */}
      {stage === 4 && (
        <div className="max-w-3xl mx-auto space-y-3.5">
          {/* Gradient Summary Hero Card */}
          {(() => {
            const hasLocal = localBasketSummary.pricedCount > 0;
            const estDiff = totalEstimated - finalTotalToUse;
            const estPct = totalEstimated > 0 ? Math.round((Math.abs(estDiff) / totalEstimated) * 100) : 0;
            const boughtPct = tripItems.length > 0 ? Math.min(100, Math.round((shopCheck.purchasedCount / tripItems.length) * 100)) : 0;

            return (
              <section className="rounded-3xl bg-gradient-to-br from-[#0A5C48] via-teal-800 to-indigo-900 text-white p-5 shadow-lg space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-white/75">
                      Final Review · {formatDateShort(activeSession.tripDate)}
                    </p>
                    <h2 className="text-xl font-extrabold leading-tight truncate mt-0.5">
                      {activeSession.title}
                    </h2>
                  </div>
                  <span
                    className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-extrabold tabular-nums ${
                      estDiff >= 0 ? 'bg-emerald-400/20 text-emerald-100' : 'bg-amber-400/25 text-amber-100'
                    }`}
                  >
                    {estDiff === 0
                      ? 'On budget'
                      : `${estDiff > 0 ? 'Saved' : 'Over'} ${formatINR(Math.abs(estDiff))}${estPct > 0 ? ` (${estPct}%)` : ''}`}
                  </span>
                </div>

                {/* Compact KPI Trio */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-2xl bg-white/10 px-3 py-2.5">
                    <p className="text-[10px] font-semibold text-white/70">Actual Spend</p>
                    <p className="text-base sm:text-lg font-extrabold tabular-nums mt-0.5 truncate">
                      {formatINR(finalTotalToUse)}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/10 px-3 py-2.5">
                    <p className="text-[10px] font-semibold text-white/70">Estimate</p>
                    <p className="text-base sm:text-lg font-extrabold tabular-nums mt-0.5 truncate">
                      {formatINR(totalEstimated)}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/10 px-3 py-2.5">
                    <p className="text-[10px] font-semibold text-white/70">
                      {hasLocal ? 'Local Rate' : 'Bills'}
                    </p>
                    <p className="text-base sm:text-lg font-extrabold tabular-nums mt-0.5 truncate">
                      {hasLocal ? formatINR(localBasketSummary.total) : `${sessionBills.length}`}
                    </p>
                  </div>
                </div>

                {/* Bought progress bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-white/85 tabular-nums">
                    <span>{shopCheck.purchasedCount} of {tripItems.length} items bought</span>
                    <span>{sessionBills.length} bill{sessionBills.length === 1 ? '' : 's'} attached</span>
                  </div>
                  <div className="h-2 rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-300 to-sky-300 transition-transform duration-300 origin-left"
                      style={{ transform: `scaleX(${Math.max(0.02, boughtPct / 100)})` }}
                    />
                  </div>
                </div>
              </section>
            );
          })()}

          {/* Collapsible Scanned Bills Card */}
          <section id="stage-4-bills" className="super-card rounded-3xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowFinishBills((v) => !v)}
              aria-expanded={showFinishBills}
              className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-sky-50/40 dark:hover:bg-sky-950/20 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
                  <ReceiptText className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[#111827] dark:text-[#F3F6FA]">
                    Scanned Bills ({sessionBills.length})
                  </p>
                  <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] tabular-nums truncate">
                    {sessionBills.length > 0
                      ? `${billsCheck.verifiedBills.length} verified · Total ${formatINR(verifiedBillsTotal)}`
                      : 'No receipts attached yet'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="w-8 h-8 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] flex items-center justify-center text-[#5B6472]">
                  {showFinishBills ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </span>
              </div>
            </button>

            {(showFinishBills || sessionBills.some((b) => !isBillExcluded(b) && (b.status === 'needs_correction' || validateSavedBillMath(b).status === 'mismatch'))) && (
              <div className="px-5 pb-5 pt-1 border-t border-[#111827]/6 dark:border-white/8 space-y-3.5">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onOpenScanner}
                    className="min-h-[38px] px-3.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
                  >
                    <ScanLine className="w-4 h-4" />
                    Add / Scan bills
                  </button>
                </div>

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
                        <p className="font-extrabold tabular-nums text-sky-700 dark:text-sky-300 shrink-0">
                          {formatINR(fromPaise(shop.verifiedTotalPaise))}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {sessionBills.length === 0 ? (
                  <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] bg-[#F4F6F9] dark:bg-[#0D1218] rounded-2xl p-4">
                    No receipts attached yet. Tap <strong>Add / Scan bills</strong> to upload receipts, or confirm manual spending below.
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

                      {/* Modern icon-only bill actions in Stage 4 */}
                      <div className="flex items-center justify-end gap-1.5">
                        {confirmDeleteBillId === b.id && onDeleteBill ? (
                          <>
                            <button
                              type="button"
                              title="Confirm delete"
                              aria-label={`Confirm delete ${b.shopName || 'bill'}`}
                              onClick={async () => {
                                await onDeleteBill(b);
                                setConfirmDeleteBillId(null);
                              }}
                              className="w-9 h-9 rounded-xl bg-[#E05A16] hover:bg-[#C24A0E] text-white flex items-center justify-center cursor-pointer"
                            >
                              <Check className="w-4 h-4 stroke-[2.5]" />
                            </button>
                            <button
                              type="button"
                              title="Cancel delete"
                              aria-label="Cancel delete"
                              onClick={() => setConfirmDeleteBillId(null)}
                              className="w-9 h-9 rounded-xl bg-white dark:bg-[#151C25] text-[#5B6472] border border-[#111827]/10 dark:border-white/10 flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </>
                        ) : (
                          <>
                            {onCrossCheckBill && !excluded && (b.lineItems || []).length > 0 && (
                              <button
                                type="button"
                                title="Check bill items"
                                aria-label={`Check items for ${b.shopName || 'bill'}`}
                                onClick={() => onCrossCheckBill(b)}
                                className="w-9 h-9 rounded-xl bg-[#0A5C48]/12 hover:bg-[#0A5C48]/22 text-[#0A5C48] dark:text-[#5FD1B6] flex items-center justify-center cursor-pointer"
                              >
                                <ListChecks className="w-4 h-4" />
                              </button>
                            )}
                            {onInspectBill && (
                              <button
                                type="button"
                                title={!mathOk && !excluded ? 'Correct & verify bill' : 'Edit bill'}
                                aria-label={!mathOk && !excluded ? `Correct ${b.shopName || 'bill'}` : `Edit ${b.shopName || 'bill'}`}
                                onClick={() => onInspectBill(b)}
                                className={`w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer ${
                                  !mathOk && !excluded
                                    ? 'bg-red-600 hover:bg-red-700 text-white'
                                    : 'bg-white dark:bg-[#151C25] text-[#111827] dark:text-[#F3F6FA] border border-[#111827]/10 dark:border-white/10'
                                }`}
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                            )}
                            {onUpdateBill && b.status !== 'verified' && !excluded && mathOk && (
                              <button
                                type="button"
                                title="Verify bill"
                                aria-label={`Verify ${b.shopName || 'bill'}`}
                                onClick={() =>
                                  void onUpdateBill(b, { status: 'verified', includedInActual: true })
                                }
                                className="w-9 h-9 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white flex items-center justify-center cursor-pointer"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                              </button>
                            )}
                            {onUpdateBill && !excluded && (
                              <button
                                type="button"
                                title="Exclude bill from total"
                                aria-label={`Exclude ${b.shopName || 'bill'}`}
                                onClick={() =>
                                  void onUpdateBill(b, { status: 'excluded' as BillStatus, includedInActual: false })
                                }
                                className="w-9 h-9 rounded-xl bg-white dark:bg-[#151C25] text-[#5B6472] border border-[#111827]/10 dark:border-white/10 flex items-center justify-center cursor-pointer"
                              >
                                <Ban className="w-4 h-4" />
                              </button>
                            )}
                            {onUpdateBill && excluded && (
                              <button
                                type="button"
                                title="Restore bill"
                                aria-label={`Restore ${b.shopName || 'bill'}`}
                                onClick={() =>
                                  void onUpdateBill(b, {
                                    status: mathOk ? 'pending_review' : 'needs_correction',
                                    includedInActual: true,
                                  })
                                }
                                className="w-9 h-9 rounded-xl bg-white dark:bg-[#151C25] text-[#0A5C48] border border-[#111827]/10 dark:border-white/10 flex items-center justify-center cursor-pointer"
                              >
                                <RotateCcw className="w-4 h-4" />
                              </button>
                            )}
                            {onDeleteBill && (
                              <button
                                type="button"
                                title="Delete bill"
                                aria-label={`Delete ${b.shopName || 'bill'}`}
                                onClick={() => setConfirmDeleteBillId(b.id)}
                                className="w-9 h-9 rounded-xl bg-white dark:bg-[#151C25] text-[#C24A0E] dark:text-[#FFB48C] border border-[#111827]/10 dark:border-white/10 hover:bg-[#E05A16]/12 flex items-center justify-center cursor-pointer"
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
              </div>
            )}
          </section>

          {/* Collapsible Item-by-Item Comparison Card */}
          <section className="super-card rounded-3xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowFinishItems((v) => !v)}
              aria-expanded={showFinishItems}
              className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-indigo-50/40 dark:hover:bg-indigo-950/20 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
                  <Scale className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[#111827] dark:text-[#F3F6FA]">
                    Item-by-Item Check ({itemComparison.rows.length})
                  </p>
                  <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] tabular-nums truncate">
                    Bought {shopCheck.purchasedCount} · Missed {Math.max(0, tripItems.length - shopCheck.purchasedCount)}
                  </p>
                </div>
              </div>
              <span className="w-8 h-8 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] flex items-center justify-center text-[#5B6472] shrink-0">
                {showFinishItems ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            </button>
            {showFinishItems && (
              <div className="border-t border-[#111827]/6 dark:border-white/8">
                <ItemComparisonPanel
                  summary={itemComparison}
                  title="Estimated vs actual per item"
                />
              </div>
            )}
          </section>

          {/* Collapsible Price Breakdown & Final Completion Card */}
          <section className="super-card rounded-3xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowFinishAccounting((v) => !v)}
              aria-expanded={showFinishAccounting}
              className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <Wallet className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[#111827] dark:text-[#F3F6FA]">
                    Price Breakdown &amp; Adjustments
                  </p>
                  <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] tabular-nums truncate">
                    Final total: {formatINR(finalTotalToUse, true)}
                    {hasManualAdjustment ? ' · Manual override' : ''}
                  </p>
                </div>
              </div>
              <span className="w-8 h-8 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] flex items-center justify-center text-[#5B6472] shrink-0">
                {showFinishAccounting ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            </button>

            <div className="px-5 pb-5 pt-2 border-t border-[#111827]/6 dark:border-white/8 space-y-4">
              {showFinishAccounting && (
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
                        <span className="font-bold text-emerald-700 dark:text-emerald-300">{formatINR(verifiedBillsTotal, true)}</span>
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
                    <div className="flex justify-between text-amber-700 dark:text-amber-300">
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
              )}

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
            <div id="stage-4-confirmations" className="space-y-2.5">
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
                      Tap a shortcut below to resolve and enable Finish Trip:
                    </p>
                    <ul className="space-y-1.5">
                      {finishBlockers.map((b, i) => (
                        <li key={i} className="flex flex-wrap items-center justify-between gap-2">
                          <span className={blockerTone.text}>• {b.message}</span>
                          {b.actionLabel && b.onAction && (
                            <button
                              type="button"
                              onClick={b.onAction}
                              className="min-h-[30px] px-2.5 rounded-lg bg-white/80 dark:bg-black/25 text-[11px] font-bold underline cursor-pointer shrink-0"
                            >
                              {b.actionLabel}
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })()}
            </div>
            </div>
          </section>
        </div>
      )}

      <ShareListSheet
        open={shareSheetOpen}
        onClose={() => setShareSheetOpen(false)}
        title={
          shareSheetMode === 'estimate'
            ? `${activeSession?.title || 'Trip'} Estimate Report`
            : activeSession?.title || 'ShopMint Grocery List'
        }
        mode={shareSheetMode}
        items={fromShoppingItems(tripItems, lists)}
        estimateReport={
          shareSheetMode === 'estimate' && activeSession
            ? (() => {
                const shareable = fromShoppingItems(tripItems, lists);
                const priced = shareable.filter((i) => (i.estimatedTotal || 0) > 0);
                const total = shareable.reduce((s, i) => s + (i.estimatedTotal || 0), 0);
                return {
                  title: activeSession.title || 'Trip Estimate',
                  tripDate: activeSession.tripDate || todayISO(),
                  totalEstimated: total,
                  pricedCount: priced.length,
                  unpricedCount: shareable.length - priced.length,
                  unavailableCount: 0,
                  excludedCount: 0,
                  items: shareable,
                };
              })()
            : undefined
        }
        contacts={whatsappContacts}
        onAddContact={onAddWhatsAppContact}
        onDeleteContact={onDeleteWhatsAppContact}
        onLoadPurchases={onLoadPurchases}
        onLogExport={onLogExport}
        showEstimateToggle={shareSheetMode === 'list'}
        showRemainingToggle={shareSheetMode === 'list'}
        onCopied={onNotify}
      />

      {/* Repeated Item Confirmation Modal (Combine vs Keep Separate — asks every time) */}
      {repeatPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="repeat-item-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#151C25] border border-[#111827]/10 dark:border-white/10 p-5 shadow-2xl space-y-4">
            <div className="space-y-1">
              <h3 id="repeat-item-title" className="text-base font-extrabold text-[#111827] dark:text-[#F3F6FA]">
                Item already in this trip
              </h3>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] leading-relaxed">
                <strong className="text-[#111827] dark:text-[#F3F6FA]">{repeatPrompt.existing.name}</strong>{' '}
                is already listed as{' '}
                <strong className="tabular-nums text-[#111827] dark:text-[#F3F6FA]">
                  {repeatPrompt.existing.quantity > 0
                    ? `${repeatPrompt.existing.quantity} ${repeatPrompt.existing.unit}`
                    : 'draft'}
                </strong>
                . You are adding{' '}
                <strong className="tabular-nums text-[#111827] dark:text-[#F3F6FA]">
                  {repeatPrompt.incoming.quantity > 0
                    ? `${repeatPrompt.incoming.quantity} ${repeatPrompt.incoming.unit}`
                    : '1 ' + repeatPrompt.incoming.unit}
                </strong>
                .
              </p>
            </div>

            <div className="flex flex-col gap-2">
              {repeatPrompt.combined && (
                <button
                  type="button"
                  onClick={async () => {
                    const p = repeatPrompt;
                    setRepeatPrompt(null);
                    setSaveState('saving');
                    await onUpdateItemDetails(p.existing.id, {
                      quantity: p.combined!.quantity,
                      unit: p.combined!.unit,
                    });
                    if (p.clearManualAfter) {
                      setItemName('');
                      setItemQty('');
                      setItemUnit('');
                      setItemBrand('');
                      setItemNotes('');
                      setPrefilledEstUnitPrice(null);
                      setItemNameTouched(false);
                    }
                    pulseSaved();
                    onNotify?.(
                      `Combined ${p.existing.name} to ${p.combined!.quantity} ${p.combined!.unit}`,
                    );
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-sm font-bold cursor-pointer tabular-nums"
                >
                  Combine → {repeatPrompt.combined.quantity} {repeatPrompt.combined.unit}
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  const p = repeatPrompt;
                  setRepeatPrompt(null);
                  setSaveState('saving');
                  await onAddItem(p.incoming);
                  if (p.clearManualAfter) {
                    setItemName('');
                    setItemQty('');
                    setItemUnit('');
                    setItemBrand('');
                    setItemNotes('');
                    setPrefilledEstUnitPrice(null);
                    setItemNameTouched(false);
                  }
                  pulseSaved();
                  onNotify?.(`Kept "${p.incoming.name}" as a separate item`);
                }}
                className="min-h-[44px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#1B2430] text-[#111827] dark:text-[#F3F6FA] text-sm font-bold cursor-pointer"
              >
                Keep separate
              </button>
              <button
                type="button"
                onClick={() => setRepeatPrompt(null)}
                className="min-h-[38px] text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
