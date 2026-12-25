import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Image,
  Loader2,
  MessageCircle,
  Plus,
  Printer,
  Receipt,
  Share2,
  Trash2,
  UserPlus,
  X,
  Sparkles,
} from 'lucide-react';
import type { ActualPurchase, Bill, ShoppingSession, WhatsAppContact } from '../types';
import {
  buildBillsCSVFile,
  buildBillsPDFFile,
  buildBillsXLSXFile,
  buildChecklistPDFFile,
  buildEstimateCSVFile,
  buildEstimatePDFFile,
  buildEstimateXLSXFile,
  buildTripsCSVFile,
  buildTripsPDFFile,
  buildTripsXLSXFile,
  downloadFile,
  generateChecklistCardPNG,
  generateReceiptCardPNG,
  sanitizeExportFilename,
  shareOrDownloadFile,
  supportsNativeFileShare,
  triggerPrintView,
} from '../lib/exports';
import {
  buildSessionReportInput,
  buildWhatsAppShareUrl,
  formatBillsReportText,
  formatCompletedTripReportText,
  formatEstimateReportText,
  formatMultiTripReportText,
  formatShareListText,
  formatWhatsAppPhoneDisplay,
  normalizeWhatsAppPhone,
  type CompletedTripReportInput,
  type EstimateReportInput,
  type ShareableItemInput,
} from '../lib/shareList';
import { formatDateShort, formatINR } from '../lib/units';
import { useBackButtonLayer } from '../lib/navigation';

export type ShareSourceMode =
  | 'list'
  | 'estimate'
  | 'completed_trip'
  | 'trips_report'
  | 'bills_report';

export interface ShareTripsReportInput {
  title: string;
  sessions: ShoppingSession[];
  purchasesBySession?: Record<string, ActualPurchase[]>;
  bills?: Bill[];
}

export interface ShareBillsReportInput {
  title: string;
  bills: Bill[];
}

export interface ShareSourceOption {
  id: string;
  label: string;
  mode?: ShareSourceMode;
  title: string;
  count?: number;
  items?: ShareableItemInput[];
  estimateReport?: Omit<EstimateReportInput, 'includeItems'>;
  completedReport?: Omit<CompletedTripReportInput, 'includeItems'>;
  tripsReport?: ShareTripsReportInput;
  billsReport?: ShareBillsReportInput;
  showEstimateToggle?: boolean;
  showRemainingToggle?: boolean;
}

interface ShareListSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  mode?: ShareSourceMode;
  items?: ShareableItemInput[];
  estimateReport?: Omit<EstimateReportInput, 'includeItems'>;
  completedReport?: Omit<CompletedTripReportInput, 'includeItems'>;
  completedSession?: ShoppingSession;
  tripsReport?: ShareTripsReportInput;
  billsReport?: ShareBillsReportInput;
  sourceOptions?: ShareSourceOption[];
  contacts?: WhatsAppContact[];
  onAddContact?: (input: { name: string; phone: string }) => void;
  onDeleteContact?: (id: string) => void;
  onLoadPurchases?: (sessionId: string) => Promise<ActualPurchase[]>;
  onLogExport?: (kind: 'export_csv' | 'export_pdf', summary: string) => Promise<void>;
  showEstimateToggle?: boolean;
  showRemainingToggle?: boolean;
  hideFileExports?: boolean;
  onCopied?: (msg: string) => void;
}

