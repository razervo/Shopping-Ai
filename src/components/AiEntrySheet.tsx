import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Sparkles,
  X,
  AlertCircle,
  Check,
  Loader2,
  Trash2,
  Plus,
  Camera,
  ChevronDown,
  ChevronUp,
  Upload,
  FileText,
} from 'lucide-react';
import {
  GROCERY_CATEGORIES,
  STANDARD_UNITS,
  type ParsedDraftItem,
  type ShoppingItem,
  type ShoppingList,
} from '../types';
import { parseItemsSmartWithMeta, scanHandwrittenListWithAI, type SupportedScanMime } from '../lib/api';
import { compressReceiptImage, clearLocalDraft, loadLocalDraft, saveLocalDraft } from '../lib/storage';
import { makeItemKey } from '../lib/units';
import { parseBulkItemsSmartLocal } from '../lib/localParser';

const VOICE_LANG_OPTIONS = [
  { code: 'en-IN', label: 'English (India)' },
  { code: 'hi-IN', label: 'Hindi / Hinglish' },
  { code: 'mr-IN', label: 'Marathi' },
  { code: 'ta-IN', label: 'Tamil' },
  { code: 'te-IN', label: 'Telugu' },
  { code: 'bn-IN', label: 'Bengali' },
  { code: 'kn-IN', label: 'Kannada' },
  { code: 'gu-IN', label: 'Gujarati' },
];

type EntryMode = 'bulk' | 'voice' | 'scan';

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

interface AiEntrySheetProps {
  open: boolean;
  onClose: () => void;
  lists: ShoppingList[];
  existingItems?: ShoppingItem[];
  defaultListId: string;
  isOnline: boolean;
  onSaveItems: (
    listId: string,
    items: Array<{
      name: string;
      quantity: number;
      unit: string;
      brand?: string;
      category: string;
      notes?: string;
    }>,
  ) => Promise<void>;
  initialMode?: EntryMode;
}

const MODE_META: Record<
  EntryMode,
  {
    title: string;
    subtitle: string;
    headerBg: string;
    label: string;
  }
> = {
  bulk: {
    title: 'Paste multiple items',
    subtitle: 'Enter or paste a comma- or line-separated list to split instantly',
    headerBg: 'bg-[#0A5C48]',
    label: 'Multiple',
  },
  voice: {
    title: 'Voice grocery entry',
    subtitle: 'Speak naturally in English or Hinglish and review the transcript',
    headerBg: 'bg-[#C24A0E]',
    label: 'Voice',
  },
  scan: {
    title: 'Scan handwritten list',
    subtitle: 'Upload a clear photo or PDF of your grocery list to extract items',
    headerBg: 'bg-[#151C25]',
    label: 'Scan list',
  },
};

