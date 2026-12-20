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
} from 'lucide-react';
import {
  GROCERY_CATEGORIES,
  STANDARD_UNITS,
  type ParsedDraftItem,
  type ShoppingItem,
  type ShoppingList,
} from '../types';
import { parseItemsSmartWithMeta, scanHandwrittenListWithAI, type SupportedScanMime } from '../lib/api';
import { compressReceiptImage } from '../lib/storage';
import { makeItemKey } from '../lib/units';
import { parseBulkItemsSmartLocal } from '../lib/localParser';
import { clearLocalDraft, loadLocalDraft, saveLocalDraft } from '../lib/storage';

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
  initialMode?: 'bulk' | 'voice' | 'scan';
}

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
  const [targetListId, setTargetListId] = useState(defaultListId);
  const [rawText, setRawText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [voiceLang, setVoiceLang] = useState('en-IN');
  const [drafts, setDrafts] = useState<ParsedDraftItem[]>([]);
  const [step, setStep] = useState<'input' | 'review'>('input');
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [parseSourceLabel, setParseSourceLabel] = useState<string>('');
  const [scanningFile, setScanningFile] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const scanInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setTargetListId(defaultListId || lists[0]?.id || '');
      const savedDraft = loadLocalDraft<string>('ai_entry_text');
      if (savedDraft && !rawText) {
        setRawText(savedDraft);
      }
      if (initialMode === 'voice') {
        setVoiceNote('Tap Start speaking and say items naturally, e.g. “Rice five kilo, dal two kilo, milk two litre”.');
      } else if (initialMode === 'scan') {
        setVoiceNote('Upload a clear photo or PDF of your handwritten/printed grocery list. Missing quantities will be flagged for review.');
      } else {
        setVoiceNote(null);
      }
      setError(null);
    } else {
      stopListening();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultListId, initialMode]);

  useEffect(() => {
    if (rawText) {
      saveLocalDraft('ai_entry_text', rawText);
    } else {
      clearLocalDraft('ai_entry_text');
    }
  }, [rawText]);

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
      setError('Voice recognition is not supported on this browser. You can type or dictate using your keyboard microphone.');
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
          setRawText((prev) => `${prev ? `${prev.trim().replace(/,+$/, '')}, ` : ''}${finalChunk.trim()}`);
        }
      };
      recognition.onerror = (ev) => {
        setListening(false);
        setInterimText('');
        if (ev.error === 'not-allowed') {
          setError('Microphone permission denied. Please enable microphone access in your browser settings.');
        } else if (ev.error !== 'aborted') {
          setError('Could not capture voice clearly. Please try again or type your items.');
        }
      };
      recognition.onend = () => {
        setListening(false);
        setInterimText('');
      };
      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);
      setVoiceNote('Listening… speak naturally and tap Stop when finished.');
    } catch {
      setError('Could not start voice input.');
      setListening(false);
      setInterimText('');
    }
  };

  const handleParse = async (useAI: boolean) => {
    stopListening();
    setError(null);
    const cleaned = rawText.trim();
    if (!cleaned) {
      setError('Please enter or speak at least one grocery item first.');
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
        setParseSourceLabel(
          result.usedAI
            ? 'Parsed with Gemini AI — review before saving'
            : 'Parsed instantly on-device (0 AI quota used) — review before saving',
        );
        setStep('review');
      } catch (err) {
        const fallback = parseBulkItemsSmartLocal(cleaned);
        if (fallback.items.length > 0) {
          setDrafts(fallback.items);
          setParseSourceLabel('Parsed locally (AI unavailable) — review missing quantities before saving');
          setStep('review');
        } else {
          setError(
            err instanceof Error
              ? `${err.message} You can also use Quick Split below.`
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
      setParseSourceLabel('Parsed locally — review missing quantities before saving');
      setStep('review');
    }
  };

  const handleScanListFile = async (file: File | null) => {
    if (!file) return;
    stopListening();
    setError(null);
    if (!isOnline) {
      setError('Handwritten list scanning requires an internet connection.');
      return;
    }
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (isPdf && file.size > 7 * 1024 * 1024) {
      setError('Please choose a PDF file smaller than 7 MB.');
      return;
    }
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
          reader.readAsDataURL(file);
        });
        base64 = dataUrl.split(',')[1] || dataUrl;
      } else {
        const compressed = await compressReceiptImage(file);
        base64 = compressed.base64;
        mimeType = compressed.mimeType;
      }
      const res = await scanHandwrittenListWithAI(base64, mimeType);
      if (!res.readable || res.items.length === 0) {
        setError(res.warnings[0] || 'Could not read any grocery items from this file. Try a clearer photo.');
        return;
      }
      setDrafts(res.items);
      setParseSourceLabel(
        res.warnings.length > 0
          ? `Scanned list (${res.warnings[0]}) — review before saving`
          : 'Scanned from photo/PDF — verify missing quantities before saving',
      );
      setStep('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'List scan failed. Please try again.');
    } finally {
      setScanningFile(false);
      if (scanInputRef.current) scanInputRef.current.value = '';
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
      setRawText('');
      setDrafts([]);
      setStep('input');
      clearLocalDraft('ai_entry_text');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save items. Please retry.');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Smart grocery entry"
        className="w-full sm:max-w-2xl bg-[#FAF6F0] dark:bg-[#151E1B] rounded-t-3xl sm:rounded-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Drag Handle (mobile) */}
        <div className="sm:hidden w-10 h-1.5 bg-[#1A2421]/15 dark:bg-white/20 rounded-full mx-auto mt-3 shrink-0" />

        {/* Header */}
        <div className="px-5 py-4 flex items-center justify-between border-b border-[#1A2421]/8 dark:border-white/10 shrink-0">
          <div>
            <h2 className="text-lg font-bold text-[#1A2421] dark:text-[#F4F1EA]">
              {step === 'input' ? 'Add items with AI or voice' : 'Review parsed items'}
            </h2>
            <p className="text-xs text-[#5C6B66] dark:text-[#A3B3AE] mt-0.5">
              {step === 'input'
                ? 'Paste bulk text or speak in English / Hinglish'
                : parseSourceLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopListening();
              onClose();
            }}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[#5C6B66] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {/* Target list */}
          <div>
            <label className="block text-xs font-semibold text-[#5C6B66] dark:text-[#A3B3AE] mb-1.5">
              Add to list
            </label>
            <select
              value={targetListId}
              onChange={(e) => setTargetListId(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#1E2A26] text-[#1A2421] dark:text-[#F4F1EA] text-sm font-medium border border-[#1A2421]/12 dark:border-white/15 focus:outline-none focus:ring-2 focus:ring-[#0F5C4C]/30"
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
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-[#5C6B66] dark:text-[#A3B3AE]">
                    Grocery items
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={voiceLang}
                      onChange={(e) => setVoiceLang(e.target.value)}
                      aria-label="Voice language"
                      disabled={listening}
                      className="min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-[#1E2A26] text-[#1A2421] dark:text-[#F4F1EA] border border-[#1A2421]/12 dark:border-white/15 text-xs font-medium disabled:opacity-60"
                    >
                      {VOICE_LANG_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <input
                      ref={scanInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      className="hidden"
                      onChange={(e) => void handleScanListFile(e.target.files?.[0] || null)}
                    />
                    <button
                      type="button"
                      disabled={scanningFile || parsing || !isOnline}
                      onClick={() => scanInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#1E2A26] text-[#1A2421] dark:text-[#F4F1EA] border border-[#1A2421]/12 dark:border-white/15 text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {scanningFile ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5 text-[#0F5C4C]" />}
                      {scanningFile ? 'Scanning…' : 'Scan list photo/PDF'}
                    </button>
                    <button
                      type="button"
                      onClick={toggleVoice}
                      className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        listening
                          ? 'bg-[#D95D1A] text-white'
                          : 'bg-[#0F5C4C]/10 text-[#0F5C4C] dark:bg-[#5FD1B6]/15 dark:text-[#5FD1B6]'
                      }`}
                    >
                      {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      {listening ? 'Stop listening' : 'Start speaking'}
                    </button>
                  </div>
                </div>
                <textarea
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  rows={5}
                  placeholder={'Examples:\nRice 5 kg, Dal 2 kg, Sugar 1 kg\natta 5kg, chini 2 kilo, aloo 3kg\nAmul milk 2 litre, Tata salt 1 kg, Eggs 12 pieces'}
                  className="w-full p-3.5 rounded-2xl bg-white dark:bg-[#1E2A26] text-[#1A2421] dark:text-[#F4F1EA] text-sm leading-relaxed border border-[#1A2421]/12 dark:border-white/15 focus:outline-none focus:ring-2 focus:ring-[#0F5C4C]/30 resize-none"
                />
                {interimText && (
                  <p className="text-xs italic text-[#D95D1A] dark:text-[#FFB48C] mt-1.5">
                    Hearing: “{interimText}…”
                  </p>
                )}
                {voiceNote && (
                  <p className="text-xs text-[#0F5C4C] dark:text-[#5FD1B6] mt-2">{voiceNote}</p>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {[
                  'atta 5kg, chini 2 kilo, aloo 3kg',
                  'Milk 2 litre, Bread 2 packets, Eggs 12 pieces',
                  'Onion 2 kg, Tomato 1 kg, Coriander',
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setRawText((prev) => (prev ? `${prev}\n${sample}` : sample))}
                    className="px-3 py-2 min-h-[36px] rounded-xl bg-white dark:bg-[#1E2A26] text-xs text-[#5C6B66] dark:text-[#C4D1CC] border border-[#1A2421]/10 dark:border-white/10 hover:border-[#0F5C4C]/40 transition-colors cursor-pointer"
                  >
                    + {sample}
                  </button>
                ))}
              </div>
            </>
          ) : (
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

                return (
                  <div
                    key={d.tempId}
                    className={`rounded-2xl p-3.5 bg-white dark:bg-[#1E2A26] border transition-colors ${
                      hasIssue
                        ? 'border-[#D95D1A]/60'
                        : alreadyInList
                        ? 'border-amber-400/70'
                        : 'border-[#1A2421]/8 dark:border-white/10'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={d.include}
                        onChange={(e) => updateDraft(d.tempId, { include: e.target.checked })}
                        aria-label={`Include ${d.name || 'item'}`}
                        className="mt-2.5 w-5 h-5 accent-[#0F5C4C] shrink-0 cursor-pointer"
                      />
                      <div className="flex-1 min-w-0 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                          <input
                            type="text"
                            value={d.name}
                            onChange={(e) => updateDraft(d.tempId, { name: e.target.value })}
                            placeholder="Item name"
                            className="sm:col-span-5 min-h-[42px] px-3 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm font-semibold text-[#1A2421] dark:text-[#F4F1EA] border border-transparent focus:border-[#0F5C4C] focus:outline-none"
                          />
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={d.quantity ?? ''}
                            onChange={(e) =>
                              updateDraft(d.tempId, {
                                quantity: e.target.value === '' ? null : Number(e.target.value),
                              })
                            }
                            placeholder="Qty needed"
                            className={`sm:col-span-3 min-h-[42px] px-3 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm tabular-nums text-[#1A2421] dark:text-[#F4F1EA] border focus:outline-none ${
                              missingQty
                                ? 'border-[#D95D1A] ring-1 ring-[#D95D1A]/30'
                                : 'border-transparent focus:border-[#0F5C4C]'
                            }`}
                          />
                          <input
                            list="hisab-units-list"
                            value={d.unit ?? ''}
                            onChange={(e) => updateDraft(d.tempId, { unit: e.target.value || null })}
                            placeholder="Unit"
                            className={`sm:col-span-4 min-h-[42px] px-3 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm text-[#1A2421] dark:text-[#F4F1EA] border focus:outline-none ${
                              missingUnit
                                ? 'border-[#D95D1A] ring-1 ring-[#D95D1A]/30'
                                : 'border-transparent focus:border-[#0F5C4C]'
                            }`}
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={d.category}
                            onChange={(e) => updateDraft(d.tempId, { category: e.target.value })}
                            className="min-h-[36px] px-2.5 rounded-lg bg-[#FAF6F0] dark:bg-[#151E1B] text-xs font-medium text-[#5C6B66] dark:text-[#C4D1CC] focus:outline-none"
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
                            className="min-h-[36px] w-36 px-2.5 rounded-lg bg-[#FAF6F0] dark:bg-[#151E1B] text-xs text-[#1A2421] dark:text-[#F4F1EA] placeholder:text-[#5C6B66]/70 focus:outline-none"
                          />
                          {hasIssue && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#B94B12] dark:text-[#FFB48C]">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              {missingName
                                ? 'Item name required'
                                : `Needs Details (${[missingQty && 'quantity', missingUnit && 'unit'].filter(Boolean).join(' & ')})`}
                            </span>
                          )}
                          {alreadyInList && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              Already in this list
                            </span>
                          )}
                          {!hasIssue && !alreadyInList && d.rawText && d.rawText.toLowerCase() !== d.name.toLowerCase() && (
                            <span className="text-xs text-[#5C6B66] dark:text-[#98A8A2] truncate max-w-[200px]">
                              From “{d.rawText}”
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeDraft(d.tempId)}
                        aria-label="Remove row"
                        className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#5C6B66] hover:text-[#D95D1A] cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}

              <datalist id="hisab-units-list">
                {STANDARD_UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>

              <button
                type="button"
                onClick={addBlankRow}
                className="w-full min-h-[44px] rounded-xl border border-dashed border-[#1A2421]/20 dark:border-white/20 text-xs font-semibold text-[#5C6B66] dark:text-[#A3B3AE] hover:border-[#0F5C4C] hover:text-[#0F5C4C] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add another row
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl bg-[#D95D1A]/10 text-[#9B3E0E] dark:text-[#FFB48C] p-3.5 text-sm"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="px-5 py-4 bg-white dark:bg-[#192320] border-t border-[#1A2421]/8 dark:border-white/10 pb-safe shrink-0">
          {step === 'input' ? (
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => handleParse(false)}
                disabled={parsing || !rawText.trim()}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#FAF6F0] dark:bg-[#24322E] text-[#1A2421] dark:text-[#F4F1EA] text-sm font-semibold hover:bg-[#EFE8DD] dark:hover:bg-[#2D3E39] disabled:opacity-50 cursor-pointer"
              >
                Quick split (offline)
              </button>
              <button
                type="button"
                onClick={() => handleParse(true)}
                disabled={parsing || !rawText.trim() || !isOnline}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0F5C4C] hover:bg-[#0B463A] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {parsing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Parsing…
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    {isOnline ? 'Smart parse (Hinglish + AI)' : 'Offline — use Quick split'}
                  </>
                )}
              </button>
            </div>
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
                    className="min-h-[48px] px-4 rounded-xl bg-[#FAF6F0] dark:bg-[#24322E] text-[#1A2421] dark:text-[#F4F1EA] text-sm font-semibold cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={saving || includedDrafts.length === 0}
                    className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0F5C4C] hover:bg-[#0B463A] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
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
