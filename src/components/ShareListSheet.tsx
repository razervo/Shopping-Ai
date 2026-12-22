import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  Loader2,
  MessageCircle,
  Plus,
  Share2,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { ActualPurchase, Bill, ShoppingSession, WhatsAppContact } from '../types';
import {
  buildBillsCSVFile,
  buildEstimateCSVFile,
  buildEstimatePDFFile,
  buildTripsCSVFile,
  buildTripsPDFFile,
  downloadFile,
  sanitizeExportFilename,
  shareOrDownloadFile,
  supportsNativeFileShare,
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
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [selectedContactId, setSelectedContactId] = useState<string>('');
  const [addingContact, setAddingContact] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactError, setContactError] = useState<string | null>(null);

  // List options
  const [groupBySection, setGroupBySection] = useState(true);
  const [includeEstimates, setIncludeEstimates] = useState(false);
  const [remainingOnly, setRemainingOnly] = useState(showRemainingToggle);

  // Report options (estimate / completed_trip / trips_report)
  const [includeReportItems, setIncludeReportItems] = useState(false);
  const [tripScope, setTripScope] = useState<'all' | 'single'>('all');
  const [selectedTripId, setSelectedTripId] = useState<string>('');
  const [localPurchases, setLocalPurchases] = useState<Record<string, ActualPurchase[]>>({});
  const [loadingSingleItems, setLoadingSingleItems] = useState(false);
  const [exportingAction, setExportingAction] = useState<
    'share_pdf' | 'share_csv' | 'download_pdf' | 'download_csv' | null
  >(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [copied, setCopied] = useState(false);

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
  const activeItems = effectiveSource?.items || items;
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

  useEffect(() => {
    if (!open) return;
    setCopied(false);
    setAddingContact(false);
    setContactError(null);
    setExportError(null);
    setExportingAction(null);
    setIncludeReportItems(false);
    setTripScope('all');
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
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, showRemainingToggle, onClose]);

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
        // Keep summary available even if line items fail to load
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
    if (activeMode === 'estimate') return Boolean(activeEstimateReport?.items?.length);
    if (activeMode === 'completed_trip') {
      return Boolean(
        activeCompletedReport?.purchases?.length || activeCompletedReport?.liveItems?.length,
      );
    }
    if (activeMode === 'trips_report') {
      return reportSessions.length > 0;
    }
    return false;
  }, [activeMode, activeEstimateReport, activeCompletedReport, reportSessions.length]);

  const canNativeShareFiles = useMemo(() => supportsNativeFileShare(), []);

  const formattedText = useMemo(() => {
    if (activeMode === 'estimate' && activeEstimateReport) {
      return formatEstimateReportText({
        ...activeEstimateReport,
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
      title: activeTitle,
      groupBySection,
      includeEstimates: activeShowEstimate && hasEstimates && includeEstimates,
      remainingOnly: activeShowRemaining && hasPurchased && remainingOnly,
    });
  }, [
    activeMode,
    activeEstimateReport,
    activeCompletedReport,
    activeTripsReport,
    activeBillsReport,
    tripScope,
    selectedIndividualTrip,
    reportSessions,
    mergedPurchases,
    activeItems,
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

  const showPdfButton =
    !hideFileExports &&
    (activeMode === 'estimate' ||
      activeMode === 'completed_trip' ||
      activeMode === 'trips_report');
  const showCsvButton =
    !hideFileExports &&
    (activeMode === 'estimate' ||
      activeMode === 'completed_trip' ||
      activeMode === 'trips_report' ||
      activeMode === 'bills_report');

  const heading =
    activeMode === 'estimate'
      ? 'Share & download estimate'
      : activeMode === 'completed_trip'
      ? 'Share & download trip'
      : activeMode === 'trips_report'
      ? tripScope === 'single'
        ? 'Share & download trip'
        : 'Share & download report'
      : activeMode === 'bills_report'
      ? 'Share & download bills'
      : 'Share list';

  const subtitle =
    activeMode === 'estimate'
      ? 'Send planned budget & estimates via WhatsApp, PDF, or CSV.'
      : activeMode === 'completed_trip'
      ? 'Send final spend & breakdown via WhatsApp, PDF, or CSV.'
      : activeMode === 'trips_report'
      ? 'Share or download all trips or an individual trip as WhatsApp text, PDF, or CSV.'
      : activeMode === 'bills_report'
      ? 'Share receipt totals as WhatsApp text or CSV.'
      : 'Send cleanly to family or your local shop.';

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

  const handleFileAction = async (kind: 'pdf' | 'csv', intent: 'share' | 'download') => {
    if (exportingAction) return;
    const actionKey = `${intent}_${kind}` as const;
    const verb = intent === 'download' ? 'Downloaded' : 'Shared';
    setExportError(null);
    setExportingAction(actionKey);
    try {
      let file: File | null = null;
      let logSummary = '';
      let shareTitle = activeTitle;

      if (activeMode === 'trips_report' && activeTripsReport) {
        const targetSessions =
          tripScope === 'single' && selectedIndividualTrip
            ? [selectedIndividualTrip]
            : reportSessions;
        if (targetSessions.length === 0) return;

        const map = await ensurePurchasesFor(targetSessions);
        const reportLabel =
          tripScope === 'single' && selectedIndividualTrip
            ? selectedIndividualTrip.title
            : activeTripsReport.title;
        const filename = sanitizeExportFilename(
          tripScope === 'single' && selectedIndividualTrip
            ? `${selectedIndividualTrip.title}-${selectedIndividualTrip.tripDate}`
            : activeTripsReport.title,
          kind,
        );
        shareTitle = reportLabel;
        file =
          kind === 'pdf'
            ? buildTripsPDFFile(reportLabel, targetSessions, map, filename)
            : buildTripsCSVFile(targetSessions, map, filename);
        logSummary = `${verb} ${targetSessions.length} trip${targetSessions.length === 1 ? '' : 's'} as ${kind.toUpperCase()}`;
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
          kind,
        );
        shareTitle = sessionObj.title;
        file =
          kind === 'pdf'
            ? buildTripsPDFFile(sessionObj.title, [sessionObj], purchasesMap, filename)
            : buildTripsCSVFile([sessionObj], purchasesMap, filename);
        logSummary = `${verb} ${sessionObj.title} as ${kind.toUpperCase()}`;
      } else if (activeMode === 'estimate' && activeEstimateReport) {
        const filename = sanitizeExportFilename(
          `${activeEstimateReport.title}-estimate-${activeEstimateReport.tripDate}`,
          kind,
        );
        shareTitle = `${activeEstimateReport.title} Estimate`;
        file =
          kind === 'pdf'
            ? buildEstimatePDFFile(
                activeEstimateReport.title,
                activeEstimateReport.tripDate,
                activeEstimateReport.totalEstimated,
                activeEstimateReport.items,
                filename,
              )
            : buildEstimateCSVFile(
                activeEstimateReport.title,
                activeEstimateReport.tripDate,
                activeEstimateReport.items,
                filename,
              );
        logSummary = `${verb} ${activeEstimateReport.title} estimate as ${kind.toUpperCase()}`;
      } else if (activeMode === 'bills_report' && activeBillsReport && kind === 'csv') {
        const filename = sanitizeExportFilename(activeBillsReport.title, 'csv');
        shareTitle = activeBillsReport.title;
        file = buildBillsCSVFile(activeBillsReport.bills, filename);
        logSummary = `${verb} ${activeBillsReport.bills.length} bills as CSV`;
      }

      if (!file) return;

      if (intent === 'download') {
        downloadFile(file);
        await onLogExport?.(kind === 'pdf' ? 'export_pdf' : 'export_csv', logSummary);
        onCopied?.(`Downloaded ${kind.toUpperCase()} file`);
      } else {
        const outcome = await shareOrDownloadFile(file, {
          title: shareTitle,
          text: `${shareTitle} — ShopMint`,
        });
        if (outcome !== 'cancelled') {
          await onLogExport?.(kind === 'pdf' ? 'export_pdf' : 'export_csv', logSummary);
          onCopied?.(
            outcome === 'shared'
              ? `Shared ${kind.toUpperCase()} file`
              : `Downloaded ${kind.toUpperCase()} file`,
          );
        }
      }
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : `Could not prepare ${kind.toUpperCase()} file.`,
      );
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
      onCopied?.('Copied! Ready to paste anywhere.');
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
        onCopied?.('Copied! Ready to paste anywhere.');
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
      // User dismissed share sheet
    }
  };

  const hasExportData =
    activeMode === 'trips_report'
      ? reportSessions.length > 0
      : activeMode === 'bills_report'
      ? Boolean(activeBillsReport?.bills.length)
      : activeMode === 'estimate'
      ? Boolean(activeEstimateReport?.items.length)
      : activeMode === 'completed_trip'
      ? Boolean(activeCompletedReport)
      : false;

  const dialogContent = (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={heading}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#151C25] text-[#111827] dark:text-[#F3F6FA] rounded-3xl shadow-2xl border border-[#111827]/8 dark:border-white/10 max-h-[85dvh] flex flex-col overflow-hidden sm-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="shrink-0 px-5 pt-4 pb-3 border-b border-[#111827]/7 dark:border-white/8 flex items-start justify-between gap-3 bg-white dark:bg-[#151C25]">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[#111827] dark:text-[#F3F6FA]">
              {heading}
            </h2>
            <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-1 rounded-xl flex items-center justify-center text-[#5B6472] dark:text-[#9CA7B5] hover:bg-[#F4F6F9] dark:hover:bg-white/8 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-3.5 space-y-3.5">

        {/* Source switcher (shown when multiple sources exist, e.g. from Home) */}
        {sourceOptions && sourceOptions.length > 1 && (
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] overflow-x-auto no-scrollbar">
            {sourceOptions.map((src) => {
              const isSelected = effectiveSource?.id === src.id;
              return (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => setSelectedSourceId(src.id)}
                  className={`flex-1 min-h-[38px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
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

        {/* All vs Individual toggle for trip reports */}
        {activeMode === 'trips_report' && reportSessions.length >= 1 && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218]">
              <button
                type="button"
                onClick={() => setTripScope('all')}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  tripScope === 'all'
                    ? 'bg-white dark:bg-[#1C2531] text-[#111827] dark:text-[#F3F6FA] shadow-xs'
                    : 'text-[#5B6472] dark:text-[#9CA7B5]'
                }`}
              >
                All trips ({reportSessions.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTripScope('single');
                  if (!selectedTripId && reportSessions[0]) {
                    setSelectedTripId(reportSessions[0].id);
                  }
                }}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  tripScope === 'single'
                    ? 'bg-white dark:bg-[#1C2531] text-[#111827] dark:text-[#F3F6FA] shadow-xs'
                    : 'text-[#5B6472] dark:text-[#9CA7B5]'
                }`}
              >
                Individual trip
              </button>
            </div>

            {tripScope === 'single' && (
              <div className="space-y-1">
                <label
                  htmlFor="share-individual-trip"
                  className="text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5]"
                >
                  Choose trip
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

        {/* Format options tailored cleanly to the active mode */}
        {activeMode === 'list' ? (
          <div className="flex flex-wrap gap-1.5">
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
        ) : hasReportItems ? (
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218]">
            <button
              type="button"
              onClick={() => setIncludeReportItems(false)}
              className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                !includeReportItems
                  ? 'bg-white dark:bg-[#1C2531] text-[#111827] dark:text-[#F3F6FA] shadow-xs'
                  : 'text-[#5B6472] dark:text-[#9CA7B5]'
              }`}
            >
              {activeMode === 'estimate' ? 'Budget summary' : 'Summary'}
            </button>
            <button
              type="button"
              onClick={() => setIncludeReportItems(true)}
              className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                includeReportItems
                  ? 'bg-white dark:bg-[#1C2531] text-[#111827] dark:text-[#F3F6FA] shadow-xs'
                  : 'text-[#5B6472] dark:text-[#9CA7B5]'
              }`}
            >
              {activeMode === 'estimate' ? 'Itemized estimate' : 'Itemized report'}
            </button>
          </div>
        ) : null}

        {/* Prominent Direct Download bar */}
        {(showPdfButton || showCsvButton) && (
          <div className="rounded-2xl p-3 space-y-2 bg-[#F4F6F9] dark:bg-[#0D1218]">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#0A5C48] dark:text-[#5FD1B6]">
                Download file
                {activeMode === 'trips_report'
                  ? tripScope === 'single'
                    ? ' · Individual trip'
                    : ` · All trips (${reportSessions.length})`
                  : ''}
              </p>
              {canNativeShareFiles && (
                <span className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5]">
                  Direct save or Share
                </span>
              )}
            </div>

            <div className={`grid gap-2 ${showPdfButton && showCsvButton ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {showPdfButton && (
                <button
                  type="button"
                  disabled={!hasExportData || exportingAction !== null}
                  onClick={() => void handleFileAction('pdf', 'download')}
                  className="min-h-[44px] px-3 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap shadow-xs transition-colors"
                >
                  {exportingAction === 'download_pdf' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  {exportingAction === 'download_pdf' ? 'Downloading…' : 'Download PDF'}
                </button>
              )}
              {showCsvButton && (
                <button
                  type="button"
                  disabled={!hasExportData || exportingAction !== null}
                  onClick={() => void handleFileAction('csv', 'download')}
                  className="min-h-[44px] px-3 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap shadow-xs transition-colors"
                >
                  {exportingAction === 'download_csv' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="w-4 h-4" />
                  )}
                  {exportingAction === 'download_csv' ? 'Downloading…' : 'Download CSV'}
                </button>
              )}
            </div>

            {canNativeShareFiles && (
              <div className={`grid gap-2 ${showPdfButton && showCsvButton ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {showPdfButton && (
                  <button
                    type="button"
                    disabled={!hasExportData || exportingAction !== null}
                    onClick={() => void handleFileAction('pdf', 'share')}
                    className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#151C25] hover:bg-[#E7ECF2] dark:hover:bg-[#1B2430] text-[#0A5C48] dark:text-[#5FD1B6] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap transition-colors"
                  >
                    {exportingAction === 'share_pdf' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Share2 className="w-3.5 h-3.5" />
                    )}
                    {exportingAction === 'share_pdf' ? 'Sharing PDF…' : 'Share PDF'}
                  </button>
                )}
                {showCsvButton && (
                  <button
                    type="button"
                    disabled={!hasExportData || exportingAction !== null}
                    onClick={() => void handleFileAction('csv', 'share')}
                    className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#151C25] hover:bg-[#E7ECF2] dark:hover:bg-[#1B2430] text-[#0A5C48] dark:text-[#5FD1B6] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap transition-colors"
                  >
                    {exportingAction === 'share_csv' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Share2 className="w-3.5 h-3.5" />
                    )}
                    {exportingAction === 'share_csv' ? 'Sharing CSV…' : 'Share CSV'}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Preview */}
        {formattedText ? (
          <div className="relative">
            <pre className="min-h-[84px] max-h-[135px] overflow-y-auto rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3 text-xs font-mono leading-relaxed whitespace-pre-wrap text-[#111827] dark:text-[#E5EBF3] tabular-nums">
              {formattedText}
            </pre>
            {loadingSingleItems && (
              <span className="absolute top-3 right-3 inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5]">
                <Loader2 className="w-3 h-3 animate-spin" />
                Loading items…
              </span>
            )}
          </div>
        ) : (
          <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-6 text-center text-xs text-[#5B6472] dark:text-[#9CA7B5]">
            No items to share yet.
          </div>
        )}

        {/* Compact Recipient (Saved WhatsApp Contacts) */}
        {onAddContact && (
          <div className="space-y-2 pt-1 border-t border-[#111827]/7 dark:border-white/8">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5]">
                WhatsApp recipient
                {selectedContact && (
                  <span className="font-normal tabular-nums">
                    {' '}
                    · {formatWhatsAppPhoneDisplay(selectedContact.phone)}
                  </span>
                )}
              </p>
              <button
                type="button"
                onClick={() => {
                  setAddingContact((v) => !v);
                  setContactError(null);
                }}
                className="text-xs font-semibold text-[#0A5C48] dark:text-[#5FD1B6] inline-flex items-center gap-1 min-h-[32px] px-1.5 cursor-pointer whitespace-nowrap"
              >
                {addingContact ? <X className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                {addingContact ? 'Cancel' : 'Add contact'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedContactId('')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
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
                    className={`inline-flex items-center rounded-lg overflow-hidden transition-colors ${
                      active
                        ? 'bg-[#128C7E] text-white'
                        : 'bg-[#F4F6F9] dark:bg-[#0D1218] text-[#111827] dark:text-[#E5EBF3]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedContactId(c.id)}
                      className="min-h-[36px] pl-3 pr-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer"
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
                        className={`min-h-[36px] px-2 flex items-center justify-center cursor-pointer ${
                          active ? 'text-white/80 hover:text-white' : 'text-[#5B6472] hover:text-red-600'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {addingContact && (
              <form
                onSubmit={handleSaveContact}
                className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3 space-y-2"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Name (e.g. Kirana Shop)"
                    className="min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#128C7E]/40"
                  />
                  <input
                    type="tel"
                    inputMode="tel"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="10-digit mobile (+91)"
                    className="min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-sm font-medium tabular-nums focus:outline-none focus:ring-2 focus:ring-[#128C7E]/40"
                  />
                </div>
                {contactError && (
                  <p className="text-xs font-medium text-red-600 dark:text-red-300">{contactError}</p>
                )}
                <button
                  type="submit"
                  className="w-full min-h-[42px] px-4 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Save contact
                </button>
              </form>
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

        {/* Sticky Action Footer: WhatsApp, Copy, Share text */}
        <div className="shrink-0 px-5 pt-3 pb-4 border-t border-[#111827]/7 dark:border-white/8 bg-white dark:bg-[#151C25] space-y-2">
          <a
            href={formattedText ? whatsappUrl : undefined}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={!formattedText}
            onClick={(e) => {
              if (!formattedText) e.preventDefault();
            }}
            className={`w-full min-h-[46px] px-5 rounded-2xl bg-[#128C7E] hover:bg-[#0E7468] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-colors whitespace-nowrap ${
              formattedText ? 'cursor-pointer' : 'opacity-45 pointer-events-none'
            }`}
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            {selectedContact ? `Send to ${selectedContact.name} on WhatsApp` : 'Send on WhatsApp'}
          </a>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!formattedText}
              onClick={() => void handleCopy()}
              className="min-h-[44px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#1B2430] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
            >
              {copied ? <Check className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6]" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied!' : 'Copy text'}
            </button>
            <button
              type="button"
              disabled={!formattedText || !canNativeShare}
              onClick={() => void handleNativeShare()}
              className="min-h-[44px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#1B2430] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
            >
              <Share2 className="w-4 h-4" />
              Share text…
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(dialogContent, document.body) : dialogContent;
};