export const AiEntrySheet: React.FC<AiEntrySheetProps> = ({
  open,
  onClose,
  lists,
  existingItems = [],
  defaultListId,
  isOnline,
  onSaveItems,
  initialMode = 'bulk',
}) => {
  // Distinct active mode state initialized from whichever button was tapped
  const [activeMode, setActiveMode] = useState<EntryMode>(initialMode);
  const [targetListId, setTargetListId] = useState(defaultListId);

  // Separate mode-scoped inputs so switching or opening each button shows its own clean state
  const [bulkText, setBulkText] = useState('');
  const [voiceText, setVoiceText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [voiceLang, setVoiceLang] = useState('en-IN');
  const [scanFileName, setScanFileName] = useState('');
  const [scanPreviewUrl, setScanPreviewUrl] = useState<string | null>(null);
  const [scanFileObj, setScanFileObj] = useState<File | null>(null);

  // Optional / advanced fields collapsed by default
  const [showBulkSamples, setShowBulkSamples] = useState(false);
  const [expandedRowDetails, setExpandedRowDetails] = useState<Record<string, boolean>>({});
  const [customUnitRows, setCustomUnitRows] = useState<Record<string, boolean>>({});

  // Review & lifecycle state
  const [drafts, setDrafts] = useState<ParsedDraftItem[]>([]);
  const [step, setStep] = useState<'input' | 'review'>('input');
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [parseSourceLabel, setParseSourceLabel] = useState<string>('');
  const [scanningFile, setScanningFile] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const scanInputRef = useRef<HTMLInputElement | null>(null);

  // Clean up object URL for scan preview
  useEffect(() => {
    return () => {
      if (scanPreviewUrl) URL.revokeObjectURL(scanPreviewUrl);
    };
  }, [scanPreviewUrl]);

  useEffect(() => {
    if (open) {
      setActiveMode(initialMode);
      setTargetListId(defaultListId || lists[0]?.id || '');
      setStep('input');
      setError(null);
      setShowBulkSamples(false);
      setExpandedRowDetails({});
      if (initialMode === 'bulk') {
        const savedDraft = loadLocalDraft<string>('ai_entry_bulk_text');
        if (savedDraft && !bulkText) {
          setBulkText(savedDraft);
        }
      }
    } else {
      stopListening();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultListId, initialMode]);

  useEffect(() => {
    if (bulkText) {
      saveLocalDraft('ai_entry_bulk_text', bulkText);
    } else {
      clearLocalDraft('ai_entry_bulk_text');
    }
  }, [bulkText]);

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
    setListening(false);
    setInterimText('');
  };

  const toggleVoice = () => {
    if (listening) {
      stopListening();
      return;
    }
    setError(null);
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setError('Voice recognition is not supported on this browser. You can type or use your keyboard microphone.');
      return;
    }
    try {
      const recognition = new SpeechCtor();
      recognition.lang = voiceLang;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = (event) => {
        const startIdx = typeof event.resultIndex === 'number' ? event.resultIndex : 0;
        let finalChunk = '';
        let interimChunk = '';
        for (let i = startIdx; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res?.[0]?.transcript?.trim() || '';
          if (!text) continue;
          if (res.isFinal) {
            finalChunk += `${text}, `;
          } else {
            interimChunk += `${text} `;
          }
        }
        setInterimText(interimChunk.trim());
        if (finalChunk) {
          setVoiceText((prev) => `${prev ? `${prev.trim().replace(/,+$/, '')}, ` : ''}${finalChunk.trim()}`);
        }
      };
      recognition.onerror = (ev) => {
        setListening(false);
        setInterimText('');
        if (ev.error === 'not-allowed') {
          setError('Microphone permission denied. Please enable microphone access in your device settings.');
        } else if (ev.error !== 'aborted') {
          setError('Could not capture voice clearly. Please try again or edit the transcript below.');
        }
      };
      recognition.onend = () => {
        setListening(false);
        setInterimText('');
      };
      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);
    } catch {
      setError('Could not start voice input.');
      setListening(false);
      setInterimText('');
    }
  };

  const activeText = activeMode === 'voice' ? voiceText : bulkText;

  const handleParseText = async (useAI: boolean, sourceText?: string) => {
    stopListening();
    setError(null);
    const cleaned = (sourceText ?? activeText).trim();
    if (!cleaned) {
      setError(
        activeMode === 'voice'
          ? 'Please speak or type at least one grocery item first.'
          : 'Please paste or type at least one grocery item first.',
      );
      return;
    }

    if (useAI && isOnline) {
      setParsing(true);
      try {
        const result = await parseItemsSmartWithMeta(cleaned, { isOnline });
        if (result.items.length === 0) {
          setError('No grocery items could be identified. Try separating items with commas or new lines.');
          return;
        }
        setDrafts(result.items);
        setExpandedRowDetails({});
        setParseSourceLabel(
          result.usedAI
            ? 'Parsed with AI — review quantities and units before saving'
            : 'Parsed instantly on-device — review before saving',
        );
        setStep('review');
      } catch (err) {
        const fallback = parseBulkItemsSmartLocal(cleaned);
        if (fallback.items.length > 0) {
          setDrafts(fallback.items);
          setExpandedRowDetails({});
          setParseSourceLabel('Parsed locally — review missing quantities or units before saving');
          setStep('review');
        } else {
          setError(
            err instanceof Error
              ? `${err.message} Try Quick split (offline) below.`
              : 'Parsing failed.',
          );
        }
      } finally {
        setParsing(false);
      }
    } else {
      const localResult = parseBulkItemsSmartLocal(cleaned);
      if (localResult.items.length === 0) {
        setError('Please enter valid grocery items.');
        return;
      }
      setDrafts(localResult.items);
      setExpandedRowDetails({});
      setParseSourceLabel('Parsed locally — review missing quantities or units before saving');
      setStep('review');
    }
  };

  const handleSelectScanFile = (file: File | null) => {
    if (!file) return;
    setError(null);
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (isPdf && file.size > 7 * 1024 * 1024) {
      setError('Please choose a PDF file smaller than 7 MB.');
      return;
    }
    if (scanPreviewUrl) URL.revokeObjectURL(scanPreviewUrl);
    setScanFileObj(file);
    setScanFileName(file.name);
    setScanPreviewUrl(isPdf ? null : URL.createObjectURL(file));
  };

  const handleRunScan = async () => {
    if (!scanFileObj) {
      scanInputRef.current?.click();
      return;
    }
    stopListening();
    setError(null);
    if (!isOnline) {
      setError('Handwritten list scanning requires an internet connection.');
      return;
    }
    const isPdf = scanFileObj.type === 'application/pdf' || scanFileObj.name.toLowerCase().endsWith('.pdf');
    setScanningFile(true);
    try {
      let base64 = '';
      let mimeType: SupportedScanMime = 'image/jpeg';
      if (isPdf) {
        mimeType = 'application/pdf';
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Could not read PDF file.'));
          reader.readAsDataURL(scanFileObj);
        });
        base64 = dataUrl.split(',')[1] || dataUrl;
      } else {
        const compressed = await compressReceiptImage(scanFileObj);
        base64 = compressed.base64;
        mimeType = compressed.mimeType;
      }
      const res = await scanHandwrittenListWithAI(base64, mimeType);
      if (!res.readable || res.items.length === 0) {
        setError(res.warnings[0] || 'Could not read any grocery items from this file. Try a clearer photo.');
        return;
      }
      setDrafts(res.items);
      setExpandedRowDetails({});
      setParseSourceLabel(
        res.warnings.length > 0
          ? `Scanned list (${res.warnings[0]}) — review before saving`
          : 'Scanned from photo/PDF — verify quantities and units before saving',
      );
      setStep('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'List scan failed. Please try again.');
    } finally {
      setScanningFile(false);
    }
  };

  const updateDraft = (tempId: string, patch: Partial<ParsedDraftItem>) => {
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.tempId !== tempId) return d;
        const next = { ...d, ...patch };
        const missing: string[] = [];
        if (next.quantity === null || !Number.isFinite(next.quantity) || next.quantity <= 0) {
          missing.push('quantity');
        }
        if (!next.unit || !next.unit.trim()) {
          missing.push('unit');
        }
        next.missingFields = missing;
        next.needsReview = missing.length > 0;
        return next;
      }),
    );
  };

  const removeDraft = (tempId: string) => {
    setDrafts((prev) => prev.filter((d) => d.tempId !== tempId));
  };

  const addBlankRow = () => {
    setDrafts((prev) => [
      ...prev,
      {
        tempId: `manual_${Date.now()}`,
        rawText: '',
        name: '',
        quantity: 1,
        unit: 'kg',
        category: 'Grocery & Staples',
        needsReview: false,
        missingFields: [],
        note: '',
        include: true,
      },
    ]);
  };

  const includedDrafts = drafts.filter((d) => d.include);
  const missingNameDrafts = includedDrafts.filter((d) => !d.name.trim());
  const draftNeedsDetailsCount = includedDrafts.filter(
    (d) => d.name.trim() && (d.quantity === null || d.quantity <= 0 || !d.unit?.trim()),
  ).length;

  const handleSave = async () => {
    setError(null);
    if (!targetListId) {
      setError('Please choose a shopping list first.');
      return;
    }
    if (includedDrafts.length === 0) {
      setError('Select at least one item to add.');
      return;
    }
    if (missingNameDrafts.length > 0) {
      setError(
        `Please enter an item name for ${missingNameDrafts.length} highlighted row${missingNameDrafts.length > 1 ? 's' : ''}, or uncheck them.`,
      );
      return;
    }

    setSaving(true);
    try {
      await onSaveItems(
        targetListId,
        includedDrafts.map((d) => ({
          name: d.name.trim(),
          quantity: d.quantity !== null && Number.isFinite(d.quantity) && d.quantity > 0 ? Number(d.quantity) : 0,
          unit: (d.unit || '').trim(),
          brand: (d.brand || '').trim(),
          category: d.category || 'Grocery & Staples',
          notes: d.note && !d.note.startsWith('Quantity') ? d.note : '',
        })),
      );
      if (activeMode === 'bulk') {
        setBulkText('');
        clearLocalDraft('ai_entry_bulk_text');
      } else if (activeMode === 'voice') {
        setVoiceText('');
      } else {
        setScanFileObj(null);
        setScanFileName('');
        if (scanPreviewUrl) URL.revokeObjectURL(scanPreviewUrl);
        setScanPreviewUrl(null);
      }
      setDrafts([]);
      setStep('input');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save items. Please retry.');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  const meta = MODE_META[activeMode];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs"
      onClick={() => {
        stopListening();
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={meta.title}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl bg-[#F4F6F9] dark:bg-[#0D1218] rounded-t-3xl sm:rounded-3xl max-h-[92dvh] flex flex-col shadow-2xl border border-[#111827]/10 dark:border-white/10 overflow-hidden sm-fade-up"
      >
        {/* Drag Handle (mobile) */}
        <div className={`${meta.headerBg} pt-2 sm:pt-0 shrink-0`}>
          <div className="sm:hidden w-10 h-1.5 bg-white/30 rounded-full mx-auto mb-1" />
          {/* Distinct mode-colored Header */}
          <div className="px-5 py-3.5 flex items-start justify-between gap-3 text-white">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-white/80">
                {activeMode === 'bulk' && <Sparkles className="w-3.5 h-3.5 text-[#FFD166]" />}
                {activeMode === 'voice' && <Mic className="w-3.5 h-3.5 text-[#FFD166]" />}
                {activeMode === 'scan' && <Camera className="w-3.5 h-3.5 text-[#5FD1B6]" />}
                <span>{step === 'input' ? meta.label : 'Review & Edit'}</span>
              </div>
              <h2 className="text-lg font-extrabold tracking-tight mt-0.5 truncate">
                {step === 'input' ? meta.title : 'Review parsed items'}
              </h2>
              <p className="text-xs text-white/80 mt-0.5 line-clamp-1">
                {step === 'input' ? meta.subtitle : parseSourceLabel}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                stopListening();
                onClose();
              }}
              aria-label="Close"
              className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-white/85 hover:text-white hover:bg-white/12 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {/* Target list */}
          <div className="super-card rounded-2xl p-3.5">
            <label
              htmlFor="ai-entry-list-select"
              className="block text-[11px] font-bold text-[#5B6472] dark:text-[#9CA7B5] mb-1.5"
            >
              Add to shopping list
            </label>
            <select
              id="ai-entry-list-select"
              value={targetListId}
              onChange={(e) => setTargetListId(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-[#111827] dark:text-[#F3F6FA] text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0A5C48]/30"
            >
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>

          {step === 'input' ? (
            <>
              {/* VIEW 1: BULK PASTE MULTIPLE ITEMS */}
              {activeMode === 'bulk' && (
                <div className="super-card rounded-2xl p-4 space-y-3">
                  <label htmlFor="bulk-items-textarea" className="block text-xs font-bold text-[#111827] dark:text-[#F3F6FA]">
                    Paste or type multiple items
                  </label>
                  <textarea
                    id="bulk-items-textarea"
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    rows={6}
                    placeholder={'One item per line or separated by commas:\nRice 5 kg, Dal 2 kg, Sugar 1 kg\natta 5kg, chini 2 kilo, aloo 3kg\nAmul milk 2 litre, Tata salt 1 kg'}
                    className="w-full p-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-[#111827] dark:text-[#F3F6FA] text-sm leading-relaxed border border-transparent focus:border-[#0A5C48] focus:outline-none resize-none"
                  />

                  {/* Collapsed optional sample prompts */}
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowBulkSamples((v) => !v)}
                      aria-expanded={showBulkSamples}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] hover:text-[#0A5C48] dark:hover:text-[#5FD1B6] cursor-pointer"
                    >
                      {showBulkSamples ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      <span>{showBulkSamples ? 'Hide sample examples' : 'Sample examples (optional)'}</span>
                    </button>
                    {showBulkSamples && (
                      <div className="flex flex-wrap gap-2 mt-2 sm-fade-up">
                        {[
                          'atta 5kg, chini 2 kilo, aloo 3kg',
                          'Milk 2 litre, Bread 2 packets, Eggs 12 pieces',
                          'Onion 2 kg, Tomato 1 kg, Coriander',
                        ].map((sample) => (
                          <button
                            key={sample}
                            type="button"
                            onClick={() => setBulkText((prev) => (prev ? `${prev}\n${sample}` : sample))}
                            className="px-3 py-2 min-h-[36px] rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs text-[#5B6472] dark:text-[#C5CFD9] hover:bg-[#0A5C48]/10 transition-colors cursor-pointer"
                          >
                            + {sample}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* VIEW 2: DEDICATED VOICE DICTATION */}
              {activeMode === 'voice' && (
                <div className="super-card rounded-2xl p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#111827] dark:text-[#F3F6FA]">
                      Spoken language
                    </span>
                    <select
                      value={voiceLang}
                      onChange={(e) => setVoiceLang(e.target.value)}
                      aria-label="Voice language"
                      disabled={listening}
                      className="min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold text-[#111827] dark:text-[#F3F6FA] disabled:opacity-60"
                    >
                      {VOICE_LANG_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Large tactile microphone control */}
                  <div className="flex flex-col items-center justify-center py-5 px-4 rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] space-y-3 text-center">
                    <button
                      type="button"
                      onClick={toggleVoice}
                      className={`w-20 h-20 rounded-full flex items-center justify-center shadow-lg transition-all cursor-pointer active:scale-95 ${
                        listening
                          ? 'bg-[#E05A16] text-white ring-8 ring-[#E05A16]/25'
                          : 'bg-[#C24A0E] hover:bg-[#A63D0A] text-white'
                      }`}
                      aria-label={listening ? 'Stop listening' : 'Start speaking'}
                    >
                      {listening ? <MicOff className="w-8 h-8" /> : <Mic className="w-8 h-8" />}
                    </button>
                    <div>
                      <p className="text-sm font-extrabold text-[#111827] dark:text-[#F3F6FA]">
                        {listening ? 'Listening… tap to stop' : 'Tap microphone to speak'}
                      </p>
                      <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5">
                        Example: “Rice five kilo, dal two kilo, milk two litre”
                      </p>
                    </div>
                    {interimText && (
                      <p className="text-xs italic font-medium text-[#C24A0E] dark:text-[#FFB48C] bg-white dark:bg-[#151C25] px-3 py-1.5 rounded-xl">
                        Hearing: “{interimText}…”
                      </p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="voice-transcript" className="block text-[11px] font-bold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                      Transcript (edit if needed)
                    </label>
                    <textarea
                      id="voice-transcript"
                      value={voiceText}
                      onChange={(e) => setVoiceText(e.target.value)}
                      rows={3}
                      placeholder="Spoken items will appear here automatically…"
                      className="w-full p-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA] border border-transparent focus:border-[#E05A16] focus:outline-none resize-none"
                    />
                  </div>
                </div>
              )}

              {/* VIEW 3: DEDICATED SCAN HANDWRITTEN / PRINTED LIST */}
              {activeMode === 'scan' && (
                <div className="super-card rounded-2xl p-4 space-y-4">
                  <input
                    ref={scanInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => handleSelectScanFile(e.target.files?.[0] || null)}
                  />

                  <button
                    type="button"
                    onClick={() => scanInputRef.current?.click()}
                    disabled={scanningFile}
                    className="w-full min-h-[190px] rounded-2xl border-2 border-dashed border-[#0A5C48]/35 dark:border-[#5FD1B6]/35 bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2]/70 dark:hover:bg-[#151C25] p-5 flex flex-col items-center justify-center gap-3 text-center cursor-pointer transition-colors"
                  >
                    {scanPreviewUrl ? (
                      <img
                        src={scanPreviewUrl}
                        alt="Selected grocery list preview"
                        className="max-h-40 rounded-xl object-contain shadow-sm"
                      />
                    ) : scanFileName ? (
                      <div className="flex flex-col items-center gap-2 text-[#0A5C48] dark:text-[#5FD1B6]">
                        <FileText className="w-10 h-10" />
                        <p className="text-xs font-bold truncate max-w-[260px]">{scanFileName}</p>
                      </div>
                    ) : (
                      <>
                        <div className="w-14 h-14 rounded-2xl bg-[#0A5C48]/12 dark:bg-[#5FD1B6]/15 text-[#0A5C48] dark:text-[#5FD1B6] flex items-center justify-center">
                          <Upload className="w-7 h-7" />
                        </div>
                        <div>
                          <p className="text-sm font-extrabold text-[#111827] dark:text-[#F3F6FA]">
                            Take photo or choose list file
                          </p>
                          <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5">
                            Supports JPG, PNG, WebP, or PDF (up to 7 MB)
                          </p>
                        </div>
                      </>
                    )}
                  </button>

                  {scanFileName && (
                    <div className="flex items-center justify-between gap-2 text-xs text-[#5B6472] dark:text-[#9CA7B5] bg-[#F4F6F9] dark:bg-[#0D1218] px-3.5 py-2.5 rounded-xl">
                      <span className="truncate font-semibold text-[#111827] dark:text-[#F3F6FA]">
                        {scanFileName}
                      </span>
                      <button
                        type="button"
                        onClick={() => scanInputRef.current?.click()}
                        className="text-xs font-bold text-[#0A5C48] dark:text-[#5FD1B6] whitespace-nowrap cursor-pointer"
                      >
                        Change
                      </button>
                    </div>
                  )}

                  {!isOnline && (
                    <p className="text-xs text-[#C24A0E] dark:text-[#FFB48C] bg-[#E05A16]/10 rounded-xl px-3 py-2">
                      You are offline. Reconnect to scan a handwritten or printed list.
                    </p>
                  )}
                </div>
              )}
            </>
          ) : (
            /* REVIEW PARSED ITEMS WITH UNIT DROPDOWN & COLLAPSED DETAILS */
            <div className="space-y-3">
              {drafts.map((d) => {
                const missingQty = d.include && (d.quantity === null || d.quantity <= 0);
                const missingUnit = d.include && (!d.unit || !d.unit.trim());
                const missingName = d.include && !d.name.trim();
                const hasIssue = missingQty || missingUnit || missingName;
                const itemKey = d.name.trim() ? makeItemKey(d.name) : '';
                const alreadyInList =
                  Boolean(itemKey) &&
                  existingItems.some(
                    (it) => it.listId === targetListId && makeItemKey(it.name) === itemKey,
                  );
                const currentUnit = (d.unit || '').trim();
                const isKnownUnit = currentUnit === '' || STANDARD_UNITS.includes(currentUnit as (typeof STANDARD_UNITS)[number]);
                const showCustomUnit = Boolean(customUnitRows[d.tempId]) || !isKnownUnit;
                const detailsOpen = Boolean(expandedRowDetails[d.tempId]);

                return (
                  <div
                    key={d.tempId}
                    className={`super-card rounded-2xl p-3.5 border transition-colors ${
                      hasIssue
                        ? 'border-[#E05A16]/60'
                        : alreadyInList
                        ? 'border-amber-400/70'
                        : 'border-transparent'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={d.include}
                        onChange={(e) => updateDraft(d.tempId, { include: e.target.checked })}
                        aria-label={`Include ${d.name || 'item'}`}
                        className="mt-2.5 w-5 h-5 accent-[#0A5C48] shrink-0 cursor-pointer"
                      />
                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="grid grid-cols-12 gap-2">
                          <input
                            type="text"
                            value={d.name}
                            onChange={(e) => updateDraft(d.tempId, { name: e.target.value })}
                            placeholder="Item name"
                            className="col-span-12 sm:col-span-5 min-h-[42px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm font-semibold text-[#111827] dark:text-[#F3F6FA] border border-transparent focus:border-[#0A5C48] focus:outline-none"
                          />
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            value={d.quantity ?? ''}
                            onChange={(e) =>
                              updateDraft(d.tempId, {
                                quantity: e.target.value === '' ? null : Number(e.target.value),
                              })
                            }
                            placeholder="Qty"
                            className={`col-span-5 sm:col-span-3 min-h-[42px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums text-[#111827] dark:text-[#F3F6FA] border focus:outline-none ${
                              missingQty
                                ? 'border-[#E05A16] ring-1 ring-[#E05A16]/30'
                                : 'border-transparent focus:border-[#0A5C48]'
                            }`}
                          />
                          {/* Unit selection dropdown list */}
                          <select
                            aria-label={`Unit for ${d.name || 'item'}`}
                            value={showCustomUnit ? '__custom__' : currentUnit}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__custom__') {
                                setCustomUnitRows((prev) => ({ ...prev, [d.tempId]: true }));
                              } else {
                                setCustomUnitRows((prev) => ({ ...prev, [d.tempId]: false }));
                                updateDraft(d.tempId, { unit: val || null });
                              }
                            }}
                            className={`col-span-7 sm:col-span-4 min-h-[42px] px-2.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm font-medium text-[#111827] dark:text-[#F3F6FA] border focus:outline-none ${
                              missingUnit
                                ? 'border-[#E05A16] ring-1 ring-[#E05A16]/30'
                                : 'border-transparent focus:border-[#0A5C48]'
                            }`}
                          >
                            <option value="">Select unit</option>
                            {STANDARD_UNITS.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                            <option value="__custom__">Custom unit…</option>
                          </select>
                        </div>

                        {showCustomUnit && (
                          <input
                            type="text"
                            value={d.unit ?? ''}
                            onChange={(e) => updateDraft(d.tempId, { unit: e.target.value || null })}
                            placeholder="Enter custom unit (e.g. bunch, tin, jar)"
                            className="w-full min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-medium text-[#111827] dark:text-[#F3F6FA] border border-[#0A5C48]/30 focus:outline-none"
                          />
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {hasIssue && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C24A0E] dark:text-[#FFB48C]">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                {missingName
                                  ? 'Item name required'
                                  : `Missing ${[missingQty && 'qty', missingUnit && 'unit'].filter(Boolean).join(' & ')}`}
                              </span>
                            )}
                            {alreadyInList && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                Already in list
                              </span>
                            )}
                          </div>

                          {/* Collapsed-by-default accordion for category, brand, and raw parsed details */}
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedRowDetails((prev) => ({
                                ...prev,
                                [d.tempId]: !prev[d.tempId],
                              }))
                            }
                            aria-expanded={detailsOpen}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5] hover:text-[#0A5C48] dark:hover:text-[#5FD1B6] cursor-pointer ml-auto"
                          >
                            <span>{detailsOpen ? 'Hide details' : 'Details'}</span>
                            {detailsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        </div>

                        {detailsOpen && (
                          <div className="pt-2 border-t border-[#111827]/7 dark:border-white/8 space-y-2 sm-fade-up">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <select
                                value={d.category}
                                onChange={(e) => updateDraft(d.tempId, { category: e.target.value })}
                                aria-label={`Category for ${d.name || 'item'}`}
                                className="min-h-[38px] px-2.5 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-medium text-[#111827] dark:text-[#F3F6FA] focus:outline-none"
                              >
                                {GROCERY_CATEGORIES.map((c) => (
                                  <option key={c} value={c}>
                                    {c}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                value={d.brand ?? ''}
                                onChange={(e) => updateDraft(d.tempId, { brand: e.target.value })}
                                placeholder="Brand (optional)"
                                className="min-h-[38px] px-2.5 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] text-xs text-[#111827] dark:text-[#F3F6FA] placeholder:text-[#5B6472]/70 focus:outline-none"
                              />
                            </div>
                            {d.rawText && (
                              <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] bg-[#F4F6F9] dark:bg-[#0D1218] rounded-lg px-2.5 py-1.5">
                                Raw parsed: “{d.rawText}”
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeDraft(d.tempId)}
                        aria-label="Remove row"
                        className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#5B6472] hover:text-[#E05A16] cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={addBlankRow}
                className="w-full min-h-[44px] rounded-xl border border-dashed border-[#111827]/20 dark:border-white/20 text-xs font-bold text-[#5B6472] dark:text-[#9CA7B5] hover:border-[#0A5C48] hover:text-[#0A5C48] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add another row
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl bg-[#E05A16]/12 text-[#9B3E0E] dark:text-[#FFB48C] p-3.5 text-sm"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Sticky Footer — distinct actions per mode */}
        <div className="px-5 py-3.5 bg-white dark:bg-[#151C25] border-t border-[#111827]/8 dark:border-white/10 pb-safe shrink-0">
          {step === 'input' ? (
            activeMode === 'scan' ? (
              <button
                type="button"
                onClick={() => void handleRunScan()}
                disabled={scanningFile || !isOnline}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {scanningFile ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Scanning list…
                  </>
                ) : scanFileObj ? (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Extract items from file
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4" />
                    Choose photo or PDF
                  </>
                )}
              </button>
            ) : (
              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleParseText(false)}
                  disabled={parsing || !activeText.trim()}
                  className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-[#111827] dark:text-[#F3F6FA] text-sm font-semibold hover:bg-[#E7ECF2] dark:hover:bg-[#1B2430] disabled:opacity-50 cursor-pointer"
                >
                  Quick split (offline)
                </button>
                <button
                  type="button"
                  onClick={() => void handleParseText(true)}
                  disabled={parsing || !activeText.trim() || !isOnline}
                  className={`flex-1 min-h-[46px] px-4 rounded-xl text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer ${
                    activeMode === 'voice'
                      ? 'bg-[#C24A0E] hover:bg-[#A63D0A]'
                      : 'bg-[#0A5C48] hover:bg-[#074335]'
                  }`}
                >
                  {parsing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Parsing…
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      {activeMode === 'voice' ? 'Parse voice items' : 'Smart parse items'}
                    </>
                  )}
                </button>
              </div>
            )
          ) : (
            <div className="flex flex-col gap-2">
              {draftNeedsDetailsCount > 0 && (
                <p className="text-xs text-[#9B3E0E] dark:text-[#FFB48C] text-center">
                  {draftNeedsDetailsCount} item{draftNeedsDetailsCount > 1 ? 's' : ''} missing qty/unit will save as <strong>Needs Details</strong> for Review List.
                </p>
              )}
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setStep('input');
                    setError(null);
                  }}
                  className="min-h-[48px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-[#111827] dark:text-[#F3F6FA] text-sm font-semibold cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving || includedDrafts.length === 0}
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Saving…
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      Save {includedDrafts.length} item{includedDrafts.length === 1 ? '' : 's'}
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
