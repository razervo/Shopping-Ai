import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Upload,
  X,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Plus,
  Trash2,
  ScanLine,
  FileText,
  HardDrive,
  Mic,
  Calculator,
  History,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Layers,
} from 'lucide-react';
import {
  BILL_STATUS_LABELS,
  GROCERY_CATEGORIES,
  STANDARD_UNITS,
  type Bill,
  type BillAuditEntry,
  type BillLineItem,
  type BillStatus,
  type ShoppingItem,
} from '../types';
import { scanBillWithAI, type SupportedScanMime } from '../lib/api';
import {
  compressReceiptImage,
  computeFileHash,
  getLocalReceiptImage,
  saveLocalReceiptImage,
} from '../lib/storage';
import { formatINR, todayISO } from '../lib/units';
import {
  buildOcrSnapshotJson,
  DEFAULT_BILL_TOLERANCE_RUPEES,
  detectPossibleDuplicateBill,
  validateBillMath,
} from '../lib/billMath';
import { isBillExcluded, validateBillForSave } from '../lib/validation';
import { buildBillCrossCheck, matchBillLineToItem } from '../lib/billCrossCheck';
import { expandGroceryShorthand, expandGroceryShorthandWithMeta } from '../lib/groceryShorthand';
import { ClearableNumberInput } from './ClearableNumberInput';
import { StatusBadge } from './StatusBadge';

export interface SaveBillPayload {
  sessionId: string;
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
  status: BillStatus;
  includedInActual?: boolean;
  duplicateOfBillId?: string;
  driveFileId?: string;
  driveWebViewLink?: string;
  driveFolderId?: string;
  imageHash: string;
  lineItems: BillLineItem[];
  notes: string;
  discrepancyFlag: boolean;
  mathStatus?: 'passed' | 'mismatch';
  mathDifference?: number;
  ocrSnapshotJson?: string;
  verificationHistory?: BillAuditEntry[];
  receiptFile?: { fileName: string; mimeType: string; fileSize: number };
  applyMatches: boolean;
  openCrossCheckAfterSave?: boolean;
}

interface BillScannerModalProps {
  open: boolean;
  onClose: () => void;
  sessionId: string;
  shoppingItems: ShoppingItem[];
  existingBills: Bill[];
  initialBill?: Bill | null;
  isOnline: boolean;
  driveConnected: boolean;
  driveTokenExpired: boolean;
  driveBusy?: boolean;
  onConnectDrive?: () => Promise<void>;
  onUploadToDrive?: (params: {
    blob: Blob;
    fileName: string;
    mimeType: string;
    sha256Hash: string;
  }) => Promise<{ fileId: string; webViewLink: string; folderId: string; deduplicated: boolean }>;
  onSaveBill: (payload: SaveBillPayload) => Promise<string>;
  onUpdateExistingBill?: (bill: Bill, patch: Partial<Bill>, applyMatches?: boolean) => Promise<void>;
  autoCollapseBillBasics?: boolean;
}

interface QueuedReceipt {
  id: string;
  fileName: string;
  previewUrl: string;
  rawBlob: Blob;
  isPdf: boolean;
  base64Data: string;
  mimeType: SupportedScanMime;
  fileSize: number;
  imageHash: string;
  ocrDone: boolean;
  ocrError?: string;
  saved: boolean;
  duplicateMessage?: string;
  duplicateBillId?: string;
}

const EDITABLE_BILL_STATUSES: BillStatus[] = [
  'pending_review',
  'needs_correction',
  'verified',
  'unverified',
  'duplicate',
  'excluded',
  'void',
];