export const ShareListSheet: React.FC<ShareListSheetProps> = ({
  open,
  onClose,
  title,
  mode = 'list',
  items = [],
  estimateReport,
  completedReport,
  completedSession,
  tripsReport,
  billsReport,
  sourceOptions,
  contacts = [],
  onAddContact,
  onDeleteContact,
  onLoadPurchases,
  onLogExport,
  showEstimateToggle = false,
  showRemainingToggle = false,
  hideFileExports = false,
  onCopied,
}) => {
  // Preview mode: clean white receipt card vs WhatsApp text
  const [previewMode, setPreviewMode] = useState<'visual' | 'text'>('visual');
  const [showReceiptsView, setShowReceiptsView] = useState(false);

  // Multi-source switcher
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  // Section / Store Dispatch filter
  const [filterSection, setFilterSection] = useState<string>('all');

  // WhatsApp Contacts
  const [selectedContactId, setSelectedContactId] = useState<string>('');
  const [addingContact, setAddingContact] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactError, setContactError] = useState<string | null>(null);

  // List options
  const [groupBySection, setGroupBySection] = useState(true);
  const [includeEstimates, setIncludeEstimates] = useState(false);
  const [remainingOnly, setRemainingOnly] = useState(showRemainingToggle);

  // Report options
  const [includeReportItems, setIncludeReportItems] = useState(false);
  const [tripScope, setTripScope] = useState<'all' | 'single'>('all');
  const [selectedTripId, setSelectedTripId] = useState<string>('');
  const [localPurchases, setLocalPurchases] = useState<Record<string, ActualPurchase[]>>({});
  const [loadingSingleItems, setLoadingSingleItems] = useState(false);

  // Export action state
  const [exportingAction, setExportingAction] = useState<
    'share_png' | 'download_png' | 'download_pdf' | 'download_xlsx' | 'download_csv' | 'share_pdf' | 'share_csv' | null
  >(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [showContactsRow, setShowContactsRow] = useState(false);

  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useBackButtonLayer(open, () => onCloseRef.current(), 'share-studio');

  const getOptionCount = (opt: ShareSourceOption) => {
    if (typeof opt.count === 'number') return opt.count;
    if (opt.mode === 'estimate' && opt.estimateReport) return opt.estimateReport.items.length;
    if (opt.mode === 'completed_trip' && opt.completedReport) {
      return opt.completedReport.purchasedCount + opt.completedReport.missedCount;
    }
    if (opt.mode === 'trips_report' && opt.tripsReport) return opt.tripsReport.sessions.length;
    if (opt.mode === 'bills_report' && opt.billsReport) return opt.billsReport.bills.length;
    return opt.items?.length || 0;
  };

  const effectiveSource = useMemo(() => {
    if (sourceOptions && sourceOptions.length > 0) {
      return (
        sourceOptions.find((s) => s.id === selectedSourceId) ||
        sourceOptions.find((s) => getOptionCount(s) > 0) ||
        sourceOptions[0]
      );
    }
    return null;
  }, [sourceOptions, selectedSourceId]);

  const activeMode: ShareSourceMode = effectiveSource?.mode || mode;
  const activeTitle = effectiveSource ? effectiveSource.title : title;
  const rawItems = effectiveSource?.items || items;
  const activeEstimateReport = effectiveSource?.estimateReport || estimateReport;
  const activeCompletedReport = effectiveSource?.completedReport || completedReport;
  const activeTripsReport = effectiveSource?.tripsReport || tripsReport;
  const activeBillsReport = effectiveSource?.billsReport || billsReport;
  const activeShowEstimate = effectiveSource
    ? Boolean(effectiveSource.showEstimateToggle)
    : showEstimateToggle;
  const activeShowRemaining = effectiveSource
    ? Boolean(effectiveSource.showRemainingToggle)
    : showRemainingToggle;

  // Extract sections/stores for dispatch filter
  const availableSections = useMemo(() => {
    if (activeMode === 'list') {
      const set = new Set<string>();
      for (const i of rawItems) {
        if (i.section) set.add(i.section);
      }
      return Array.from(set).sort();
    }
    if (activeMode === 'estimate' && activeEstimateReport) {
      const set = new Set<string>();
      for (const i of activeEstimateReport.items) {
        if (i.section) set.add(i.section);
      }
      return Array.from(set).sort();
    }
    return [];
  }, [activeMode, rawItems, activeEstimateReport]);

  // Filtered items based on dispatch filter
  const activeItems = useMemo(() => {
    if (filterSection === 'all') return rawItems;
    return rawItems.filter((i) => i.section === filterSection);
  }, [rawItems, filterSection]);

  const filteredEstimateItems = useMemo(() => {
    if (!activeEstimateReport) return [];
    if (filterSection === 'all') return activeEstimateReport.items;
    return activeEstimateReport.items.filter((i) => i.section === filterSection);
  }, [activeEstimateReport, filterSection]);

  const mergedPurchases = useMemo(
    () => ({
      ...(activeTripsReport?.purchasesBySession || {}),
      ...localPurchases,
    }),
    [activeTripsReport?.purchasesBySession, localPurchases],
  );

  const reportSessions = activeTripsReport?.sessions || [];
  const selectedIndividualTrip = useMemo(() => {
    if (reportSessions.length === 0) return null;
    return reportSessions.find((s) => s.id === selectedTripId) || reportSessions[0];
  }, [reportSessions, selectedTripId]);

  // Attached bills list (if viewing completed trip or bills report)
  const attachedBills: Bill[] = useMemo(() => {
    if (activeMode === 'completed_trip') {
      return activeCompletedReport?.bills || [];
    }
    if (activeMode === 'bills_report') {
      return activeBillsReport?.bills || [];
    }
    if (activeMode === 'trips_report' && activeTripsReport?.bills) {
      return activeTripsReport.bills;
    }
    return [];
  }, [activeMode, activeCompletedReport, activeBillsReport, activeTripsReport]);

  useEffect(() => {
    if (!open) return;
    setCopied(false);
    setAddingContact(false);
    setContactError(null);
    setExportError(null);
    setExportingAction(null);
    setIncludeReportItems(false);
    setTripScope('all');
    setFilterSection('all');
    setShowReceiptsView(false);
    setExportMenuOpen(false);
    setShowContactsRow(false);
    if (reportSessions.length > 0) {
      setSelectedTripId((prev) =>
        reportSessions.some((s) => s.id === prev) ? prev : reportSessions[0].id,
      );
    }
    if (sourceOptions && sourceOptions.length > 0) {
      const firstNonEmpty = sourceOptions.find((s) => getOptionCount(s) > 0) || sourceOptions[0];
      setSelectedSourceId(firstNonEmpty.id);
    }
    setRemainingOnly(showRemainingToggle);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, showRemainingToggle]);

  useEffect(() => {
    if (hideFileExports && exportMenuOpen) {
      setExportMenuOpen(false);
    }
  }, [hideFileExports, exportMenuOpen]);

  // Lazily load purchases when viewing an individual trip with itemized view
  useEffect(() => {
    if (!open || activeMode !== 'trips_report' || tripScope !== 'single') return;
    if (!selectedIndividualTrip || !includeReportItems || !onLoadPurchases) return;
    if (mergedPurchases[selectedIndividualTrip.id]) return;

    let cancelled = false;
    setLoadingSingleItems(true);
    onLoadPurchases(selectedIndividualTrip.id)
      .then((rows) => {
        if (!cancelled) {
          setLocalPurchases((prev) => ({ ...prev, [selectedIndividualTrip.id]: rows }));
        }
      })
      .catch(() => {
        // Keep summary available even if line items fail
      })
      .finally(() => {
        if (!cancelled) setLoadingSingleItems(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, activeMode, tripScope, selectedIndividualTrip, includeReportItems, onLoadPurchases, mergedPurchases]);

  const selectedContact = useMemo(
    () => contacts.find((c) => c.id === selectedContactId) || null,
    [contacts, selectedContactId],
  );

  const hasEstimates = useMemo(
    () => activeItems.some((i) => (i.estimatedTotal || 0) > 0),
    [activeItems],
  );
  const hasPurchased = useMemo(
    () => activeItems.some((i) => i.purchased),
    [activeItems],
  );
  const hasReportItems = useMemo(() => {
    if (activeMode === 'estimate') return Boolean(filteredEstimateItems.length);
    if (activeMode === 'completed_trip') {
      return Boolean(
        activeCompletedReport?.purchases?.length || activeCompletedReport?.liveItems?.length,
      );
    }
    if (activeMode === 'trips_report') {
      return reportSessions.length > 0;
    }
    return false;
  }, [activeMode, filteredEstimateItems.length, activeCompletedReport, reportSessions.length]);

  const hasExportableContent = useMemo(() => {
    if (activeMode === 'list') return activeItems.length > 0;
    if (activeMode === 'estimate') return filteredEstimateItems.length > 0;
    if (activeMode === 'completed_trip') return Boolean(activeCompletedReport);
    if (activeMode === 'trips_report') return reportSessions.length > 0;
    if (activeMode === 'bills_report') return Boolean(activeBillsReport?.bills.length);
    return false;
  }, [activeMode, activeItems.length, filteredEstimateItems.length, activeCompletedReport, reportSessions.length, activeBillsReport]);

  const canNativeShareFiles = useMemo(() => supportsNativeFileShare(), []);

  // WhatsApp formatted text
  const formattedText = useMemo(() => {
    if (activeMode === 'estimate' && activeEstimateReport) {
      return formatEstimateReportText({
        ...activeEstimateReport,
        items: filteredEstimateItems,
        totalEstimated: filteredEstimateItems.reduce((s, i) => s + (i.estimatedTotal || 0), 0),
        includeItems: includeReportItems,
      });
    }
    if (activeMode === 'completed_trip' && activeCompletedReport) {
      return formatCompletedTripReportText({
        ...activeCompletedReport,
        includeItems: includeReportItems,
      });
    }
    if (activeMode === 'trips_report' && activeTripsReport) {
      if (tripScope === 'single' && selectedIndividualTrip) {
        return formatCompletedTripReportText(
          buildSessionReportInput(
            selectedIndividualTrip,
            mergedPurchases[selectedIndividualTrip.id],
            [],
            includeReportItems,
          ),
        );
      }
      return formatMultiTripReportText({
        title: activeTripsReport.title,
        sessions: reportSessions,
        purchasesBySession: mergedPurchases,
        includeItems: includeReportItems,
      });
    }
    if (activeMode === 'bills_report' && activeBillsReport) {
      return formatBillsReportText({
        title: activeBillsReport.title,
        bills: activeBillsReport.bills,
      });
    }
    return formatShareListText(activeItems, {
      title: filterSection === 'all' ? activeTitle : `${activeTitle} (${filterSection})`,
      groupBySection,
      includeEstimates: activeShowEstimate && hasEstimates && includeEstimates,
      remainingOnly: activeShowRemaining && hasPurchased && remainingOnly,
    });
  }, [
    activeMode,
    activeEstimateReport,
    filteredEstimateItems,
    activeCompletedReport,
    activeTripsReport,
    activeBillsReport,
    tripScope,
    selectedIndividualTrip,
    reportSessions,
    mergedPurchases,
    activeItems,
    filterSection,
    activeTitle,
    includeReportItems,
    groupBySection,
    activeShowEstimate,
    hasEstimates,
    includeEstimates,
    activeShowRemaining,
    hasPurchased,
    remainingOnly,
  ]);

  if (!open) return null;

  const heading =
    activeMode === 'estimate'
      ? 'Share & Download Estimate'
      : activeMode === 'completed_trip'
      ? 'Share & Download Trip'
      : activeMode === 'trips_report'
      ? tripScope === 'single'
        ? 'Share & Download Trip'
        : 'Share & Download Report'
      : activeMode === 'bills_report'
      ? 'Share & Download Bills'
      : 'Share & Download List';

  const subtitle =
    activeMode === 'estimate'
      ? 'High-res visual card, WhatsApp text, executive PDF, and Excel workbook'
      : activeMode === 'completed_trip'
      ? 'Receipt card, verified ledger, PDF report, and Excel workbook'
      : activeMode === 'trips_report'
      ? 'Multi-trip KPI breakdown, PNG card, multi-sheet Excel, and print view'
      : activeMode === 'bills_report'
      ? 'Verified receipt ledger, PDF statement, and CSV export'
      : 'Clean shopping checklist, WhatsApp card, PDF, and store dispatch';

  const whatsappUrl = buildWhatsAppShareUrl(formattedText, selectedContact?.phone);
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const ensurePurchasesFor = async (sessions: ShoppingSession[]) => {
    const map: Record<string, ActualPurchase[]> = { ...mergedPurchases };
    if (!onLoadPurchases) return map;
    for (const s of sessions) {
      if (!map[s.id]) {
        try {
          map[s.id] = await onLoadPurchases(s.id);
        } catch {
          map[s.id] = [];
        }
      }
    }
    setLocalPurchases((prev) => ({ ...prev, ...map }));
    return map;
  };

  // Helper to build the PNG image card File
  const buildImageCardFile = async (): Promise<File> => {
    if (activeMode === 'list') {
      return generateChecklistCardPNG({
        title: filterSection === 'all' ? activeTitle : `${activeTitle} (${filterSection})`,
        subtitle: `${activeItems.length} items planned`,
        items: activeItems.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          unit: i.unit,
          section: i.section,
          price: i.estimatedTotal,
        })),
        filename: sanitizeExportFilename(`${activeTitle}-checklist`, 'png'),
      });
    }

    if (activeMode === 'estimate' && activeEstimateReport) {
      const itemsToUse = filteredEstimateItems;
      const total = itemsToUse.reduce((s, i) => s + (i.estimatedTotal || 0), 0);
      return generateReceiptCardPNG({
        title: activeEstimateReport.title,
        subtitle: `Planned Budget Estimate · ${formatDateShort(activeEstimateReport.tripDate)}`,
        estimatedTotal: total,
        items: itemsToUse.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          unit: i.unit,
          price: i.estimatedTotal,
        })),
        filename: sanitizeExportFilename(`${activeEstimateReport.title}-estimate`, 'png'),
      });
    }

    if (activeMode === 'completed_trip' && activeCompletedReport) {
      const purchasesList =
        activeCompletedReport.purchases && activeCompletedReport.purchases.length > 0
          ? activeCompletedReport.purchases
          : (activeCompletedReport.liveItems || []).map((li) => ({
              itemName: li.substituteName || li.name,
              quantityPurchased: li.actualQuantity > 0 ? li.actualQuantity : li.quantity,
              unit: li.unit,
              totalPrice: li.actualTotal || li.estimatedTotal || 0,
              category: li.category,
            }));

      // Compute category breakdown
      const catMap = new Map<string, number>();
      for (const p of purchasesList) {
        const cat = (p as { category?: string }).category || 'Groceries';
        catMap.set(cat, (catMap.get(cat) || 0) + ((p as { totalPrice?: number }).totalPrice || 0));
      }
      const categoryBreakdown = Array.from(catMap.entries()).map(([name, total]) => ({
        name,
        total,
      }));

      return generateReceiptCardPNG({
        title: activeCompletedReport.title,
        subtitle: `Completed Shopping Trip · ${formatDateShort(activeCompletedReport.tripDate)}`,
        estimatedTotal: activeCompletedReport.estimatedTotal,
        actualTotal: activeCompletedReport.finalActualTotal,
        savings: activeCompletedReport.savingsOrOverspend,
        items: purchasesList.map((p) => ({
          name: (p as { itemName?: string }).itemName || 'Item',
          quantity: (p as { quantityPurchased?: number }).quantityPurchased || 1,
          unit: (p as { unit?: string }).unit || 'unit',
          price: (p as { totalPrice?: number }).totalPrice,
        })),
        categoryBreakdown,
        filename: sanitizeExportFilename(`${activeCompletedReport.title}-receipt`, 'png'),
      });
    }

    if (activeMode === 'bills_report' && activeBillsReport) {
      const totalAmount = activeBillsReport.bills.reduce((s, b) => s + (b.totalAmount || 0), 0);
      const verifiedCount = activeBillsReport.bills.filter((b) => b.status === 'verified').length;
      return generateReceiptCardPNG({
        title: activeBillsReport.title,
        subtitle: `${activeBillsReport.bills.length} Bills · ${verifiedCount} Verified`,
        actualTotal: totalAmount,
        items: activeBillsReport.bills.slice(0, 14).map((b) => ({
          name: b.shopName || 'Store Bill',
          quantity: 1,
          unit: b.purchaseDate || 'bill',
          price: b.totalAmount || 0,
        })),
        filename: sanitizeExportFilename(activeBillsReport.title, 'png'),
      });
    }

    if (activeMode === 'trips_report' && tripScope === 'single' && selectedIndividualTrip) {
      const purchasesMap = includeReportItems
        ? await ensurePurchasesFor([selectedIndividualTrip])
        : mergedPurchases;
      const tripPurchases = purchasesMap[selectedIndividualTrip.id] || [];
      const catMap = new Map<string, number>();
      for (const p of tripPurchases) {
        const cat = p.category || 'Groceries';
        catMap.set(cat, (catMap.get(cat) || 0) + (p.totalPrice || 0));
      }
      const categoryBreakdown = Array.from(catMap.entries()).map(([name, total]) => ({
        name,
        total,
      }));
      return generateReceiptCardPNG({
        title: selectedIndividualTrip.title,
        subtitle: `Completed Trip · ${formatDateShort(selectedIndividualTrip.tripDate)}`,
        estimatedTotal: selectedIndividualTrip.estimatedTotal,
        actualTotal: selectedIndividualTrip.finalActualTotal,
        savings: selectedIndividualTrip.savingsOrOverspend,
        items:
          includeReportItems && tripPurchases.length > 0
            ? tripPurchases.map((p) => ({
                name: p.substituteName || p.itemName,
                quantity: p.quantityPurchased || p.plannedQuantity || 1,
                unit: p.unit || 'unit',
                price: p.totalPrice || 0,
              }))
            : [
                {
                  name: selectedIndividualTrip.shopNames.join(', ') || 'Trip Total',
                  quantity: selectedIndividualTrip.purchasedCount || 1,
                  unit: 'items',
                  price: selectedIndividualTrip.finalActualTotal,
                },
              ],
        categoryBreakdown,
        filename: sanitizeExportFilename(
          `${selectedIndividualTrip.title}-${selectedIndividualTrip.tripDate}`,
          'png',
        ),
      });
    }

    // Multi-trip PNG summary
    return generateReceiptCardPNG({
      title: activeTitle,
      subtitle: `${reportSessions.length} Completed Trips Summary`,
      actualTotal: reportSessions.reduce((s, t) => s + t.finalActualTotal, 0),
      items: reportSessions.slice(0, 12).map((t) => ({
        name: t.title,
        quantity: 1,
        unit: formatDateShort(t.tripDate),
        price: t.finalActualTotal,
      })),
      filename: sanitizeExportFilename(activeTitle, 'png'),
    });
  };

  // Handler: Share PNG Image Card
  const handleSharePNG = async () => {
    if (exportingAction) return;
    setExportError(null);
    setExportingAction('share_png');
    try {
      const pngFile = await buildImageCardFile();
      const outcome = await shareOrDownloadFile(pngFile, {
        title: activeTitle,
        text: `${activeTitle} — ShopMint Visual Summary`,
      });
      if (outcome !== 'cancelled') {
        onCopied?.(outcome === 'shared' ? 'Shared visual PNG card!' : 'Downloaded visual PNG card!');
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Could not generate PNG card.');
    } finally {
      setExportingAction(null);
    }
  };

  // Handler: Direct Download PNG Card
  const handleDownloadPNG = async () => {
    if (exportingAction) return;
    setExportError(null);
    setExportingAction('download_png');
    try {
      const pngFile = await buildImageCardFile();
      downloadFile(pngFile);
      onCopied?.('Downloaded high-res PNG card!');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Could not generate PNG card.');
    } finally {
      setExportingAction(null);
    }
  };

  // Handler: Download Multi-Sheet Excel (.xlsx)
  const handleDownloadXLSX = async () => {
    if (exportingAction) return;
    setExportError(null);
    setExportingAction('download_xlsx');
    try {
      let file: File | null = null;
      if (activeMode === 'trips_report' && activeTripsReport) {
        const targetSessions =
          tripScope === 'single' && selectedIndividualTrip
            ? [selectedIndividualTrip]
            : reportSessions;
        const map = await ensurePurchasesFor(targetSessions);
        const filename = sanitizeExportFilename(activeTitle, 'xlsx');
        file = await buildTripsXLSXFile(activeTitle, targetSessions, map, activeTripsReport.bills || [], filename);
      } else if (activeMode === 'completed_trip' && activeCompletedReport) {
        const sessionObj: ShoppingSession = completedSession || {
          id: 'single-trip',
          ownerId: '',
          title: activeCompletedReport.title,
          status: 'completed',
          stage: 4,
          selectedListIds: [],
          shopNames: activeCompletedReport.shopNames,
          estimatedTotal: activeCompletedReport.estimatedTotal,
          calculatedActualTotal: activeCompletedReport.finalActualTotal,
          finalActualTotal: activeCompletedReport.finalActualTotal,
          finalAdjustmentNote: activeCompletedReport.adjustmentNote || '',
          purchasedCount: activeCompletedReport.purchasedCount,
          pendingCount: activeCompletedReport.missedCount,
          billCount: activeCompletedReport.billCount,
          unverifiedBillCount: 0,
          savingsOrOverspend: activeCompletedReport.savingsOrOverspend,
          notes: '',
          completedAtMs: Date.now(),
          tripDate: activeCompletedReport.tripDate,
        };
        const purchasesMap: Record<string, ActualPurchase[]> = activeCompletedReport.purchases?.length
          ? { [sessionObj.id]: activeCompletedReport.purchases }
          : onLoadPurchases && completedSession
          ? await ensurePurchasesFor([completedSession])
          : {
              [sessionObj.id]: (activeCompletedReport.liveItems || []).map((li) => ({
                id: li.id,
                ownerId: li.ownerId,
                sessionId: sessionObj.id,
                sourceItemId: li.id,
                itemName: li.name,
                category: li.category,
                plannedQuantity: li.quantity,
                quantityPurchased: li.actualQuantity > 0 ? li.actualQuantity : li.quantity,
                unit: li.unit,
                estimatedUnitPrice: li.estimatedUnitPrice,
                estimatedTotal: li.estimatedTotal,
                unitPrice: li.actualUnitPrice,
                totalPrice: li.actualTotal,
                shopName: li.shopName,
                status: li.status,
                substituteName: li.substituteName,
                notes: li.notes || '',
              })),
            };
        const filename = sanitizeExportFilename(
          `${sessionObj.title}-${sessionObj.tripDate}`,
          'xlsx',
        );
        file = await buildTripsXLSXFile(sessionObj.title, [sessionObj], purchasesMap, activeCompletedReport.bills || [], filename);
      } else if (activeMode === 'estimate' && activeEstimateReport) {
        const filename = sanitizeExportFilename(
          `${activeEstimateReport.title}-estimate-${activeEstimateReport.tripDate}`,
          'xlsx',
        );
        file = await buildEstimateXLSXFile(
          activeEstimateReport.title,
          activeEstimateReport.tripDate,
          filteredEstimateItems,
          filename,
        );
      } else if (activeMode === 'bills_report' && activeBillsReport) {
        const filename = sanitizeExportFilename(activeBillsReport.title, 'xlsx');
        file = await buildBillsXLSXFile(
          activeBillsReport.title,
          activeBillsReport.bills,
          filename,
        );
      } else {
        // Fallback for list: build structured Excel via estimate generator
        const filename = sanitizeExportFilename(activeTitle, 'xlsx');
        file = await buildEstimateXLSXFile(
          activeTitle,
          new Date().toISOString().slice(0, 10),
          activeItems.map((i) => ({
            name: i.name,
            section: i.section,
            quantity: i.quantity,
            unit: i.unit,
            estimatedTotal: i.estimatedTotal,
            status: i.purchased ? 'Purchased' : 'Pending',
          })),
          filename,
        );
      }

      if (file) {
        downloadFile(file);
        await onLogExport?.('export_csv', `Downloaded ${activeTitle} as Excel workbook`);
        onCopied?.('Downloaded Excel (.xlsx) workbook!');
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Could not generate Excel workbook.');
    } finally {
      setExportingAction(null);
    }
  };

  // Handler: Download PDF (Executive / Checklist / Estimate / Bills)
  const handleDownloadPDF = async () => {
    if (exportingAction) return;
    setExportError(null);
    setExportingAction('download_pdf');
    try {
      let file: File | null = null;
      if (activeMode === 'list') {
        file = buildChecklistPDFFile(
          filterSection === 'all' ? activeTitle : `${activeTitle} (${filterSection})`,
          activeItems,
          sanitizeExportFilename(`${activeTitle}-checklist`, 'pdf'),
        );
      } else if (activeMode === 'estimate' && activeEstimateReport) {
        const total = filteredEstimateItems.reduce((s, i) => s + (i.estimatedTotal || 0), 0);
        file = buildEstimatePDFFile(
          activeEstimateReport.title,
          activeEstimateReport.tripDate,
          total,
          filteredEstimateItems,
          sanitizeExportFilename(`${activeEstimateReport.title}-estimate`, 'pdf'),
        );
      } else if (activeMode === 'bills_report' && activeBillsReport) {
        file = buildBillsPDFFile(
          activeBillsReport.title,
          activeBillsReport.bills,
          sanitizeExportFilename(activeBillsReport.title, 'pdf'),
        );
      } else if (activeMode === 'completed_trip' && activeCompletedReport) {
        const sessionObj: ShoppingSession = completedSession || {
          id: 'single-trip',
          ownerId: '',
          title: activeCompletedReport.title,
          status: 'completed',
          stage: 4,
          selectedListIds: [],
          shopNames: activeCompletedReport.shopNames,
          estimatedTotal: activeCompletedReport.estimatedTotal,
          calculatedActualTotal: activeCompletedReport.finalActualTotal,
          finalActualTotal: activeCompletedReport.finalActualTotal,
          finalAdjustmentNote: activeCompletedReport.adjustmentNote || '',
          purchasedCount: activeCompletedReport.purchasedCount,
          pendingCount: activeCompletedReport.missedCount,
          billCount: activeCompletedReport.billCount,
          unverifiedBillCount: 0,
          savingsOrOverspend: activeCompletedReport.savingsOrOverspend,
          notes: '',
          completedAtMs: Date.now(),
          tripDate: activeCompletedReport.tripDate,
        };
        const purchasesMap: Record<string, ActualPurchase[]> = activeCompletedReport.purchases?.length
          ? { [sessionObj.id]: activeCompletedReport.purchases }
          : onLoadPurchases && completedSession
          ? await ensurePurchasesFor([completedSession])
          : {
              [sessionObj.id]: (activeCompletedReport.liveItems || []).map((li) => ({
                id: li.id,
                ownerId: li.ownerId,
                sessionId: sessionObj.id,
                sourceItemId: li.id,
                itemName: li.name,
                category: li.category,
                plannedQuantity: li.quantity,
                quantityPurchased: li.actualQuantity > 0 ? li.actualQuantity : li.quantity,
                unit: li.unit,
                estimatedUnitPrice: li.estimatedUnitPrice,
                estimatedTotal: li.estimatedTotal,
                unitPrice: li.actualUnitPrice,
                totalPrice: li.actualTotal,
                shopName: li.shopName,
                status: li.status,
                substituteName: li.substituteName,
                notes: li.notes || '',
              })),
            };
        file = buildTripsPDFFile(
          sessionObj.title,
          [sessionObj],
          purchasesMap,
          sanitizeExportFilename(`${sessionObj.title}-${sessionObj.tripDate}`, 'pdf'),
          activeCompletedReport.bills,
        );
      } else if (activeMode === 'trips_report' && activeTripsReport) {
        const targetSessions =
          tripScope === 'single' && selectedIndividualTrip
            ? [selectedIndividualTrip]
            : reportSessions;
        const map = await ensurePurchasesFor(targetSessions);
        file = buildTripsPDFFile(
          activeTitle,
          targetSessions,
          map,
          sanitizeExportFilename(activeTitle, 'pdf'),
          activeTripsReport.bills,
        );
      }

      if (file) {
        downloadFile(file);
        await onLogExport?.('export_pdf', `Downloaded ${activeTitle} as PDF`);
        onCopied?.('Downloaded PDF report!');
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Could not generate PDF file.');
    } finally {
      setExportingAction(null);
    }
  };

  // Handler: Download UTF-8 BOM CSV
  const handleDownloadCSV = async () => {
    if (exportingAction) return;
    setExportError(null);
    setExportingAction('download_csv');
    try {
      let file: File | null = null;
      if (activeMode === 'bills_report' && activeBillsReport) {
        file = buildBillsCSVFile(activeBillsReport.bills, sanitizeExportFilename(activeBillsReport.title, 'csv'));
      } else if (activeMode === 'estimate' && activeEstimateReport) {
        file = buildEstimateCSVFile(
          activeEstimateReport.title,
          activeEstimateReport.tripDate,
          filteredEstimateItems,
          sanitizeExportFilename(`${activeEstimateReport.title}-estimate`, 'csv'),
        );
      } else if (activeMode === 'completed_trip' && activeCompletedReport) {
        const sessionObj: ShoppingSession = completedSession || {
          id: 'single-trip',
          ownerId: '',
          title: activeCompletedReport.title,
          status: 'completed',
          stage: 4,
          selectedListIds: [],
          shopNames: activeCompletedReport.shopNames,
          estimatedTotal: activeCompletedReport.estimatedTotal,
          calculatedActualTotal: activeCompletedReport.finalActualTotal,
          finalActualTotal: activeCompletedReport.finalActualTotal,
          finalAdjustmentNote: '',
          purchasedCount: activeCompletedReport.purchasedCount,
          pendingCount: activeCompletedReport.missedCount,
          billCount: activeCompletedReport.billCount,
          unverifiedBillCount: 0,
          savingsOrOverspend: activeCompletedReport.savingsOrOverspend,
          notes: '',
          completedAtMs: Date.now(),
          tripDate: activeCompletedReport.tripDate,
        };
        const map: Record<string, ActualPurchase[]> =
          activeCompletedReport.purchases && activeCompletedReport.purchases.length > 0
            ? { [sessionObj.id]: activeCompletedReport.purchases }
            : activeCompletedReport.liveItems && activeCompletedReport.liveItems.length > 0
            ? {
                [sessionObj.id]: activeCompletedReport.liveItems.map((li) => ({
                  id: li.id,
                  ownerId: li.ownerId,
                  sessionId: sessionObj.id,
                  sourceItemId: li.id,
                  itemName: li.name,
                  category: li.category,
                  plannedQuantity: li.quantity,
                  quantityPurchased: li.actualQuantity > 0 ? li.actualQuantity : li.quantity,
                  unit: li.unit,
                  estimatedUnitPrice: li.estimatedUnitPrice,
                  estimatedTotal: li.estimatedTotal,
                  unitPrice: li.actualUnitPrice,
                  totalPrice: li.actualTotal,
                  shopName: li.shopName,
                  status: li.status,
                  substituteName: li.substituteName,
                  notes: li.notes || '',
                })),
              }
            : {};
        file = buildTripsCSVFile([sessionObj], map, sanitizeExportFilename(sessionObj.title, 'csv'));
      } else if (activeMode === 'trips_report' && activeTripsReport) {
        const targetSessions =
          tripScope === 'single' && selectedIndividualTrip
            ? [selectedIndividualTrip]
            : reportSessions;
        const map = await ensurePurchasesFor(targetSessions);
        file = buildTripsCSVFile(targetSessions, map, sanitizeExportFilename(activeTitle, 'csv'));
      } else {
        // List CSV
        file = buildEstimateCSVFile(
          activeTitle,
          new Date().toISOString().slice(0, 10),
          activeItems.map((i) => ({
            name: i.name,
            section: i.section,
            quantity: i.quantity,
            unit: i.unit,
            estimatedTotal: i.estimatedTotal,
            status: i.purchased ? 'Purchased' : 'Pending',
          })),
          sanitizeExportFilename(activeTitle, 'csv'),
        );
      }

      if (file) {
        downloadFile(file);
        await onLogExport?.('export_csv', `Downloaded ${activeTitle} as CSV`);
        onCopied?.('Downloaded CSV (UTF-8 BOM) file!');
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Could not generate CSV file.');
    } finally {
      setExportingAction(null);
    }
  };

  const handleSaveContact = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = contactName.trim();
    const normalized = normalizeWhatsAppPhone(contactPhone);
    if (!trimmedName) {
      setContactError('Enter a name (e.g. Spouse, Parents, Kirana Shop).');
      return;
    }
    if (!normalized) {
      setContactError('Enter a valid 10-digit mobile number or full international number.');
      return;
    }
    onAddContact?.({ name: trimmedName.slice(0, 40), phone: normalized });
    setContactName('');
    setContactPhone('');
    setContactError(null);
    setAddingContact(false);
    onCopied?.(`Saved ${trimmedName} for WhatsApp`);
  };

  const handleCopy = async () => {
    if (!formattedText) return;
    try {
      await navigator.clipboard.writeText(formattedText);
      setCopied(true);
      onCopied?.('Copied to clipboard! Ready to paste anywhere.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = formattedText;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        onCopied?.('Copied to clipboard! Ready to paste anywhere.');
        window.setTimeout(() => setCopied(false), 2000);
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  const handleNativeShare = async () => {
    if (!formattedText || !canNativeShare) return;
    try {
      await navigator.share({ title: activeTitle, text: formattedText });
    } catch {
      // User dismissed
    }
  };

  const dialogContent = (
    <div
      data-shopmint-share-modal="true"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={heading}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-[#151C25] text-[#111827] dark:text-[#F3F6FA] rounded-3xl shadow-2xl border border-[#111827]/8 dark:border-white/10 max-h-[92dvh] flex flex-col overflow-hidden sm-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Slim Header */}
        <div className="shrink-0 px-4 sm:px-5 pt-3.5 pb-3 border-b border-[#111827]/8 dark:border-white/8 bg-white dark:bg-[#151C25] flex items-center justify-between gap-2.5">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-tight truncate">
              {heading}
            </h2>
            <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] truncate mt-0.5">
              {activeTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="h-9 w-9 rounded-xl flex items-center justify-center text-[#5B6472] dark:text-[#9CA7B5] hover:text-[#111827] dark:hover:text-white hover:bg-[#F4F6F9] dark:hover:bg-[#1C2531] cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Single Compact Preview Rail: Card | Text (+ Bills only when receipts exist) */}
        <div className="shrink-0 px-4 sm:px-5 py-2 bg-[#F8FAFC] dark:bg-[#111823] border-b border-[#111827]/7 dark:border-white/8 flex items-center justify-between gap-2">
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#E9EEF4] dark:bg-[#0D1218]">
            <button
              type="button"
              onClick={() => {
                setShowReceiptsView(false);
                setPreviewMode('visual');
              }}
              aria-label="Visual Receipt Card preview"
              className={`min-h-[32px] px-3 rounded-md text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                !showReceiptsView && previewMode === 'visual'
                  ? 'bg-white dark:bg-[#1C2531] text-[#0A5C48] dark:text-[#5FD1B6] shadow-xs'
                  : 'text-[#5B6472] dark:text-[#9CA7B5]'
              }`}
            >
              <Eye className="w-3.5 h-3.5 shrink-0" />
              <span>Card</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowReceiptsView(false);
                setPreviewMode('text');
              }}
              aria-label="WhatsApp Text preview"
              className={`min-h-[32px] px-3 rounded-md text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                !showReceiptsView && previewMode === 'text'
                  ? 'bg-white dark:bg-[#1C2531] text-[#0A5C48] dark:text-[#5FD1B6] shadow-xs'
                  : 'text-[#5B6472] dark:text-[#9CA7B5]'
              }`}
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>Text</span>
            </button>
          </div>

          {attachedBills.length > 0 && (
            <button
              type="button"
              onClick={() => setShowReceiptsView((v) => !v)}
              className={`min-h-[32px] px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap border ${
                showReceiptsView
                  ? 'bg-[#0A5C48] border-[#0A5C48] text-white'
                  : 'bg-white dark:bg-[#1C2531] border-[#111827]/10 dark:border-white/10 text-[#111827] dark:text-[#F3F6FA]'
              }`}
            >
              <Receipt className="w-3.5 h-3.5 shrink-0" />
              <span>Bills ({attachedBills.length})</span>
            </button>
          )}
        </div>

        {/* Scrollable Content */}
        <div
          className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-3 space-y-2.5 bg-[#EEF1F5] dark:bg-[#0B0F15]"
          onClick={() => {
            if (exportMenuOpen) setExportMenuOpen(false);
          }}
        >
          {/* Compact Source & Section Filter Strip */}
          {((sourceOptions && sourceOptions.length > 1) || availableSections.length > 1) && (
            <div className="flex flex-wrap items-center gap-2">
              {sourceOptions && sourceOptions.length > 1 && (
                <div className="flex-1 min-w-[160px] flex items-center gap-1 p-0.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] overflow-x-auto no-scrollbar">
                  {sourceOptions.map((src) => {
                    const isSelected = effectiveSource?.id === src.id;
                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => setSelectedSourceId(src.id)}
                        className={`flex-1 min-h-[34px] px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-white dark:bg-[#1C2531] text-[#111827] dark:text-[#F3F6FA] shadow-xs'
                            : 'text-[#5B6472] dark:text-[#9CA7B5] hover:text-[#111827] dark:hover:text-white'
                        }`}
                      >
                        {src.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {availableSections.length > 1 && (
                <select
                  aria-label="Filter by section"
                  value={filterSection}
                  onChange={(e) => setFilterSection(e.target.value)}
                  className="min-h-[36px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold text-[#111827] dark:text-[#F3F6FA] border border-[#111827]/8 dark:border-white/10 focus:outline-none focus:ring-2 focus:ring-[#0A5C48]/30"
                >
                  <option value="all">All sections ({rawItems.length})</option>
                  {availableSections.map((sec) => (
                    <option key={sec} value={sec}>
                      {sec}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* Multi-Trip Scope Switcher (All vs Single) */}
          {activeMode === 'trips_report' && reportSessions.length >= 1 && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218]">
                <button
                  type="button"
                  onClick={() => setTripScope('all')}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    tripScope === 'all'
                      ? 'bg-white dark:bg-[#1C2531] text-[#0A5C48] dark:text-[#5FD1B6] shadow-xs'
                      : 'text-[#5B6472] dark:text-[#9CA7B5]'
                  }`}
                >
                  All Completed Trips ({reportSessions.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTripScope('single');
                    if (!selectedTripId && reportSessions[0]) {
                      setSelectedTripId(reportSessions[0].id);
                    }
                  }}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    tripScope === 'single'
                      ? 'bg-white dark:bg-[#1C2531] text-[#0A5C48] dark:text-[#5FD1B6] shadow-xs'
                      : 'text-[#5B6472] dark:text-[#9CA7B5]'
                  }`}
                >
                  Single Trip Breakdown
                </button>
              </div>

              {tripScope === 'single' && (
                <div className="space-y-1">
                  <label
                    htmlFor="share-individual-trip"
                    className="text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5]"
                  >
                    Select trip:
                  </label>
                  <select
                    id="share-individual-trip"
                    value={selectedIndividualTrip?.id || ''}
                    onChange={(e) => setSelectedTripId(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold text-[#111827] dark:text-[#F3F6FA] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0A5C48]/35"
                  >
                    {reportSessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {formatDateShort(s.tripDate)} — {s.title} ({formatINR(s.finalActualTotal)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* List Options Strip */}
          {activeMode === 'list' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setGroupBySection((v) => !v)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  groupBySection
                    ? 'bg-[#0A5C48] text-white'
                    : 'bg-[#F4F6F9] dark:bg-[#0D1218] text-[#5B6472] dark:text-[#9CA7B5]'
                }`}
              >
                Group by list
              </button>
              {activeShowEstimate && hasEstimates && (
                <button
                  type="button"
                  onClick={() => setIncludeEstimates((v) => !v)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    includeEstimates
                      ? 'bg-[#0A5C48] text-white'
                      : 'bg-[#F4F6F9] dark:bg-[#0D1218] text-[#5B6472] dark:text-[#9CA7B5]'
                  }`}
                >
                  Include est. ₹
                </button>
              )}
              {activeShowRemaining && hasPurchased && (
                <button
                  type="button"
                  onClick={() => setRemainingOnly((v) => !v)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    remainingOnly
                      ? 'bg-[#0A5C48] text-white'
                      : 'bg-[#F4F6F9] dark:bg-[#0D1218] text-[#5B6472] dark:text-[#9CA7B5]'
                  }`}
                >
                  Remaining only
                </button>
              )}
            </div>
          )}

          {/* Report Itemized Toggle (duplicate Share/Download buttons removed) */}
          {!showReceiptsView && activeMode !== 'list' && hasReportItems && (
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/80 dark:bg-[#151C25] border border-[#111827]/7 dark:border-white/8">
              <button
                type="button"
                onClick={() => setIncludeReportItems(false)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  !includeReportItems
                    ? 'bg-[#0A5C48] text-white shadow-xs'
                    : 'text-[#5B6472] dark:text-[#9CA7B5]'
                }`}
              >
                {activeMode === 'estimate' ? 'Budget summary' : 'Executive summary'}
              </button>
              <button
                type="button"
                onClick={() => setIncludeReportItems(true)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  includeReportItems
                    ? 'bg-[#0A5C48] text-white shadow-xs'
                    : 'text-[#5B6472] dark:text-[#9CA7B5]'
                }`}
              >
                {activeMode === 'estimate' ? 'Itemized lines' : 'Itemized breakdown'}
              </button>
            </div>
          )}

          {/* Attached Bills Gallery (only when Bills toggle is active) */}
          {showReceiptsView ? (
            <div className="space-y-3">
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5]">
                {attachedBills.length} scanned receipt{attachedBills.length === 1 ? '' : 's'} attached:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {attachedBills.map((b) => (
                  <div
                    key={b.id}
                    className="p-3.5 rounded-2xl border border-[#E2E8F0] dark:border-white/10 bg-white dark:bg-[#151C25] space-y-2 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-bold text-xs truncate">{b.shopName || 'Store Bill'}</span>
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                          {b.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#5B6472] mt-0.5 tabular-nums">
                        {b.purchaseDate} · {formatINR(b.totalAmount || 0)}
                      </p>
                      {b.receiptNumber && (
                        <p className="text-[10px] text-[#5B6472]">Receipt #{b.receiptNumber}</p>
                      )}
                    </div>
                    <div className="pt-1">
                      {b.driveWebViewLink ? (
                        <a
                          href={b.driveWebViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[32px] px-2.5 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ExternalLink className="w-3 h-3" />
                          Open Receipt
                        </a>
                      ) : (
                        <span className="text-[11px] text-[#5B6472]">Receipt recorded</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
          /* Clean White Receipt Preview (1:1 mirror of exported PNG) */
          <div className="space-y-2">
            {loadingSingleItems && (
              <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0A5C48] dark:text-[#5FD1B6]">
                <Loader2 className="w-3 h-3 animate-spin" />
                Loading items…
              </p>
            )}

            {previewMode === 'visual' ? (
              <div className="rounded-2xl border border-[#E2E8F0] bg-white text-[#0F172A] overflow-hidden shadow-sm">
                {/* Clean Minimal Brand Header (no heavy dark block) */}
                <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-[#E2E8F0]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#0A5C48]">✦ ShopMint</span>
                    <span className="text-[11px] text-[#64748B] truncate tabular-nums">
                      {activeMode === 'estimate' && activeEstimateReport
                        ? `Planned ${formatDateShort(activeEstimateReport.tripDate)}`
                        : activeMode === 'completed_trip' && activeCompletedReport
                        ? `Completed ${formatDateShort(activeCompletedReport.tripDate)}`
                        : activeMode === 'trips_report'
                        ? tripScope === 'single' && selectedIndividualTrip
                          ? `Completed ${formatDateShort(selectedIndividualTrip.tripDate)}`
                          : `${reportSessions.length} Completed Trips`
                        : activeMode === 'bills_report' && activeBillsReport
                        ? `${activeBillsReport.bills.length} Bills`
                        : `${activeItems.length} items`}
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-[#0F172A] mt-1 truncate">
                    {activeMode === 'trips_report' && tripScope === 'single' && selectedIndividualTrip
                      ? selectedIndividualTrip.title
                      : filterSection === 'all'
                      ? activeTitle
                      : `${activeTitle} (${filterSection})`}
                  </h3>
                </div>

                {/* Clean White Receipt KPI Band + Dashed Perforation */}
                <div className="grid grid-cols-3 divide-x divide-[#E2E8F0] px-2 py-3 text-center border-b border-dashed border-[#CBD5E1] bg-white text-[#0F172A]">
                  {activeMode === 'list' && (
                    <>
                      <div>
                        <p className="text-[10px] text-[#64748B] uppercase font-semibold">Total Items</p>
                        <p className="text-base font-extrabold tabular-nums text-[#0F172A]">{activeItems.length}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#64748B] uppercase font-semibold">Sections</p>
                        <p className="text-base font-extrabold tabular-nums text-[#0F172A]">
                          {new Set(activeItems.map((i) => i.section || 'General')).size}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#64748B] uppercase font-semibold">Estimated</p>
                        <p className="text-base font-extrabold text-[#0A5C48] tabular-nums">
                          {formatINR(activeItems.reduce((s, i) => s + (i.estimatedTotal || 0), 0))}
                        </p>
                      </div>
                    </>
                  )}

                  {activeMode === 'estimate' && activeEstimateReport && (
                    <>
                      <div>
                        <p className="text-[10px] text-[#64748B] uppercase font-semibold">Budget</p>
                        <p className="text-base font-extrabold tabular-nums text-[#0F172A]">
                          {formatINR(activeEstimateReport.totalEstimated)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#64748B] uppercase font-semibold">Estimated</p>
                        <p className="text-base font-extrabold text-[#0A5C48] tabular-nums">
                          {formatINR(filteredEstimateItems.reduce((s, i) => s + (i.estimatedTotal || 0), 0))}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#64748B] uppercase font-semibold">Line Items</p>
                        <p className="text-base font-extrabold tabular-nums text-[#0F172A]">{filteredEstimateItems.length}</p>
                      </div>
                    </>
                  )}

                  {activeMode === 'completed_trip' && activeCompletedReport && (
                    <>
                      <div>
                        <p className="text-[10px] text-[#64748B] uppercase font-semibold">Estimated</p>
                        <p className="text-base font-extrabold tabular-nums text-[#0F172A]">
                          {formatINR(activeCompletedReport.estimatedTotal)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#64748B] uppercase font-semibold">Final Spent</p>
                        <p className="text-base font-extrabold text-[#0A5C48] tabular-nums">
                          {formatINR(activeCompletedReport.finalActualTotal)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#64748B] uppercase font-semibold">
                          {activeCompletedReport.savingsOrOverspend >= 0 ? 'Saved' : 'Overspent'}
                        </p>
                        <p
                          className={`text-base font-extrabold tabular-nums ${
                            activeCompletedReport.savingsOrOverspend >= 0
                              ? 'text-[#0A5C48]'
                              : 'text-[#C24A0E]'
                          }`}
                        >
                          {formatINR(Math.abs(activeCompletedReport.savingsOrOverspend))}
                        </p>
                      </div>
                    </>
                  )}

                  {activeMode === 'trips_report' && (
                    tripScope === 'single' && selectedIndividualTrip ? (
                      <>
                        <div>
                          <p className="text-[10px] text-[#64748B] uppercase font-semibold">Estimated</p>
                          <p className="text-base font-extrabold tabular-nums text-[#0F172A]">
                            {formatINR(selectedIndividualTrip.estimatedTotal)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-[#64748B] uppercase font-semibold">Final Spent</p>
                          <p className="text-base font-extrabold text-[#0A5C48] tabular-nums">
                            {formatINR(selectedIndividualTrip.finalActualTotal)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-[#64748B] uppercase font-semibold">
                            {selectedIndividualTrip.savingsOrOverspend >= 0 ? 'Saved' : 'Overspent'}
                          </p>
                          <p
                            className={`text-base font-extrabold tabular-nums ${
                              selectedIndividualTrip.savingsOrOverspend >= 0
                                ? 'text-[#0A5C48]'
                                : 'text-[#C24A0E]'
                            }`}
                          >
                            {formatINR(Math.abs(selectedIndividualTrip.savingsOrOverspend))}
                          </p>
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <p className="text-[10px] text-[#64748B] uppercase font-semibold">Trips</p>
                          <p className="text-base font-extrabold tabular-nums text-[#0F172A]">{reportSessions.length}</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-[#64748B] uppercase font-semibold">Total Spent</p>
                          <p className="text-base font-extrabold text-[#0A5C48] tabular-nums">
                            {formatINR(reportSessions.reduce((s, t) => s + t.finalActualTotal, 0))}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-[#64748B] uppercase font-semibold">Avg / Trip</p>
                          <p className="text-base font-extrabold tabular-nums text-[#0F172A]">
                            {formatINR(
                              reportSessions.length
                                ? reportSessions.reduce((s, t) => s + t.finalActualTotal, 0) / reportSessions.length
                                : 0,
                            )}
                          </p>
                        </div>
                      </>
                    )
                  )}

                  {activeMode === 'bills_report' && activeBillsReport && (
                    <>
                      <div>
                        <p className="text-[10px] text-[#64748B] uppercase font-semibold">Total Bills</p>
                        <p className="text-base font-extrabold tabular-nums text-[#0F172A]">{activeBillsReport.bills.length}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#64748B] uppercase font-semibold">Total Amount</p>
                        <p className="text-base font-extrabold text-[#0A5C48] tabular-nums">
                          {formatINR(activeBillsReport.bills.reduce((s, b) => s + (b.totalAmount || 0), 0))}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#64748B] uppercase font-semibold">Verified</p>
                        <p className="text-base font-extrabold tabular-nums text-[#0F172A]">
                          {activeBillsReport.bills.filter((b) => b.status === 'verified').length}
                        </p>
                      </div>
                    </>
                  )}
                </div>

                {/* Visual Line Items Preview (height-capped white receipt paper) */}
                <div className="max-h-44 sm:max-h-56 overflow-y-auto divide-y divide-[#F1F5F9] px-4 sm:px-5 py-1.5 bg-white text-[#0F172A]">
                  {activeMode === 'list' && (
                    <>
                      {activeItems.slice(0, 15).map((item) => (
                        <div key={item.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-3.5 h-3.5 rounded border border-[#94A3B8] inline-block shrink-0" />
                            <span className="font-semibold truncate text-[#0F172A]">{item.name}</span>
                            {item.section && (
                              <span className="text-[10px] text-[#64748B] px-1.5 py-0.5 rounded bg-[#F1F5F9]">
                                {item.section}
                              </span>
                            )}
                          </div>
                          <span className="tabular-nums font-bold text-[#475569] shrink-0">
                            {item.quantity} {item.unit}
                            {includeEstimates && item.estimatedTotal ? ` · ${formatINR(item.estimatedTotal)}` : ''}
                          </span>
                        </div>
                      ))}
                      {activeItems.length > 15 && (
                        <p className="py-2 text-[11px] text-center text-[#64748B] font-semibold">
                          + {activeItems.length - 15} more items on full list
                        </p>
                      )}
                    </>
                  )}

                  {activeMode === 'estimate' && activeEstimateReport && (
                    <>
                      {includeReportItems ? (
                        filteredEstimateItems.slice(0, 25).map((item, idx) => (
                          <div key={item.id || idx} className="py-2 flex items-center justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <p className="font-semibold truncate text-[#0F172A]">{item.name}</p>
                              <p className="text-[10px] text-[#64748B] tabular-nums">
                                {item.quantity} {item.unit}
                                {item.section ? ` · ${item.section}` : ''}
                              </p>
                            </div>
                            <span className="tabular-nums font-bold text-[#0F172A] shrink-0">
                              {formatINR(item.estimatedTotal || 0)}
                            </span>
                          </div>
                        ))
                      ) : (
                        <div className="py-2 text-xs text-[#475569] space-y-1">
                          <p>
                            <strong className="text-[#0F172A]">Items included:</strong> {filteredEstimateItems.length}
                          </p>
                          <p>
                            <strong className="text-[#0F172A]">Sections:</strong>{' '}
                            {Array.from(new Set(filteredEstimateItems.map((i) => i.section || 'General'))).join(', ') || 'General'}
                          </p>
                          <p className="text-[11px] text-[#0A5C48] font-semibold">
                            Switch to “Itemized lines” above to view every item on this card.
                          </p>
                        </div>
                      )}
                      {includeReportItems && filteredEstimateItems.length > 25 && (
                        <p className="py-2 text-[11px] text-center text-[#64748B] font-semibold">
                          + {filteredEstimateItems.length - 25} more lines in full export
                        </p>
                      )}
                    </>
                  )}

                  {activeMode === 'completed_trip' && (
                    <div className="py-2 text-xs text-[#475569] space-y-1.5">
                      <p>
                        <strong className="text-[#0F172A]">Stores:</strong> {activeCompletedReport?.shopNames.join(', ') || 'Local Store'}
                      </p>
                      <p>
                        <strong className="text-[#0F172A]">Purchased Items:</strong> {activeCompletedReport?.purchasedCount || 0}
                        {activeCompletedReport?.missedCount ? ` · Skipped: ${activeCompletedReport.missedCount}` : ''}
                        {' · '}
                        <strong className="text-[#0F172A]">Bills:</strong> {attachedBills.length}
                      </p>
                      {includeReportItems && (() => {
                        const rows = (activeCompletedReport?.purchases && activeCompletedReport.purchases.length > 0)
                          ? activeCompletedReport.purchases.map((p) => ({
                              id: p.id,
                              name: p.substituteName || p.itemName,
                              qty: p.quantityPurchased || p.plannedQuantity || 0,
                              unit: p.unit,
                              total: p.totalPrice || 0,
                              status: p.status,
                            }))
                          : (activeCompletedReport?.liveItems || []).map((li) => ({
                              id: li.id,
                              name: li.substituteName || li.name,
                              qty: li.actualQuantity > 0 ? li.actualQuantity : li.quantity,
                              unit: li.unit,
                              total: li.actualTotal || li.estimatedTotal || 0,
                              status: li.status,
                            }));
                        if (rows.length === 0) {
                          return <p className="text-[11px] italic pt-1">No itemized purchase lines recorded.</p>;
                        }
                        return (
                          <div className="mt-2 pt-2 border-t border-[#E2E8F0] divide-y divide-[#F1F5F9]">
                            {rows.slice(0, 25).map((r) => (
                              <div key={r.id} className="py-1.5 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-semibold text-[#0F172A] truncate">
                                    {r.name}
                                  </p>
                                  <p className="text-[10px] text-[#64748B] tabular-nums">
                                    {r.qty} {r.unit} · {r.status.replace(/_/g, ' ')}
                                  </p>
                                </div>
                                <span className="tabular-nums font-bold text-[#0F172A] shrink-0">
                                  {formatINR(r.total)}
                                </span>
                              </div>
                            ))}
                            {rows.length > 25 && (
                              <p className="py-1.5 text-[11px] text-center font-semibold text-[#64748B]">
                                + {rows.length - 25} more lines in full export
                              </p>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {activeMode === 'trips_report' && (
                    <>
                      {(tripScope === 'single' && selectedIndividualTrip ? [selectedIndividualTrip] : reportSessions.slice(0, 10)).map((s) => {
                        const tripPurchases = mergedPurchases[s.id] || [];
                        return (
                          <div key={s.id} className="py-2 space-y-1">
                            <div className="flex items-center justify-between gap-3 text-xs">
                              <div className="min-w-0">
                                <p className="font-semibold truncate text-[#0F172A]">{s.title}</p>
                                <p className="text-[10px] text-[#64748B]">{formatDateShort(s.tripDate)}</p>
                              </div>
                              <span className="font-extrabold tabular-nums text-[#0F172A]">
                                {formatINR(s.finalActualTotal)}
                              </span>
                            </div>
                            {includeReportItems && tripPurchases.length > 0 && (
                              <div className="pl-2.5 ml-1 border-l-2 border-[#CBD5E1] space-y-1 pt-1">
                                {tripPurchases.slice(0, tripScope === 'single' ? 25 : 6).map((p) => (
                                  <div key={p.id} className="flex items-center justify-between gap-2 text-[11px]">
                                    <span className="text-[#475569] truncate">
                                      {p.substituteName || p.itemName} · {p.quantityPurchased || p.plannedQuantity} {p.unit}
                                    </span>
                                    <span className="tabular-nums font-semibold text-[#0F172A] shrink-0">
                                      {formatINR(p.totalPrice || 0)}
                                    </span>
                                  </div>
                                ))}
                                {tripPurchases.length > (tripScope === 'single' ? 25 : 6) && (
                                  <p className="text-[10px] text-[#64748B] font-semibold">
                                    + {tripPurchases.length - (tripScope === 'single' ? 25 : 6)} more items
                                  </p>
                                )}
                              </div>
                            )}
                            {includeReportItems && tripPurchases.length === 0 && !loadingSingleItems && (
                              <p className="pl-2.5 text-[10px] text-[#64748B] italic">
                                Summary only — itemized lines unavailable for this trip.
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </>
                  )}

                  {activeMode === 'bills_report' && activeBillsReport && (
                    <>
                      {activeBillsReport.bills.slice(0, 10).map((b) => (
                        <div key={b.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold truncate text-[#0F172A]">{b.shopName || 'Store Bill'}</p>
                            <p className="text-[10px] text-[#64748B]">{b.purchaseDate}</p>
                          </div>
                          <span className="font-extrabold tabular-nums text-[#0F172A]">
                            {formatINR(b.totalAmount || 0)}
                          </span>
                        </div>
                      ))}
                    </>
                  )}
                </div>

                {/* Quiet Receipt Footer matching exported PNG */}
                <div className="px-4 sm:px-5 py-2 border-t border-[#E2E8F0] bg-[#FAFBFD] text-[11px] text-[#64748B]">
                  ShopMint · Smart Grocery Ledger
                </div>
              </div>
            ) : (
              /* WhatsApp Monospace Text Preview */
              <pre className="min-h-[120px] max-h-[190px] sm:max-h-[240px] overflow-y-auto rounded-2xl bg-white dark:bg-[#151C25] p-3.5 text-xs font-mono leading-relaxed whitespace-pre-wrap text-[#111827] dark:text-[#E5EBF3] tabular-nums border border-[#E2E8F0] dark:border-white/10">
                {formattedText}
              </pre>
            )}
          </div>
          )}

          {/* Compact Collapsible WhatsApp Recipient Bar */}
          {!showReceiptsView && onAddContact && (
            <div className="rounded-2xl bg-white dark:bg-[#151C25] border border-[#E2E8F0] dark:border-white/10 px-3 py-2 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowContactsRow((v) => !v)}
                  className="text-xs font-semibold text-[#111827] dark:text-[#F3F6FA] inline-flex items-center gap-1.5 cursor-pointer min-h-[30px]"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-[#128C7E]" />
                  <span>
                    {selectedContact
                      ? `WhatsApp: ${selectedContact.name}`
                      : contacts.length > 0
                      ? 'WhatsApp recipient'
                      : 'Add WhatsApp contact'}
                  </span>
                  {selectedContact && (
                    <span className="text-[11px] text-[#64748B] tabular-nums font-normal">
                      {formatWhatsAppPhoneDisplay(selectedContact.phone)}
                    </span>
                  )}
                  {showContactsRow ? (
                    <ChevronUp className="w-3.5 h-3.5 text-[#64748B]" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-[#64748B]" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowContactsRow(true);
                    setAddingContact((v) => !v);
                    setContactError(null);
                  }}
                  className="text-[11px] font-bold text-[#0A5C48] dark:text-[#5FD1B6] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap min-h-[30px]"
                >
                  {addingContact ? <X className="w-3 h-3" /> : <UserPlus className="w-3 h-3" />}
                  {addingContact ? 'Cancel' : 'Add'}
                </button>
              </div>

              {showContactsRow && (
                <>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedContactId('')}
                      className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        !selectedContactId
                          ? 'bg-[#128C7E] text-white'
                          : 'bg-[#F4F6F9] dark:bg-[#0D1218] text-[#5B6472] dark:text-[#9CA7B5]'
                      }`}
                    >
                      Choose in WhatsApp
                    </button>
                    {contacts.map((c) => {
                      const active = selectedContactId === c.id;
                      return (
                        <div
                          key={c.id}
                          className={`inline-flex items-center rounded-lg overflow-hidden ${
                            active
                              ? 'bg-[#128C7E] text-white'
                              : 'bg-[#F4F6F9] dark:bg-[#0D1218] text-[#111827] dark:text-[#E5EBF3]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedContactId(c.id)}
                            className="min-h-[32px] pl-2.5 pr-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer"
                            title={formatWhatsAppPhoneDisplay(c.phone)}
                          >
                            {c.name}
                          </button>
                          {onDeleteContact && (
                            <button
                              type="button"
                              onClick={() => {
                                if (selectedContactId === c.id) setSelectedContactId('');
                                onDeleteContact(c.id);
                              }}
                              aria-label={`Remove ${c.name}`}
                              className={`min-h-[32px] px-1.5 flex items-center justify-center cursor-pointer ${
                                active ? 'text-white/80 hover:text-white' : 'text-[#5B6472] hover:text-red-600'
                              }`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {addingContact && (
                    <form
                      onSubmit={handleSaveContact}
                      className="rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] p-2.5 space-y-2 border border-[#111827]/6 dark:border-white/8"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={contactName}
                          onChange={(e) => setContactName(e.target.value)}
                          placeholder="Name (e.g. Spouse, Kirana)"
                          className="min-h-[38px] px-3 rounded-lg bg-white dark:bg-[#151C25] text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#128C7E]/40"
                        />
                        <input
                          type="tel"
                          inputMode="tel"
                          value={contactPhone}
                          onChange={(e) => setContactPhone(e.target.value)}
                          placeholder="10-digit mobile (+91)"
                          className="min-h-[38px] px-3 rounded-lg bg-white dark:bg-[#151C25] text-xs font-medium tabular-nums focus:outline-none focus:ring-2 focus:ring-[#128C7E]/40"
                        />
                      </div>
                      {contactError && (
                        <p className="text-xs font-medium text-red-600 dark:text-red-300">{contactError}</p>
                      )}
                      <button
                        type="submit"
                        className="w-full min-h-[36px] px-4 rounded-lg bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        Save contact
                      </button>
                    </form>
                  )}
                </>
              )}
            </div>
          )}

          {exportError && (
            <p
              role="alert"
              className="text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-500/12 rounded-xl px-3 py-2"
            >
              {exportError}
            </p>
          )}
        </div>

        {/* Single Unified Bottom Action Bar — ZERO duplicate buttons */}
        <div className="relative shrink-0 px-4 sm:px-5 py-3 pb-safe border-t border-[#E2E8F0] dark:border-white/8 bg-white dark:bg-[#151C25] flex items-center gap-2">
          {/* Primary Share Button */}
          <button
            type="button"
            disabled={exportingAction !== null || (!hasExportableContent && !formattedText)}
            onClick={() => {
              if (previewMode === 'text' && canNativeShare && formattedText) {
                void handleNativeShare();
              } else {
                void handleSharePNG();
              }
            }}
            className="flex-1 min-h-[42px] px-4 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-45 whitespace-nowrap transition-colors"
          >
            {exportingAction === 'share_png' ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Share2 className="w-4 h-4 shrink-0" />
            )}
            <span>{exportingAction === 'share_png' ? 'Preparing…' : 'Share'}</span>
          </button>

          {/* Compact Export Format Dropdown */}
          {!hideFileExports && (
            <div className="relative shrink-0">
              <button
                type="button"
                disabled={exportingAction !== null || !hasExportableContent}
                onClick={(e) => {
                  e.stopPropagation();
                  setExportMenuOpen((v) => !v);
                }}
                aria-expanded={exportMenuOpen}
                aria-haspopup="menu"
                aria-label="Export formats"
                className="min-h-[42px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#1C2531] text-[#111827] dark:text-[#F3F6FA] border border-[#E2E8F0] dark:border-white/10 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 whitespace-nowrap transition-colors"
              >
                <Download className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6] shrink-0" />
                <span>Export</span>
                <ChevronUp
                  className={`w-3.5 h-3.5 transition-transform ${exportMenuOpen ? '' : 'rotate-180'}`}
                />
              </button>

              {exportMenuOpen && (
                <div
                  role="menu"
                  aria-label="Export options"
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 bottom-full mb-2 w-48 rounded-2xl bg-white dark:bg-[#1B2430] border border-[#E2E8F0] dark:border-white/12 shadow-xl py-1.5 z-20 sm-fade-up"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={exportingAction !== null}
                    onClick={() => {
                      setExportMenuOpen(false);
                      void handleDownloadPNG();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F4F6F9] dark:hover:bg-white/6 flex items-center gap-2.5 cursor-pointer disabled:opacity-45"
                  >
                    <Image className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6] shrink-0" />
                    <span>PNG Receipt Card</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={exportingAction !== null}
                    onClick={() => {
                      setExportMenuOpen(false);
                      void handleDownloadPDF();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F4F6F9] dark:hover:bg-white/6 flex items-center gap-2.5 cursor-pointer disabled:opacity-45"
                  >
                    <FileText className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6] shrink-0" />
                    <span>PDF Report</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={exportingAction !== null}
                    onClick={() => {
                      setExportMenuOpen(false);
                      void handleDownloadXLSX();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F4F6F9] dark:hover:bg-white/6 flex items-center gap-2.5 cursor-pointer disabled:opacity-45"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6] shrink-0" />
                    <span>Excel (.xlsx)</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={exportingAction !== null}
                    onClick={() => {
                      setExportMenuOpen(false);
                      void handleDownloadCSV();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F4F6F9] dark:hover:bg-white/6 flex items-center gap-2.5 cursor-pointer disabled:opacity-45"
                  >
                    <Download className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6] shrink-0" />
                    <span>CSV File</span>
                  </button>
                  <div className="my-1 border-t border-[#E2E8F0] dark:border-white/8" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setExportMenuOpen(false);
                      triggerPrintView();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F4F6F9] dark:hover:bg-white/6 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Printer className="w-4 h-4 text-[#5B6472] dark:text-[#9CA7B5] shrink-0" />
                    <span>Print</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Copy Text */}
          <button
            type="button"
            disabled={!formattedText}
            onClick={() => void handleCopy()}
            aria-label={copied ? 'Copied text' : 'Copy formatted text'}
            title={copied ? 'Copied!' : 'Copy text'}
            className="min-h-[42px] min-w-[42px] px-2.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#1C2531] text-[#111827] dark:text-[#F3F6FA] border border-[#E2E8F0] dark:border-white/10 inline-flex items-center justify-center cursor-pointer disabled:opacity-40 transition-colors shrink-0"
          >
            {copied ? (
              <Check className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6]" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
          </button>

          {/* Direct WhatsApp */}
          <a
            href={formattedText ? whatsappUrl : undefined}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={!formattedText}
            aria-label={selectedContact ? `Send via WhatsApp to ${selectedContact.name}` : 'Send via WhatsApp'}
            title={selectedContact ? `WhatsApp ${selectedContact.name}` : 'Send via WhatsApp'}
            onClick={(e) => {
              if (!formattedText) e.preventDefault();
            }}
            className={`min-h-[42px] min-w-[42px] px-3 rounded-xl bg-[#128C7E] hover:bg-[#0E7468] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              formattedText ? '' : 'opacity-40 pointer-events-none'
            }`}
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">WhatsApp</span>
          </a>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(dialogContent, document.body) : dialogContent;
};