export const BillScannerModal: React.FC<BillScannerModalProps> = ({
  open,
  onClose,
  sessionId,
  shoppingItems,
  existingBills,
  initialBill = null,
  isOnline,
  driveConnected,
  driveTokenExpired,
  driveBusy = false,
  onConnectDrive,
  onUploadToDrive,
  onSaveBill,
  onUpdateExistingBill,
  autoCollapseBillBasics = true,
}) => {
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const uploadRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<'upload' | 'review'>('upload');
  const [queue, setQueue] = useState<QueuedReceipt[]>([]);
  const [activeQueueIdx, setActiveQueueIdx] = useState(0);
  const [loadingFiles, setLoadingFiles] = useState(false);

  const [editingBill, setEditingBill] = useState<Bill | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [rawBlob, setRawBlob] = useState<Blob | null>(null);
  const [isPdf, setIsPdf] = useState(false);
  const [base64Data, setBase64Data] = useState<string>('');
  const [mimeType, setMimeType] = useState<SupportedScanMime>('image/jpeg');
  const [fileMeta, setFileMeta] = useState<{ fileName: string; mimeType: string; fileSize: number } | undefined>();
  const [imageHash, setImageHash] = useState<string>('');
  const [duplicateWarning, setDuplicateWarning] = useState<{ billId: string; message: string } | null>(null);

  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [driveStatusNote, setDriveStatusNote] = useState<string | null>(null);
  const [showAuditHistory, setShowAuditHistory] = useState(false);
  const [showExtraDetails, setShowExtraDetails] = useState(false);
  const [showBillBasics, setShowBillBasics] = useState(!autoCollapseBillBasics);
  const [expandedLineHints, setExpandedLineHints] = useState<Record<number, string>>({});
  const [expandedLineMore, setExpandedLineMore] = useState<Record<number, boolean>>({});

  const [shopName, setShopName] = useState('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayISO());
  const [subtotal, setSubtotal] = useState(0);
  const [tax, setTax] = useState(0);
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [discount, setDiscount] = useState(0);
  const [otherCharges, setOtherCharges] = useState(0);
  const [roundOff, setRoundOff] = useState(0);
  const [adjustments, setAdjustments] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  const [lineItems, setLineItems] = useState<BillLineItem[]>([]);
  const [notes, setNotes] = useState('');
  const [billStatus, setBillStatus] = useState<BillStatus>('pending_review');
  const [includedInActual, setIncludedInActual] = useState(true);
  const [applyMatches, setApplyMatches] = useState(true);
  const [uploadDriveChecked, setUploadDriveChecked] = useState(true);
  const [ocrSnapshotJson, setOcrSnapshotJson] = useState<string>('');
  const [auditHistory, setAuditHistory] = useState<BillAuditEntry[]>([]);

  const resetFormFields = () => {
    setWarnings([]);
    setDriveStatusNote(null);
    setError(null);
    setDuplicateWarning(null);
    setShopName('');
    setReceiptNumber('');
    setPurchaseDate(todayISO());
    setSubtotal(0);
    setTax(0);
    setTaxInclusive(false);
    setDiscount(0);
    setOtherCharges(0);
    setRoundOff(0);
    setAdjustments(0);
    setTotalAmount(0);
    setLineItems([]);
    setNotes('');
    setBillStatus('pending_review');
    setIncludedInActual(true);
    setApplyMatches(true);
    setOcrSnapshotJson('');
    setAuditHistory([]);
    setShowAuditHistory(false);
    setShowExtraDetails(false);
    setExpandedLineHints({});
    setExpandedLineMore({});
  };

  const resetAll = () => {
    setStep('upload');
    setQueue([]);
    setActiveQueueIdx(0);
    setEditingBill(null);
    setPreviewUrl('');
    setRawBlob(null);
    setIsPdf(false);
    setBase64Data('');
    setFileMeta(undefined);
    setImageHash('');
    setUploadDriveChecked(true);
    setVoiceListening(false);
    resetFormFields();
  };

  // Load existing bill when opened in edit/correction mode
  useEffect(() => {
    if (!open) return;
    if (initialBill) {
      setEditingBill(initialBill);
      setShopName(initialBill.shopName || '');
      setReceiptNumber(initialBill.receiptNumber || '');
      setPurchaseDate(initialBill.purchaseDate || todayISO());
      setSubtotal(initialBill.subtotal || 0);
      setTax(initialBill.tax || 0);
      setTaxInclusive(Boolean(initialBill.taxInclusive));
      setDiscount(initialBill.discount || 0);
      setOtherCharges(initialBill.otherCharges || 0);
      setRoundOff(initialBill.roundOff || 0);
      setAdjustments(initialBill.adjustments || 0);
      setTotalAmount(initialBill.totalAmount || 0);
      setLineItems(initialBill.lineItems || []);
      setNotes(initialBill.notes || '');
      setBillStatus(initialBill.status);
      setIncludedInActual(initialBill.includedInActual !== false);
      setImageHash(initialBill.imageHash || '');
      setOcrSnapshotJson(initialBill.ocrSnapshotJson || '');
      setAuditHistory(initialBill.verificationHistory || []);
      setApplyMatches(true);
      setWarnings([]);
      setError(null);
      setDuplicateWarning(null);
      setShowExtraDetails(
        Boolean(
          initialBill.taxInclusive ||
            (initialBill.tax || 0) > 0 ||
            (initialBill.discount || 0) > 0 ||
            (initialBill.otherCharges || 0) > 0 ||
            (initialBill.adjustments || 0) !== 0 ||
            Math.abs(initialBill.roundOff || 0) > 1,
        ),
      );
      setStep('review');
      if (initialBill.receiptId) {
        void getLocalReceiptImage(initialBill.receiptId).then((url) => {
          if (url) {
            setPreviewUrl(url);
            setIsPdf(url.startsWith('data:application/pdf'));
          }
        });
      }
    }
  }, [open, initialBill]);

  // Friendly tiered bill check (Indian retail rounding ±₹1 auto-passes, ₹1–₹10 soft warning, >₹10 check photo)
  const math = useMemo(
    () =>
      validateBillMath({
        lineItems,
        subtotal,
        tax,
        discount,
        otherCharges,
        roundOff,
        adjustments,
        taxInclusive,
        totalAmount,
        toleranceRupees: DEFAULT_BILL_TOLERANCE_RUPEES,
      }),
    [lineItems, subtotal, tax, discount, otherCharges, roundOff, adjustments, taxInclusive, totalAmount],
  );
  const varianceLevel = math.varianceLevel || (math.status === 'passed' ? 'match' : 'major');
  const mathPassed = math.status === 'passed';
  const isRoundingOnly = varianceLevel === 'rounding';
  const isMinorDiff = varianceLevel === 'minor';
  const isMajorError = varianceLevel === 'major';
  const canVerify = !isMajorError;

  // Live bill-to-trip cross-check preview (qty checks + additional purchases + multi-bill check)
  const crossCheckPreview = useMemo(
    () =>
      buildBillCrossCheck({
        bill: {
          id: editingBill?.id || '',
          shopName,
          lineItems,
        },
        tripItems: shoppingItems,
        otherSessionBills: existingBills.filter((b) => b.sessionId === sessionId),
      }),
    [editingBill?.id, shopName, lineItems, shoppingItems, existingBills, sessionId],
  );

  // Live duplicate detection (exact hash, invoice #, or shop+date+total)
  const liveDuplicate = useMemo(() => {
    if (duplicateWarning) return duplicateWarning;
    const hit = detectPossibleDuplicateBill(
      {
        id: editingBill?.id,
        imageHash,
        shopName,
        receiptNumber,
        purchaseDate,
        totalAmount,
      },
      existingBills,
    );
    return hit ? { billId: hit.bill.id, message: hit.message } : null;
  }, [duplicateWarning, editingBill?.id, imageHash, shopName, receiptNumber, purchaseDate, totalAmount, existingBills]);

  const appendAudit = (action: BillAuditEntry['action'], note: string): BillAuditEntry[] => {
    const entry: BillAuditEntry = {
      at: new Date().toISOString(),
      action,
      note: note.slice(0, 180),
    };
    return [...auditHistory.slice(-29), entry];
  };

  const applyQueueItemToStage = (q: QueuedReceipt) => {
    setPreviewUrl(q.previewUrl);
    setRawBlob(q.rawBlob);
    setIsPdf(q.isPdf);
    setBase64Data(q.base64Data);
    setMimeType(q.mimeType);
    setFileMeta({ fileName: q.fileName, mimeType: q.mimeType, fileSize: q.fileSize });
    setImageHash(q.imageHash);
    if (q.duplicateBillId && q.duplicateMessage) {
      setDuplicateWarning({ billId: q.duplicateBillId, message: q.duplicateMessage });
      setBillStatus('duplicate');
      setIncludedInActual(false);
    } else {
      setDuplicateWarning(null);
      setBillStatus('pending_review');
      setIncludedInActual(true);
    }
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    setDriveStatusNote(null);
    setLoadingFiles(true);
    try {
      const files = Array.from(fileList);
      const added: QueuedReceipt[] = [];
      for (const file of files) {
        const pdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
        if (pdf && file.size > 7 * 1024 * 1024) {
          setError(`Skipped ${file.name}: PDF bills must be smaller than 7 MB.`);
          continue;
        }
        const hash = await computeFileHash(file);
        const dup = detectPossibleDuplicateBill({ imageHash: hash }, existingBills);
        const qId = `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

        if (pdf) {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
            reader.readAsDataURL(file);
          });
          added.push({
            id: qId,
            fileName: file.name,
            previewUrl: dataUrl,
            rawBlob: file,
            isPdf: true,
            base64Data: dataUrl.split(',')[1] || dataUrl,
            mimeType: 'application/pdf',
            fileSize: file.size,
            imageHash: hash,
            ocrDone: false,
            saved: false,
            duplicateBillId: dup?.bill.id,
            duplicateMessage: dup?.message,
          });
        } else {
          const compressed = await compressReceiptImage(file);
          const resBlob = await fetch(compressed.dataUrl).then((r) => r.blob());
          added.push({
            id: qId,
            fileName: file.name,
            previewUrl: compressed.dataUrl,
            rawBlob: resBlob,
            isPdf: false,
            base64Data: compressed.base64,
            mimeType: compressed.mimeType,
            fileSize: resBlob.size,
            imageHash: hash,
            ocrDone: false,
            saved: false,
            duplicateBillId: dup?.bill.id,
            duplicateMessage: dup?.message,
          });
        }
      }

      if (added.length > 0) {
        setQueue((prev) => {
          const next = [...prev, ...added];
          if (prev.length === 0) {
            setActiveQueueIdx(0);
            applyQueueItemToStage(added[0]);
          }
          return next;
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load receipt file(s).');
    } finally {
      setLoadingFiles(false);
      if (cameraRef.current) cameraRef.current.value = '';
      if (uploadRef.current) uploadRef.current.value = '';
    }
  };

  const handleVoiceBillEntry = () => {
    setError(null);
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onstart: (() => void) | null;
        onend: (() => void) | null;
        onerror: ((e: { error?: string }) => void) | null;
        onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onstart: (() => void) | null;
        onend: (() => void) | null;
        onerror: ((e: { error?: string }) => void) | null;
        onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        start: () => void;
      };
    };
    const SpeechCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setError('Voice input is not supported in this browser. Capture a photo, upload, or enter manually.');
      return;
    }
    try {
      const rec = new SpeechCtor();
      rec.lang = 'en-IN';
      rec.continuous = false;
      rec.interimResults = false;
      rec.onstart = () => setVoiceListening(true);
      rec.onend = () => setVoiceListening(false);
      rec.onerror = (ev) => {
        setVoiceListening(false);
        setError(
          ev.error === 'not-allowed'
            ? 'Microphone permission denied. Enable mic access in browser settings.'
            : 'Voice capture failed. Try again or enter manually.',
        );
      };
      rec.onresult = (event) => {
        const transcript = String(event.results?.[0]?.[0]?.transcript || '').trim();
        if (!transcript) return;
        const match = transcript.match(
          /(?:rupees?|rs\.?|₹|inr)\s*(\d+(?:,\d+)*(?:\.\d{1,2})?)|(\d+(?:,\d+)*(?:\.\d{1,2})?)\s*(?:rupees?|rs\.?|₹|inr)/i,
        );
        const rawAmt = match ? (match[1] || match[2] || '').replace(/,/g, '') : '';
        const parsedAmt = rawAmt ? Number(rawAmt) : 0;
        const shop = match ? transcript.replace(match[0], '').replace(/\s+/g, ' ').trim() : transcript;
        setShopName(shop || 'Kirana / Local Shop');
        if (Number.isFinite(parsedAmt) && parsedAmt > 0) {
          setTotalAmount(parsedAmt);
          setSubtotal(parsedAmt);
        }
        setBillStatus('pending_review');
        setAuditHistory([
          {
            at: new Date().toISOString(),
            action: 'manual_entry',
            note: `Voice entry: "${transcript.slice(0, 120)}"`,
          },
        ]);
        setWarnings([
          'Captured from voice. Review the shop name, items, and exact ₹ total before verifying.',
        ]);
        setStep('review');
      };
      rec.start();
    } catch {
      setVoiceListening(false);
      setError('Could not start voice capture.');
    }
  };

  const handleRunOCR = async (target?: QueuedReceipt) => {
    const qItem = target || queue[activeQueueIdx];
    const b64 = qItem?.base64Data || base64Data;
    const mime = qItem?.mimeType || mimeType;
    if (!b64) {
      setError('Select or capture at least one bill image or PDF first.');
      return;
    }
    if (!isOnline) {
      setError('Bill OCR requires internet. You can enter the bill manually below.');
      return;
    }
    if (qItem) applyQueueItemToStage(qItem);
    setScanning(true);
    setError(null);
    try {
      const res = await scanBillWithAI(b64, mime);
      const resolvedShopName = (res.shopName || '').trim() || shopName.trim();
      const resolvedTotalAmount =
        res.totalAmount && res.totalAmount > 0 ? res.totalAmount : totalAmount > 0 ? totalAmount : 0;
      setShopName(resolvedShopName);
      setReceiptNumber(res.receiptNumber || '');
      setPurchaseDate(res.purchaseDate || todayISO());
      setSubtotal(res.subtotal || 0);
      setTax(res.tax || 0);
      setTaxInclusive(Boolean(res.taxInclusive));
      setDiscount(res.discount || 0);
      setOtherCharges(res.otherCharges || 0);
      setRoundOff(res.roundOff || 0);
      setAdjustments(res.adjustments || 0);
      setTotalAmount(resolvedTotalAmount); // Keep user-entered total if OCR returned 0
      setWarnings(res.warnings || []);

      const pendingIds = new Set(shoppingItems.filter((si) => si.status === 'pending').map((si) => si.id));
      const hints: Record<number, string> = {};
      const mappedItems: BillLineItem[] = (res.lineItems || []).map((li, i) => {
        const exp = expandGroceryShorthandWithMeta(li.name || '');
        if (exp.wasExpanded) {
          hints[i] = exp.original;
        }
        const normalizedLine = { ...li, name: exp.expanded || li.name };
        const hit = matchBillLineToItem(normalizedLine, shoppingItems, pendingIds);
        return { ...normalizedLine, matchedItemId: hit.item?.id || '' };
      });
      setExpandedLineHints(hints);
      setExpandedLineMore({});
      setLineItems(mappedItems);

      // Save immutable OCR snapshot for audit trail
      const snap = buildOcrSnapshotJson({
        shopName: res.shopName || '',
        receiptNumber: res.receiptNumber || '',
        purchaseDate: res.purchaseDate || todayISO(),
        subtotal: res.subtotal || 0,
        tax: res.tax || 0,
        discount: res.discount || 0,
        otherCharges: res.otherCharges || 0,
        roundOff: res.roundOff || 0,
        adjustments: res.adjustments || 0,
        taxInclusive: Boolean(res.taxInclusive),
        totalAmount: res.totalAmount || 0,
        lineCount: mappedItems.length,
        warnings: res.warnings,
        capturedAt: new Date().toISOString(),
      });
      setOcrSnapshotJson(snap);

      const mathCheck = validateBillMath({
        lineItems: mappedItems,
        subtotal: res.subtotal || 0,
        tax: res.tax || 0,
        discount: res.discount || 0,
        otherCharges: res.otherCharges || 0,
        roundOff: res.roundOff || 0,
        adjustments: res.adjustments || 0,
        taxInclusive: Boolean(res.taxInclusive),
        totalAmount: res.totalAmount || 0,
        toleranceRupees: DEFAULT_BILL_TOLERANCE_RUPEES,
      });

      setShowExtraDetails(
        Boolean(
          res.taxInclusive ||
            (res.tax || 0) > 0 ||
            (res.discount || 0) > 0 ||
            (res.otherCharges || 0) > 0 ||
            (res.adjustments || 0) !== 0 ||
            Math.abs(res.roundOff || 0) > 1,
        ),
      );

      const dupFound = qItem?.duplicateBillId
        ? { billId: qItem.duplicateBillId, message: qItem.duplicateMessage || 'Duplicate receipt detected.' }
        : (() => {
            const hit = detectPossibleDuplicateBill(
              {
                imageHash: qItem?.imageHash || imageHash,
                shopName: res.shopName,
                receiptNumber: res.receiptNumber,
                purchaseDate: res.purchaseDate,
                totalAmount: res.totalAmount,
              },
              existingBills,
            );
            return hit ? { billId: hit.bill.id, message: hit.message } : null;
          })();
      setDuplicateWarning(dupFound);

      if (dupFound) {
        setBillStatus('duplicate');
        setIncludedInActual(false);
      } else if (mathCheck.varianceLevel === 'major') {
        setBillStatus('needs_correction');
        setIncludedInActual(true);
      } else {
        setBillStatus('pending_review');
        setIncludedInActual(true);
      }

      setAuditHistory([
        {
          at: new Date().toISOString(),
          action: 'ocr_extracted',
          note:
            mathCheck.status === 'passed'
              ? `Scanned ${mappedItems.length} items, ₹${(res.totalAmount || 0).toFixed(2)} — ${mathCheck.varianceLevel === 'rounding' ? `Bill OK (includes ${mathCheck.difference > 0 ? '+' : ''}₹${mathCheck.difference.toFixed(2)} rounding)` : 'Bill OK'}`
              : mathCheck.varianceLevel === 'minor'
              ? `Scanned ${mappedItems.length} items, ₹${(res.totalAmount || 0).toFixed(2)} — Small difference (${mathCheck.difference > 0 ? '+' : ''}₹${mathCheck.difference.toFixed(2)})`
              : `Scanned ${mappedItems.length} items, ₹${(res.totalAmount || 0).toFixed(2)} — Check total (${mathCheck.difference > 0 ? '+' : ''}₹${mathCheck.difference.toFixed(2)})`,
        },
      ]);

      if (qItem) {
        setQueue((prev) => prev.map((it) => (it.id === qItem.id ? { ...it, ocrDone: true } : it)));
      }
      setStep('review');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'OCR extraction failed. Try manual entry.';
      setError(msg);
      if (qItem) {
        setQueue((prev) => prev.map((it) => (it.id === qItem.id ? { ...it, ocrError: msg } : it)));
      }
    } finally {
      setScanning(false);
    }
  };

  const handleManualEntry = () => {
    setError(null);
    setWarnings([]);
    setAuditHistory([
      {
        at: new Date().toISOString(),
        action: 'manual_entry',
        note: 'Entered bill manually',
      },
    ]);
    setLineItems([
      {
        name: '',
        quantity: 1,
        unit: 'kg',
        unitPrice: 0,
        itemDiscount: 0,
        totalPrice: 0,
        category: 'Grocery & Staples',
        matchedItemId: '',
      },
    ]);
    setStep('review');
  };

  const updateLine = (idx: number, patch: Partial<BillLineItem>) => {
    setLineItems((prev) =>
      prev.map((li, i) => {
        if (i !== idx) return li;
        const next = { ...li, ...patch };
        if (
          patch.quantity !== undefined ||
          patch.unitPrice !== undefined ||
          patch.itemDiscount !== undefined
        ) {
          const gross = (Number(next.quantity) || 0) * (Number(next.unitPrice) || 0);
          const disc = Number(next.itemDiscount) || 0;
          next.totalPrice = Math.max(0, Number((gross - disc).toFixed(2)));
        }
        return next;
      }),
    );
  };

  const handleSave = async (overrideStatus?: BillStatus) => {
    setError(null);
    const requestedStatus = overrideStatus || billStatus;
    const isExclStatus =
      requestedStatus === 'duplicate' || requestedStatus === 'void' || requestedStatus === 'excluded';

    // Only block verifying on major mismatches (>₹10, missing total, or decimal shift).
    // Small shop rounding (≤₹1) and minor differences (₹1–₹10) can be saved smoothly.
    if (requestedStatus === 'verified' && isMajorError) {
      setError(
        `Big difference in total (${math.difference > 0 ? '+' : ''}₹${math.difference.toFixed(2)}). Check the total paid against the receipt photo, or tap Save for review.`,
      );
      return;
    }

    const finalStatus: BillStatus =
      !isExclStatus && isMajorError && requestedStatus === 'pending_review'
        ? 'needs_correction'
        : requestedStatus;

    const cleanItems = lineItems
      .filter((li) => li.name.trim().length > 0)
      .map((li) => ({ ...li, name: expandGroceryShorthand(li.name.trim()) }));
    const validation = validateBillForSave({
      shopName,
      purchaseDate,
      totalAmount,
      lineCount: cleanItems.length,
      status: finalStatus,
      hasDiscrepancy: isMajorError,
      varianceLevel,
      mathDifference: math.difference,
    });
    if (!validation.valid) {
      setError(
        validation.errors.shopName ||
          validation.errors.purchaseDate ||
          validation.errors.totalAmount ||
          'Check the required bill fields before saving.',
      );
      return;
    }

    const signedDiff = `${math.difference > 0 ? '+' : ''}₹${math.difference.toFixed(2)}`;
    const nextHistory = appendAudit(
      finalStatus === 'verified'
        ? 'verified'
        : finalStatus === 'excluded'
        ? 'excluded'
        : finalStatus === 'duplicate'
        ? 'marked_duplicate'
        : 'corrected',
      finalStatus === 'verified'
        ? isRoundingOnly
          ? `Verified ₹${totalAmount.toFixed(2)} (includes ${signedDiff} shop rounding)`
          : isMinorDiff
          ? `Verified ₹${totalAmount.toFixed(2)} (small diff ${signedDiff} accepted)`
          : `Verified ₹${totalAmount.toFixed(2)} — Total OK`
        : finalStatus === 'excluded'
        ? 'Explicitly excluded from trip total'
        : finalStatus === 'duplicate'
        ? 'Marked duplicate and excluded'
        : `Saved as ${BILL_STATUS_LABELS[finalStatus]} (diff ${signedDiff})`,
    );

    const effectiveInclude = isExclStatus ? false : includedInActual;

    setSaving(true);
    setDriveStatusNote(null);
    try {
      // Edit / correction mode for an already-saved bill
      if (editingBill && onUpdateExistingBill) {
        await onUpdateExistingBill(
          editingBill,
          {
            shopName: shopName.trim() || 'Local Store',
            receiptNumber: receiptNumber.trim(),
            purchaseDate: purchaseDate || todayISO(),
            subtotal: subtotal || math.lineTotalSum,
            tax,
            taxInclusive,
            discount,
            otherCharges,
            roundOff,
            adjustments,
            totalAmount,
            itemsSum: math.lineTotalSum,
            lineItems: cleanItems,
            notes,
            status: finalStatus,
            includedInActual: effectiveInclude,
            discrepancyFlag: isMajorError,
            mathStatus: math.status,
            mathDifference: math.difference,
            ocrSnapshotJson: ocrSnapshotJson || editingBill.ocrSnapshotJson || '',
            verificationHistory: nextHistory,
          },
          effectiveInclude && applyMatches,
        );
        resetAll();
        onClose();
        return;
      }

      // New bill save (with optional Google Drive backup inside Shopping Hisab folder)
      let driveFileId = '';
      let driveWebViewLink = '';
      let driveFolderId = '';

      if (rawBlob && fileMeta && uploadDriveChecked && driveConnected && !driveTokenExpired && onUploadToDrive && isOnline) {
        try {
          setDriveStatusNote('Uploading receipt to your personal Google Drive…');
          const uploaded = await onUploadToDrive({
            blob: rawBlob,
            fileName: fileMeta.fileName,
            mimeType: fileMeta.mimeType,
            sha256Hash: imageHash || `${Date.now()}`,
          });
          driveFileId = uploaded.fileId;
          driveWebViewLink = uploaded.webViewLink;
          driveFolderId = uploaded.folderId;
        } catch (driveErr) {
          setDriveStatusNote(
            driveErr instanceof Error
              ? `Saved locally — Drive upload skipped: ${driveErr.message}`
              : 'Saved locally — Drive upload failed.',
          );
        }
      }

      const receiptId = await onSaveBill({
        sessionId,
        shopName: shopName.trim() || 'Local Store',
        receiptNumber: receiptNumber.trim(),
        purchaseDate: purchaseDate || todayISO(),
        subtotal: subtotal || math.lineTotalSum,
        tax,
        taxInclusive,
        discount,
        otherCharges,
        roundOff,
        adjustments,
        totalAmount,
        status: finalStatus,
        includedInActual: effectiveInclude,
        duplicateOfBillId: liveDuplicate?.billId || '',
        driveFileId,
        driveWebViewLink,
        driveFolderId,
        imageHash,
        lineItems: cleanItems,
        notes,
        discrepancyFlag: isMajorError,
        mathStatus: math.status,
        mathDifference: math.difference,
        ocrSnapshotJson,
        verificationHistory: nextHistory,
        receiptFile: fileMeta,
        applyMatches: effectiveInclude && applyMatches,
        openCrossCheckAfterSave: effectiveInclude && applyMatches && cleanItems.length > 0,
      });

      if (receiptId && previewUrl) {
        await saveLocalReceiptImage(receiptId, previewUrl);
      }

      // Advance to the next queued receipt if multiple receipts were uploaded together
      const updatedQueue = queue.map((q, i) => (i === activeQueueIdx ? { ...q, saved: true } : q));
      const nextUnsavedIdx = updatedQueue.findIndex((q) => !q.saved);
      if (nextUnsavedIdx >= 0) {
        setQueue(updatedQueue);
        setActiveQueueIdx(nextUnsavedIdx);
        resetFormFields();
        applyQueueItemToStage(updatedQueue[nextUnsavedIdx]);
        setStep('upload');
      } else {
        resetAll();
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save bill.');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  const remainingInQueue = queue.filter((q) => !q.saved).length;
  const parsedSnapshot = (() => {
    if (!ocrSnapshotJson) return null;
    try {
      return JSON.parse(ocrSnapshotJson) as Record<string, unknown>;
    } catch {
      return null;
    }
  })();

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editingBill ? 'Review and correct bill' : 'Scan grocery bills'}
        className="w-full sm:max-w-3xl bg-[#FAF6F0] dark:bg-[#151E1B] rounded-t-3xl sm:rounded-3xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden"
      >
        <div className="sm:hidden w-10 h-1.5 bg-[#1A2421]/15 dark:bg-white/20 rounded-full mx-auto mt-3 shrink-0" />

        {/* Header */}
        <div className="px-5 py-4 flex items-center justify-between border-b border-[#1A2421]/8 dark:border-white/10 shrink-0">
          <div>
            <h2 className="text-lg font-bold text-[#1A2421] dark:text-[#F4F1EA]">
              {editingBill
                ? `Review & correct bill`
                : step === 'upload'
                ? 'Add grocery bills (single or multiple)'
                : `Review & verify bill${queue.length > 1 ? ` (${activeQueueIdx + 1}/${queue.length})` : ''}`}
            </h2>
            <p className="text-xs text-[#5C6B66] dark:text-[#A3B3AE]">
              {step === 'upload'
                ? 'Upload multiple images/PDFs or capture repeatedly. Each receipt is checked separately.'
                : 'Confirm shop name & total ₹ paid. Small shop rounding (±₹1) is accepted automatically.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              resetAll();
              onClose();
            }}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[#5C6B66] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Multi-receipt queue strip */}
        {!editingBill && queue.length > 0 && (
          <div className="px-5 py-2.5 bg-white dark:bg-[#192320] border-b border-[#1A2421]/8 dark:border-white/10 flex items-center gap-2 overflow-x-auto shrink-0">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#5C6B66] shrink-0">
              <Layers className="w-3.5 h-3.5" />
              {queue.filter((q) => q.saved).length}/{queue.length} saved
            </span>
            {queue.map((q, idx) => (
              <button
                key={q.id}
                type="button"
                disabled={q.saved}
                onClick={() => {
                  setActiveQueueIdx(idx);
                  applyQueueItemToStage(q);
                  if (step === 'review' && !q.ocrDone) setStep('upload');
                }}
                className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer border ${
                  q.saved
                    ? 'bg-[#0A5C48]/10 text-[#0A5C48] border-[#0A5C48]/20 opacity-80'
                    : idx === activeQueueIdx
                    ? 'bg-[#0F5C4C] text-white border-[#0F5C4C]'
                    : 'bg-[#FAF6F0] dark:bg-[#24322E] text-[#1A2421] dark:text-[#F4F1EA] border-transparent'
                }`}
              >
                {q.saved ? '✓ ' : q.duplicateBillId ? '⚠ ' : ''}
                {idx + 1}. {q.fileName.length > 16 ? `${q.fileName.slice(0, 14)}…` : q.fileName}
              </button>
            ))}
          </div>
        )}

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {step === 'upload' ? (
            <>
              <input
                ref={cameraRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                className="hidden"
                onChange={(e) => void handleFilesSelected(e.target.files)}
              />
              <input
                ref={uploadRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                multiple
                className="hidden"
                onChange={(e) => void handleFilesSelected(e.target.files)}
              />

              {/* Collapsible Shop Name & Total Bill bar — compact by default, one tap to edit */}
              <div className="rounded-2xl bg-white dark:bg-[#1E2A26] border border-sky-200/80 dark:border-sky-800/40 overflow-hidden shadow-xs">
                <button
                  type="button"
                  onClick={() => setShowBillBasics((v) => !v)}
                  aria-expanded={showBillBasics}
                  className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-sky-50/50 dark:hover:bg-sky-950/20 transition-colors"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="text-xs font-extrabold text-[#1A2421] dark:text-[#F4F1EA] shrink-0">
                      1. Bill basics
                    </span>
                    <span className="text-[11px] text-[#5C6B66] dark:text-[#A3B3AE] truncate">
                      {shopName || totalAmount > 0
                        ? `${shopName || 'Shop'}${totalAmount > 0 ? ` · ${formatINR(totalAmount)}` : ''}`
                        : 'Auto-filled if printed on bill'}
                    </span>
                  </div>
                  <span className="shrink-0 w-7 h-7 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 flex items-center justify-center">
                    {showBillBasics ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </span>
                </button>
                {showBillBasics && (
                  <div className="px-4 pb-4 pt-1 border-t border-sky-100 dark:border-sky-900/30 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="add-bill-shop-name"
                        className="block text-[11px] font-bold text-[#5C6B66] dark:text-[#A3B3AE] mb-1"
                      >
                        Shop name
                      </label>
                      <input
                        id="add-bill-shop-name"
                        type="text"
                        value={shopName}
                        onChange={(e) => setShopName(e.target.value)}
                        placeholder="e.g. DMart / Gupta Kirana"
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm font-semibold border border-[#1A2421]/10 dark:border-white/15 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="add-bill-total"
                        className="block text-[11px] font-bold text-[#5C6B66] dark:text-[#A3B3AE] mb-1"
                      >
                        Total bill (₹)
                      </label>
                      <ClearableNumberInput
                        id="add-bill-total"
                        value={totalAmount}
                        onValueChange={setTotalAmount}
                        placeholder="e.g. 845"
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-base font-extrabold tabular-nums border border-[#1A2421]/10 dark:border-white/15 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                      />
                    </div>
                  </div>
                )}
              </div>

              {previewUrl ? (
                <div className="space-y-3">
                  <div className="relative rounded-2xl overflow-hidden bg-white dark:bg-[#111917] border border-[#1A2421]/10 dark:border-white/10">
                    {isPdf ? (
                      <div className="py-10 px-6 text-center space-y-2">
                        <FileText className="w-11 h-11 text-[#0F5C4C] dark:text-[#5FD1B6] mx-auto" />
                        <p className="text-sm font-bold text-[#1A2421] dark:text-[#F4F1EA]">
                          {fileMeta?.fileName || 'Receipt PDF'}
                        </p>
                        <p className="text-xs text-[#5C6B66]">
                          {fileMeta ? `${(fileMeta.fileSize / 1024).toFixed(0)} KB · Ready for OCR` : 'Ready'}
                        </p>
                      </div>
                    ) : (
                      <img
                        src={previewUrl}
                        alt="Selected receipt preview"
                        className="w-full max-h-[280px] object-contain mx-auto"
                      />
                    )}
                    <div className="absolute top-3 right-3 flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => cameraRef.current?.click()}
                        className="min-h-[34px] px-2.5 rounded-xl bg-black/70 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        + Photo
                      </button>
                      <button
                        type="button"
                        onClick={() => uploadRef.current?.click()}
                        className="min-h-[34px] px-2.5 rounded-xl bg-black/70 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        + Files
                      </button>
                    </div>
                  </div>

                  {queue.length > 1 && (
                    <div className="flex items-center justify-between text-xs text-[#5C6B66]">
                      <button
                        type="button"
                        disabled={activeQueueIdx <= 0}
                        onClick={() => {
                          const prevIdx = Math.max(0, activeQueueIdx - 1);
                          setActiveQueueIdx(prevIdx);
                          applyQueueItemToStage(queue[prevIdx]);
                        }}
                        className="inline-flex items-center gap-1 font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" /> Prev receipt
                      </button>
                      <span className="font-semibold tabular-nums">
                        {remainingInQueue} receipt{remainingInQueue === 1 ? '' : 's'} remaining
                      </span>
                      <button
                        type="button"
                        disabled={activeQueueIdx >= queue.length - 1}
                        onClick={() => {
                          const nextIdx = Math.min(queue.length - 1, activeQueueIdx + 1);
                          setActiveQueueIdx(nextIdx);
                          applyQueueItemToStage(queue[nextIdx]);
                        }}
                        className="inline-flex items-center gap-1 font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        Next receipt <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-3xl border-2 border-dashed border-[#0F5C4C]/30 bg-white dark:bg-[#1E2A26] p-7 text-center">
                  <div className="w-14 h-14 rounded-2xl bg-[#0F5C4C]/10 text-[#0F5C4C] dark:text-[#5FD1B6] flex items-center justify-center mx-auto mb-3">
                    {loadingFiles ? <Loader2 className="w-7 h-7 animate-spin" /> : <ScanLine className="w-7 h-7" />}
                  </div>
                  <h3 className="text-base font-bold text-[#1A2421] dark:text-[#F4F1EA] mb-1">
                    Capture or upload one or more receipts
                  </h3>
                  <p className="text-xs text-[#5C6B66] dark:text-[#A3B3AE] max-w-sm mx-auto mb-5">
                    Select multiple images or PDF e-invoices at once, or capture bills from multiple shops one by one.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
                    <button
                      type="button"
                      onClick={() => cameraRef.current?.click()}
                      className="min-h-[48px] px-5 rounded-xl bg-[#0F5C4C] hover:bg-[#0B463A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      Take photo
                    </button>
                    <button
                      type="button"
                      onClick={() => uploadRef.current?.click()}
                      className="min-h-[48px] px-5 rounded-xl bg-[#FAF6F0] dark:bg-[#24322E] text-[#1A2421] dark:text-[#F4F1EA] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      Upload images / PDFs
                    </button>
                  </div>
                </div>
              )}

              {liveDuplicate && (
                <div className="flex items-start gap-2.5 rounded-2xl bg-[#D95D1A]/12 text-[#9B3E0E] dark:text-[#FFB48C] p-3.5 text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{liveDuplicate.message} It defaults to <strong>Duplicate</strong> and is excluded from trip totals.</span>
                </div>
              )}

              <div className="rounded-2xl bg-white dark:bg-[#1E2A26] px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3 border border-[#1A2421]/8 dark:border-white/10">
                <div className="flex items-start gap-2.5 flex-1 min-w-[200px]">
                  <HardDrive className="w-4 h-4 shrink-0 mt-0.5 text-[#0F5C4C] dark:text-[#5FD1B6]" />
                  {driveConnected && !driveTokenExpired ? (
                    <label className="flex items-start gap-2 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={uploadDriveChecked}
                        onChange={(e) => setUploadDriveChecked(e.target.checked)}
                        className="mt-0.5 accent-[#0F5C4C]"
                      />
                      <span>
                        Save each receipt privately inside your connected <strong>Google Drive → Shopping Hisab</strong> folder.
                      </span>
                    </label>
                  ) : (
                    <span className="text-[#5C6B66] dark:text-[#A3B3AE]">
                      Connect your Google Drive to save this bill privately in your own account.
                    </span>
                  )}
                </div>
                {(!driveConnected || driveTokenExpired) && onConnectDrive && (
                  <button
                    type="button"
                    onClick={() => void onConnectDrive()}
                    disabled={driveBusy || !isOnline}
                    className="min-h-[38px] px-3.5 rounded-xl bg-[#0F5C4C] hover:bg-[#0B463A] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    {driveBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <HardDrive className="w-3.5 h-3.5" />}
                    Connect Google Drive
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-4">
              {/* Compact receipt image reference when reviewing */}
              {previewUrl && !isPdf && (
                <details className="rounded-2xl bg-white dark:bg-[#1E2A26] border border-[#1A2421]/10 dark:border-white/10 p-3">
                  <summary className="text-xs font-bold text-[#0F5C4C] dark:text-[#5FD1B6] cursor-pointer">
                    View original receipt photo
                  </summary>
                  <img
                    src={previewUrl}
                    alt="Original receipt"
                    className="mt-2.5 w-full max-h-[260px] object-contain rounded-xl bg-[#FAF6F0] dark:bg-[#111917]"
                  />
                </details>
              )}

              {/* Calm Tiered Check Card */}
              <div
                role="status"
                className={`rounded-2xl p-4 border space-y-2.5 ${
                  mathPassed
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950 dark:bg-emerald-500/15 dark:border-emerald-400/35 dark:text-emerald-100'
                    : isMinorDiff
                    ? 'bg-amber-50 border-amber-300 text-amber-950 dark:bg-amber-500/15 dark:border-amber-400/35 dark:text-amber-100'
                    : 'bg-red-50 border-red-300 text-red-950 dark:bg-red-500/15 dark:border-red-400/35 dark:text-red-100'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {mathPassed ? (
                    <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-300" />
                  ) : isMinorDiff ? (
                    <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" />
                  ) : (
                    <Calculator className="w-5 h-5 shrink-0 mt-0.5 text-red-700 dark:text-red-300" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold">
                      {mathPassed
                        ? 'Looks good! Ready to save'
                        : isMinorDiff
                        ? `Small difference: ${math.difference > 0 ? '+' : ''}₹${math.difference.toFixed(2)} — quick check`
                        : `Big difference: ${math.difference > 0 ? '+' : ''}₹${math.difference.toFixed(2)} — please check`}
                    </p>
                    <p className="text-xs opacity-90 tabular-nums mt-0.5">
                      {mathPassed ? (
                        isRoundingOnly ? (
                          <>
                            Total paid <strong>{formatINR(math.printedPayable, true)}</strong> · includes{' '}
                            {math.difference > 0 ? '+' : '-'}₹{Math.abs(math.difference).toFixed(2)} normal shop rounding.
                          </>
                        ) : (
                          <>
                            Items and total paid both equal <strong>{formatINR(math.printedPayable, true)}</strong>.
                          </>
                        )
                      ) : (
                        <>
                          Items come to <strong>{formatINR(math.calculatedPayable, true)}</strong> · Bill total:{' '}
                          <strong>{formatINR(math.printedPayable, true)}</strong>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                {/* One-tap quick fixes for minor differences */}
                {isMinorDiff && math.printedPayable > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setRoundOff(Number((roundOff + math.difference).toFixed(2)))}
                      className="min-h-[36px] px-3 rounded-xl bg-amber-900 text-white dark:bg-amber-300 dark:text-amber-950 text-xs font-bold cursor-pointer"
                    >
                      Keep {formatINR(math.printedPayable, true)} total
                    </button>
                    {math.calculatedPayable > 0 && (
                      <button
                        type="button"
                        onClick={() => setTotalAmount(Number(math.calculatedPayable.toFixed(2)))}
                        className="min-h-[36px] px-3 rounded-xl bg-white/80 dark:bg-black/25 border border-current/20 text-xs font-semibold cursor-pointer"
                      >
                        Use items sum {formatINR(math.calculatedPayable, true)}
                      </button>
                    )}
                  </div>
                )}

                {/* Helpful actions for major mismatches */}
                {isMajorError && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {math.calculatedPayable > 0 && (
                      <button
                        type="button"
                        onClick={() => setTotalAmount(Number(math.calculatedPayable.toFixed(2)))}
                        className="min-h-[36px] px-3 rounded-xl bg-white/85 dark:bg-black/25 border border-current/20 text-xs font-bold cursor-pointer"
                      >
                        Use items sum {formatINR(math.calculatedPayable, true)}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowExtraDetails(true)}
                      className="min-h-[36px] px-3 rounded-xl bg-white/85 dark:bg-black/25 border border-current/20 text-xs font-semibold cursor-pointer"
                    >
                      Add tax / discount / bag charge
                    </button>
                  </div>
                )}

                {math.issues.length > 0 && (!mathPassed || math.issues.some((i) => i.code !== 'SUBTOTAL_MISMATCH')) && (
                  <ul className="space-y-1 pt-1.5 border-t border-current/15 text-xs">
                    {math.issues.map((iss, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{iss.message}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {liveDuplicate && (
                <div className="flex items-start gap-2 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{liveDuplicate.message}</span>
                </div>
              )}

              {warnings.length > 0 && (
                <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 space-y-1">
                  {warnings.map((w, i) => (
                    <p key={i} className="text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      {w}
                    </p>
                  ))}
                </div>
              )}

              {/* Step 1 Card: Bill Details */}
              <section className="rounded-2xl bg-white dark:bg-[#1E2A26] border border-[#1A2421]/10 dark:border-white/10 p-4 space-y-3">
                <p className="text-xs font-extrabold text-[#0A5C48] dark:text-[#5FD1B6]">
                  1. Bill details
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="review-shop-name"
                      className="block text-[11px] font-bold text-[#5C6B66] dark:text-[#A3B3AE] mb-1"
                    >
                      Shop name <span className="text-[#D95D1A]">*</span>
                    </label>
                    <input
                      id="review-shop-name"
                      type="text"
                      value={shopName}
                      onChange={(e) => setShopName(e.target.value)}
                      placeholder="e.g. DMart / Gupta Kirana"
                      className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm font-semibold border border-[#1A2421]/12 dark:border-white/15 focus:outline-none focus:ring-2 focus:ring-[#0A5C48]/40"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="review-total-paid"
                      className="block text-[11px] font-bold text-[#5C6B66] dark:text-[#A3B3AE] mb-1"
                    >
                      Total paid (₹) <span className="text-[#D95D1A]">*</span>
                    </label>
                    <ClearableNumberInput
                      id="review-total-paid"
                      value={totalAmount}
                      onValueChange={setTotalAmount}
                      placeholder="0.00"
                      className={`w-full min-h-[46px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-base font-extrabold tabular-nums border focus:outline-none focus:ring-2 focus:ring-[#0A5C48]/40 ${
                        mathPassed
                          ? 'border-[#0A5C48]/50'
                          : isMinorDiff
                          ? 'border-amber-400'
                          : 'border-[#D95D1A]'
                      }`}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="review-date"
                      className="block text-[11px] font-bold text-[#5C6B66] dark:text-[#A3B3AE] mb-1"
                    >
                      Date <span className="text-[#D95D1A]">*</span>
                    </label>
                    <input
                      id="review-date"
                      type="date"
                      value={purchaseDate}
                      onChange={(e) => setPurchaseDate(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm border border-[#1A2421]/12 dark:border-white/15"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="review-receipt-no"
                      className="block text-[11px] font-bold text-[#5C6B66] dark:text-[#A3B3AE] mb-1"
                    >
                      Receipt no. (optional)
                    </label>
                    <input
                      id="review-receipt-no"
                      type="text"
                      value={receiptNumber}
                      onChange={(e) => setReceiptNumber(e.target.value)}
                      placeholder="Optional"
                      className="w-full min-h-[42px] px-3 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm border border-[#1A2421]/12 dark:border-white/15"
                    />
                  </div>
                </div>
              </section>

              {/* Live cross-check summary banner (quantities + additional purchases) */}
              {lineItems.length > 0 && shoppingItems.length > 0 && (
                <div
                  className={`rounded-2xl p-3.5 border text-xs space-y-1.5 ${
                    crossCheckPreview.needsAttentionCount > 0 || crossCheckPreview.duplicateRiskCount > 0
                      ? 'bg-amber-50 border-amber-200 text-amber-950 dark:bg-amber-500/10 dark:border-amber-400/30 dark:text-amber-100'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-950 dark:bg-emerald-500/10 dark:border-emerald-400/30 dark:text-emerald-100'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    {crossCheckPreview.exactCount > 0 && (
                      <StatusBadge tone="completed" label="Exact" count={crossCheckPreview.exactCount} />
                    )}
                    {crossCheckPreview.qtyLessCount + crossCheckPreview.qtyMoreCount > 0 && (
                      <StatusBadge
                        tone="in_progress"
                        label="Qty differs"
                        count={crossCheckPreview.qtyLessCount + crossCheckPreview.qtyMoreCount}
                      />
                    )}
                    {crossCheckPreview.unitMismatchCount > 0 && (
                      <StatusBadge
                        tone="pending"
                        label="Unit mismatch"
                        count={crossCheckPreview.unitMismatchCount}
                        iconVariant="alert"
                      />
                    )}
                    {crossCheckPreview.additionalCount > 0 && (
                      <StatusBadge
                        tone="pending"
                        label="Additional"
                        count={crossCheckPreview.additionalCount}
                        iconVariant="alert"
                      />
                    )}
                    {crossCheckPreview.duplicateRiskCount > 0 && (
                      <StatusBadge
                        tone="error"
                        label="Duplicate risk"
                        count={crossCheckPreview.duplicateRiskCount}
                      />
                    )}
                  </div>
                  <p className="text-[11px] opacity-90">
                    {crossCheckPreview.needsAttentionCount > 0
                      ? 'Quantity differences or additional items found. After saving, you can cross-check and rectify every item before updating your trip.'
                      : 'Every bill item matches your shopping list quantities. After saving, confirm once to auto-update your checklist.'}
                  </p>
                </div>
              )}

              {/* Step 2 Card: Clean Labeled Mobile Line Item Cards */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-extrabold text-[#0A5C48] dark:text-[#5FD1B6]">
                      2. Items on bill ({lineItems.length})
                    </h3>
                    <p className="text-[11px] text-[#5C6B66] dark:text-[#A3B3AE] tabular-nums">
                      Sum: {formatINR(math.lineTotalSum, true)} · Shorthand like r.oil / m.oil auto-expands
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setLineItems((prev) => [
                        ...prev,
                        { name: '', quantity: 1, unit: 'piece', unitPrice: 0, itemDiscount: 0, totalPrice: 0, category: 'Grocery & Staples', matchedItemId: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-bold bg-[#0F5C4C]/10 text-[#0F5C4C] dark:bg-[#5FD1B6]/15 dark:text-[#5FD1B6] rounded-xl cursor-pointer min-h-[38px] px-3 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add item
                  </button>
                </div>

                <div className="space-y-3">
                  {lineItems.map((li, idx) => {
                    const lineHasError = math.issues.some(
                      (iss) => iss.lineIndex === idx && iss.severity === 'critical',
                    );
                    const ccRow = crossCheckPreview.rows.find((r) => r.lineIndex === idx);
                    const isMoreOpen = Boolean(expandedLineMore[idx] || (li.itemDiscount || 0) > 0);
                    const expandedFrom = expandedLineHints[idx];
                    return (
                      <div
                        key={idx}
                        className={`rounded-2xl bg-white dark:bg-[#1E2A26] p-3.5 border space-y-3 ${
                          lineHasError ? 'border-[#D95D1A]' : 'border-[#1A2421]/10 dark:border-white/10'
                        }`}
                      >
                        {/* Item Name Row */}
                        <div className="flex items-start gap-2">
                          <div className="flex-1 min-w-0">
                            <label className="block text-[11px] font-bold text-[#5C6B66] dark:text-[#A3B3AE] mb-1">
                              Item #{idx + 1} name
                            </label>
                            <input
                              type="text"
                              value={li.name}
                              onChange={(e) => updateLine(idx, { name: e.target.value })}
                              onBlur={(e) => {
                                const exp = expandGroceryShorthandWithMeta(e.target.value);
                                if (exp.wasExpanded) {
                                  updateLine(idx, { name: exp.expanded });
                                  setExpandedLineHints((prev) => ({ ...prev, [idx]: exp.original }));
                                }
                              }}
                              placeholder="e.g. Refined Oil (or type r.oil)"
                              className="w-full min-h-[42px] px-3 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm font-semibold border border-[#1A2421]/8 dark:border-white/10 focus:outline-none focus:ring-2 focus:ring-[#0A5C48]/35"
                            />
                            {expandedFrom && expandedFrom.toLowerCase() !== li.name.trim().toLowerCase() && (
                              <p className="text-[11px] text-[#0A5C48] dark:text-[#5FD1B6] mt-1">
                                Expanded from &ldquo;{expandedFrom}&rdquo;
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setLineItems((prev) => prev.filter((_, i) => i !== idx));
                              setExpandedLineHints({});
                              setExpandedLineMore({});
                            }}
                            aria-label="Delete item"
                            className="mt-5 min-h-[42px] min-w-[40px] rounded-xl flex items-center justify-center text-[#5C6B66] hover:bg-[#D95D1A]/10 hover:text-[#D95D1A] cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Clearly Labeled Quantity / Unit / Rate / Row Total Grid */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-bold text-[#5C6B66] dark:text-[#A3B3AE] mb-1">
                              Qty
                            </label>
                            <ClearableNumberInput
                              value={li.quantity}
                              onValueChange={(next) => updateLine(idx, { quantity: next })}
                              placeholder="1"
                              aria-label="Quantity"
                              className="w-full min-h-[42px] px-3 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm font-semibold tabular-nums border border-[#1A2421]/8 dark:border-white/10 focus:outline-none focus:ring-2 focus:ring-[#0A5C48]/35"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-[#5C6B66] dark:text-[#A3B3AE] mb-1">
                              Unit
                            </label>
                            <select
                              value={li.unit}
                              onChange={(e) => updateLine(idx, { unit: e.target.value })}
                              className="w-full min-h-[42px] px-2.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm border border-[#1A2421]/8 dark:border-white/10"
                            >
                              {STANDARD_UNITS.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-[#5C6B66] dark:text-[#A3B3AE] mb-1">
                              Rate (₹)
                            </label>
                            <ClearableNumberInput
                              value={li.unitPrice}
                              onValueChange={(next) => updateLine(idx, { unitPrice: next })}
                              placeholder="0.00"
                              aria-label="Unit price"
                              className="w-full min-h-[42px] px-3 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm font-semibold tabular-nums border border-[#1A2421]/8 dark:border-white/10 focus:outline-none focus:ring-2 focus:ring-[#0A5C48]/35"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-[#5C6B66] dark:text-[#A3B3AE] mb-1">
                              Row total (₹)
                            </label>
                            <ClearableNumberInput
                              value={li.totalPrice}
                              onValueChange={(next) =>
                                setLineItems((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, totalPrice: next } : row)),
                                )
                              }
                              placeholder="0.00"
                              aria-label="Row total"
                              className={`w-full min-h-[42px] px-3 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm font-extrabold tabular-nums border focus:outline-none focus:ring-2 focus:ring-[#0A5C48]/35 ${
                                lineHasError
                                  ? 'border-[#D95D1A] ring-1 ring-[#D95D1A]'
                                  : 'border-[#0A5C48]/25 dark:border-[#5FD1B6]/25'
                              }`}
                            />
                          </div>
                        </div>

                        {/* Match status & compact optional fields */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            {ccRow && shoppingItems.length > 0 && (li.name || '').trim() && (
                              <StatusBadge
                                tone={
                                  ccRow.duplicateRisk
                                    ? 'error'
                                    : ccRow.category === 'exact_match'
                                    ? 'completed'
                                    : ccRow.category === 'qty_less'
                                    ? 'in_progress'
                                    : 'pending'
                                }
                                label={
                                  ccRow.duplicateRisk
                                    ? 'Possible duplicate'
                                    : ccRow.category === 'exact_match'
                                    ? 'Matches list'
                                    : ccRow.category === 'qty_less'
                                    ? `Short (${ccRow.projectedTotalQty}/${ccRow.plannedQty} ${ccRow.plannedUnit})`
                                    : ccRow.category === 'qty_more'
                                    ? `More (${ccRow.projectedTotalQty}/${ccRow.plannedQty} ${ccRow.plannedUnit})`
                                    : ccRow.category === 'unit_mismatch'
                                    ? 'Different unit'
                                    : 'Extra item'
                                }
                                iconVariant={ccRow.category !== 'exact_match' && ccRow.category !== 'qty_less' ? 'alert' : 'default'}
                              />
                            )}
                            {ccRow?.matchedItem && ccRow.matchConfidence !== 'explicit' && !li.matchedItemId && (
                              <span className="text-[#5C6B66] dark:text-[#A3B3AE]">
                                → <strong>{ccRow.matchedItem.name}</strong>
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedLineMore((prev) => ({ ...prev, [idx]: !prev[idx] }))
                            }
                            className="text-[11px] font-semibold text-[#5C6B66] dark:text-[#A3B3AE] hover:text-[#1A2421] dark:hover:text-white inline-flex items-center gap-1 cursor-pointer"
                          >
                            {isMoreOpen ? 'Hide extras' : 'More (discount / link)'}
                            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isMoreOpen ? 'rotate-180' : ''}`} />
                          </button>
                        </div>

                        {isMoreOpen && (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-[#1A2421]/8 dark:border-white/10">
                            <div>
                              <label className="block text-[11px] font-semibold text-[#5C6B66] mb-1">
                                Item discount (₹)
                              </label>
                              <ClearableNumberInput
                                value={li.itemDiscount || 0}
                                onValueChange={(next) => updateLine(idx, { itemDiscount: next })}
                                placeholder="0"
                                className="w-full min-h-[38px] px-3 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-xs tabular-nums border border-[#1A2421]/8 dark:border-white/10"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-[#5C6B66] mb-1">
                                Category
                              </label>
                              <select
                                value={li.category}
                                onChange={(e) => updateLine(idx, { category: e.target.value })}
                                className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-xs border border-[#1A2421]/8 dark:border-white/10"
                              >
                                {GROCERY_CATEGORIES.map((c) => (
                                  <option key={c} value={c}>
                                    {c}
                                  </option>
                                ))}
                              </select>
                            </div>
                            {shoppingItems.length > 0 && (
                              <div>
                                <label className="block text-[11px] font-semibold text-[#5C6B66] mb-1">
                                  Link to trip item
                                </label>
                                <select
                                  value={li.matchedItemId || ''}
                                  onChange={(e) => updateLine(idx, { matchedItemId: e.target.value })}
                                  className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#0F5C4C]/8 dark:bg-[#5FD1B6]/10 text-xs font-medium text-[#0F5C4C] dark:text-[#5FD1B6] border border-[#0F5C4C]/20"
                                >
                                  <option value="">Auto match</option>
                                  {shoppingItems.map((si) => (
                                    <option key={si.id} value={si.id}>
                                      {si.name} ({si.quantity} {si.unit})
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Collapsible tax, discount & extra details (keeps simple bills clutter-free) */}
              <div className="rounded-2xl bg-white dark:bg-[#1E2A26] border border-[#1A2421]/8 dark:border-white/10 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowExtraDetails((v) => !v)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div>
                    <p className="text-xs font-bold text-[#1A2421] dark:text-[#F4F1EA]">
                      Tax, discount &amp; extra details (optional)
                    </p>
                    {!showExtraDetails && (
                      <p className="text-[11px] text-[#5C6B66] dark:text-[#A3B3AE] tabular-nums mt-0.5">
                        {tax > 0 || discount > 0 || otherCharges > 0 || Math.abs(roundOff) > 0 || adjustments !== 0
                          ? `GST ₹${tax} · Disc ₹${discount} · Extra ₹${otherCharges} · Round-off ${roundOff > 0 ? '+' : ''}₹${roundOff}`
                          : 'Tap only if your bill has extra GST, discount, or carry-bag charge'}
                      </p>
                    )}
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-[#5C6B66] shrink-0 transition-transform ${
                      showExtraDetails ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {showExtraDetails && (
                  <div className="px-4 pb-4 pt-2 border-t border-[#1A2421]/8 dark:border-white/10 space-y-3">
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={taxInclusive}
                        onChange={(e) => setTaxInclusive(e.target.checked)}
                        className="w-4 h-4 accent-[#0F5C4C]"
                      />
                      <span>Item prices already include GST / tax</span>
                    </label>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-[#5C6B66] mb-1">Subtotal on bill (₹)</label>
                        <ClearableNumberInput
                          value={subtotal}
                          onValueChange={setSubtotal}
                          placeholder="0.00"
                          className="w-full min-h-[40px] px-3 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm tabular-nums border border-[#1A2421]/10 dark:border-white/10"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-[#5C6B66] mb-1">
                          Tax / GST (₹){taxInclusive ? ' (incl.)' : ''}
                        </label>
                        <ClearableNumberInput
                          value={tax}
                          onValueChange={setTax}
                          placeholder="0.00"
                          className="w-full min-h-[40px] px-3 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm tabular-nums border border-[#1A2421]/10 dark:border-white/10"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-[#5C6B66] mb-1">Bill discount (₹)</label>
                        <ClearableNumberInput
                          value={discount}
                          onValueChange={setDiscount}
                          placeholder="0.00"
                          className="w-full min-h-[40px] px-3 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm tabular-nums border border-[#1A2421]/10 dark:border-white/10"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-[#5C6B66] mb-1">Carry bag / extra (₹)</label>
                        <ClearableNumberInput
                          value={otherCharges}
                          onValueChange={setOtherCharges}
                          placeholder="0.00"
                          className="w-full min-h-[40px] px-3 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm tabular-nums border border-[#1A2421]/10 dark:border-white/10"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-[#5C6B66] mb-1">Refund / deposit (±₹)</label>
                        <ClearableNumberInput
                          value={adjustments}
                          onValueChange={setAdjustments}
                          allowNegative
                          placeholder="0.00"
                          className="w-full min-h-[40px] px-3 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm tabular-nums border border-[#1A2421]/10 dark:border-white/10"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-[#5C6B66] mb-1">Round-off (±₹)</label>
                        <ClearableNumberInput
                          value={roundOff}
                          onValueChange={setRoundOff}
                          allowNegative
                          placeholder="0.00"
                          className="w-full min-h-[40px] px-3 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm tabular-nums border border-[#1A2421]/10 dark:border-white/10"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Status & matching */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-[#5C6B66] mb-1">Bill status</label>
                  <select
                    value={billStatus}
                    onChange={(e) => {
                      const next = e.target.value as BillStatus;
                      setBillStatus(next);
                      if (next === 'duplicate' || next === 'void' || next === 'excluded') {
                        setIncludedInActual(false);
                      }
                    }}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#1E2A26] text-sm border border-[#1A2421]/10 dark:border-white/10"
                  >
                    {EDITABLE_BILL_STATUSES.map((st) => (
                      <option key={st} value={st} disabled={st === 'verified' && !canVerify}>
                        {BILL_STATUS_LABELS[st]}
                        {st === 'verified' && !canVerify ? ' (Check total first)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <label className="flex items-center gap-2.5 text-xs sm:pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includedInActual && !isBillExcluded({ status: billStatus, includedInActual })}
                    disabled={billStatus === 'duplicate' || billStatus === 'void' || billStatus === 'excluded'}
                    onChange={(e) => setIncludedInActual(e.target.checked)}
                    className="w-5 h-5 accent-[#0F5C4C]"
                  />
                  <span>Count in trip total (no double counting matched rows)</span>
                </label>
              </div>

              {lineItems.some((l) => (l.name || '').trim().length > 0) && (
                <label className="flex items-center gap-2.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyMatches}
                    onChange={(e) => setApplyMatches(e.target.checked)}
                    className="w-4 h-4 accent-[#0F5C4C]"
                  />
                  <span>
                    Cross-check &amp; auto-update purchased / additional items after saving
                  </span>
                </label>
              )}

              <div>
                <label className="block text-xs text-[#5C6B66] mb-1">Notes (optional)</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Cash/UPI reference or remarks"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-white dark:bg-[#1E2A26] text-sm border border-[#1A2421]/10 dark:border-white/10"
                />
              </div>

              {/* Audit Trail (original OCR values + correction/verification history) */}
              {(parsedSnapshot || auditHistory.length > 0) && (
                <div className="rounded-2xl bg-white dark:bg-[#1E2A26] border border-[#1A2421]/8 dark:border-white/10 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowAuditHistory((v) => !v)}
                    className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-bold text-[#5C6B66] cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5 text-[#0F5C4C]" />
                      Audit trail ({auditHistory.length} event{auditHistory.length === 1 ? '' : 's'})
                    </span>
                    <span>{showAuditHistory ? 'Hide' : 'Show'}</span>
                  </button>
                  {showAuditHistory && (
                    <div className="px-4 pb-3.5 space-y-2 text-[11px] text-[#5C6B66] border-t border-[#1A2421]/8 dark:border-white/10 pt-2.5">
                      {parsedSnapshot && (
                        <p className="tabular-nums">
                          <strong>Original OCR:</strong> {String(parsedSnapshot.shopName || 'Store')} · Printed ₹
                          {Number(parsedSnapshot.totalAmount || 0).toFixed(2)} · Subtotal ₹
                          {Number(parsedSnapshot.subtotal || 0).toFixed(2)} · GST ₹
                          {Number(parsedSnapshot.tax || 0).toFixed(2)} · Disc ₹
                          {Number(parsedSnapshot.discount || 0).toFixed(2)}
                        </p>
                      )}
                      {auditHistory.map((ev, i) => (
                        <p key={i}>
                          <span className="font-semibold text-[#1A2421] dark:text-[#F4F1EA]">
                            {new Date(ev.at).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                          </span>{' '}
                          — {ev.note}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {driveStatusNote && (
            <p className="text-xs text-[#0F5C4C] dark:text-[#5FD1B6] bg-[#0F5C4C]/8 rounded-xl p-3">
              {driveStatusNote}
            </p>
          )}

          {error && (
            <div role="alert" className="rounded-xl bg-[#D95D1A]/10 text-[#9B3E0E] dark:text-[#FFB48C] p-3.5 text-xs font-semibold">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 bg-white dark:bg-[#192320] border-t border-[#1A2421]/8 dark:border-white/10 pb-safe shrink-0">
          {step === 'upload' ? (
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={handleVoiceBillEntry}
                disabled={voiceListening}
                className={`min-h-[48px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer ${
                  voiceListening
                    ? 'bg-[#D95D1A] text-white'
                    : 'bg-[#0F5C4C]/10 text-[#0F5C4C] dark:bg-[#5FD1B6]/15 dark:text-[#5FD1B6]'
                }`}
              >
                <Mic className="w-4 h-4" />
                {voiceListening ? 'Listening…' : 'Speak bill'}
              </button>
              <button
                type="button"
                onClick={handleManualEntry}
                className="min-h-[48px] px-4 rounded-xl bg-[#FAF6F0] dark:bg-[#24322E] text-[#1A2421] dark:text-[#F4F1EA] text-sm font-semibold cursor-pointer"
              >
                Enter manually
              </button>
              <button
                type="button"
                onClick={() => void handleRunOCR()}
                disabled={!base64Data || scanning || !isOnline}
                className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0F5C4C] hover:bg-[#0B463A] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {scanning ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Extracting…
                  </>
                ) : (
                  <>
                    <ScanLine className="w-4 h-4" />
                    Extract{queue.length > 1 ? ` receipt #${activeQueueIdx + 1}` : ' with AI OCR'}
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() =>
                  void handleSave(
                    billStatus === 'duplicate' || billStatus === 'void' || billStatus === 'excluded'
                      ? billStatus
                      : isMajorError
                      ? 'needs_correction'
                      : 'pending_review',
                  )
                }
                disabled={saving}
                className="min-h-[48px] px-4 rounded-xl bg-[#FAF6F0] dark:bg-[#24322E] text-[#1A2421] dark:text-[#F4F1EA] text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                {billStatus === 'duplicate' || billStatus === 'void' || billStatus === 'excluded'
                  ? `Save as ${BILL_STATUS_LABELS[billStatus]}`
                  : isMajorError
                  ? 'Save for review'
                  : 'Save for later'}
              </button>
              <button
                type="button"
                onClick={() => void handleSave('verified')}
                disabled={
                  saving ||
                  !canVerify ||
                  billStatus === 'duplicate' ||
                  billStatus === 'void' ||
                  billStatus === 'excluded'
                }
                className={`flex-1 min-h-[48px] px-5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 ${
                  !canVerify ||
                  billStatus === 'duplicate' ||
                  billStatus === 'void' ||
                  billStatus === 'excluded'
                    ? 'bg-[#E5E7EB] dark:bg-[#2A333D] text-[#6B7280] dark:text-[#8E99A8] cursor-not-allowed'
                    : 'bg-[#0A5C48] hover:bg-[#074335] text-white cursor-pointer'
                }`}
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                {queue.length > 1 && remainingInQueue > 1
                  ? 'Save & next bill'
                  : applyMatches && lineItems.some((l) => (l.name || '').trim().length > 0)
                  ? 'Save & check items'
                  : 'Verify & save bill'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
