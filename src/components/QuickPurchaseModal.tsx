import React, { useState } from 'react';
import { X, Mic, Plus, Trash2, Check, Loader2, ReceiptText } from 'lucide-react';
import { GROCERY_CATEGORIES, STANDARD_UNITS } from '../types';
import { formatINR, guessCategory, todayISO } from '../lib/units';

interface QuickItemRow {
  name: string;
  quantity: number;
  unit: string;
  totalPrice: number;
  category: string;
}

interface QuickPurchaseModalProps {
  open: boolean;
  onClose: () => void;
  defaultShop?: string;
  onSave: (input: {
    shopName: string;
    tripDate: string;
    totalAmount: number;
    notes?: string;
    items?: QuickItemRow[];
  }) => Promise<void>;
}

export const QuickPurchaseModal: React.FC<QuickPurchaseModalProps> = ({
  open,
  onClose,
  defaultShop = '',
  onSave,
}) => {
  const [shopName, setShopName] = useState(defaultShop);
  const [tripDate, setTripDate] = useState(todayISO());
  const [totalAmount, setTotalAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<QuickItemRow[]>([]);
  const [listening, setListening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const itemsSum = items.reduce((sum, i) => sum + (Number(i.totalPrice) || 0), 0);
  const parsedTotal = Number(totalAmount) || 0;
  const effectiveTotal = parsedTotal > 0 ? parsedTotal : itemsSum;

  const handleVoiceCapture = () => {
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
      setError('Voice capture is unavailable on this browser.');
      return;
    }
    try {
      const rec = new SpeechCtor();
      rec.lang = 'en-IN';
      rec.continuous = false;
      rec.interimResults = false;
      rec.onstart = () => setListening(true);
      rec.onend = () => setListening(false);
      rec.onerror = () => {
        setListening(false);
        setError('Could not capture voice. Please enter shop and amount manually.');
      };
      rec.onresult = (event) => {
        const transcript = String(event.results?.[0]?.[0]?.transcript || '').trim();
        if (!transcript) return;
        const match = transcript.match(
          /(?:rupees?|rs\.?|₹|inr)\s*(\d+(?:,\d+)*(?:\.\d{1,2})?)|(\d+(?:,\d+)*(?:\.\d{1,2})?)\s*(?:rupees?|rs\.?|₹|inr)/i,
        );
        const amt = match ? (match[1] || match[2] || '').replace(/,/g, '') : '';
        const shop = match ? transcript.replace(match[0], '').replace(/\s+/g, ' ').trim() : transcript;
        if (shop) setShopName(shop);
        if (amt && Number(amt) > 0) setTotalAmount(amt);
      };
      rec.start();
    } catch {
      setListening(false);
      setError('Could not start voice input.');
    }
  };

  const addItemRow = () => {
    setItems((prev) => [
      ...prev,
      { name: '', quantity: 1, unit: 'kg', totalPrice: 0, category: 'Grocery & Staples' },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!shopName.trim()) {
      setError('Enter a shop or store name.');
      return;
    }
    if (effectiveTotal <= 0) {
      setError('Enter the total amount paid in ₹ (or add priced items).');
      return;
    }
    setSaving(true);
    try {
      const cleanedItems = items
        .filter((it) => it.name.trim())
        .map((it) => ({
          ...it,
          name: it.name.trim(),
          category: it.category || guessCategory(it.name),
        }));
      await onSave({
        shopName: shopName.trim(),
        tripDate,
        totalAmount: effectiveTotal,
        notes: notes.trim(),
        items: cleanedItems,
      });
      setTotalAmount('');
      setNotes('');
      setItems([]);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save purchase.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick log past purchase"
        className="w-full sm:max-w-lg bg-[#F4F6F9] dark:bg-[#0D1218] rounded-t-3xl sm:rounded-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
      >
        <div className="sm:hidden w-10 h-1.5 bg-[#111827]/15 dark:bg-white/20 rounded-full mx-auto mt-3 shrink-0" />

        <div className="px-5 py-4 bg-white dark:bg-[#151C25] border-b border-[#111827]/6 dark:border-white/8 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0A5C48]/10 text-[#0A5C48] dark:bg-[#5FD1B6]/15 dark:text-[#5FD1B6] flex items-center justify-center">
              <ReceiptText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#111827] dark:text-[#F3F6FA]">
                Quick log purchase
              </h2>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5]">
                Save a completed grocery spend in one step
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[#5B6472] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          <button
            type="button"
            onClick={handleVoiceCapture}
            className={`w-full min-h-[46px] px-4 rounded-2xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              listening
                ? 'bg-[#E05A16] text-white'
                : 'bg-white dark:bg-[#151C25] text-[#0A5C48] dark:text-[#5FD1B6] border border-[#0A5C48]/20'
            }`}
          >
            <Mic className="w-4 h-4" />
            {listening ? 'Listening… say e.g. “DMart 1250 rupees”' : 'Speak shop & amount'}
          </button>

          <div className="super-card rounded-2xl p-4 space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                Shop / store name
              </label>
              <input
                type="text"
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder="e.g. DMart, Reliance Smart, Gupta Kirana"
                className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm font-medium text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:ring-2 focus:ring-[#0A5C48]/30"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  Total paid (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(e.target.value)}
                  placeholder={itemsSum > 0 ? String(itemsSum) : '0'}
                  className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-base font-bold tabular-nums text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:ring-2 focus:ring-[#0A5C48]/30"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  Date
                </label>
                <input
                  type="date"
                  value={tripDate}
                  onChange={(e) => setTripDate(e.target.value)}
                  className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:ring-2 focus:ring-[#0A5C48]/30"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                Notes (optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. UPI payment, monthly staples"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:ring-2 focus:ring-[#0A5C48]/30"
              />
            </div>
          </div>

          {/* Optional itemized lines */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5]">
                Items (optional — tracks price history)
              </span>
              <button
                type="button"
                onClick={addItemRow}
                className="inline-flex items-center gap-1 min-h-[36px] px-2.5 text-xs font-semibold text-[#0A5C48] dark:text-[#5FD1B6] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add item
              </button>
            </div>

            {items.map((it, idx) => (
              <div key={idx} className="super-card rounded-2xl p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={it.name}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)),
                      )
                    }
                    placeholder="Item name"
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm font-medium text-[#111827] dark:text-[#F3F6FA]"
                  />
                  <button
                    type="button"
                    onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remove item"
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#5B6472] hover:text-[#E05A16] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={it.quantity}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, quantity: Number(e.target.value) } : row,
                        ),
                      )
                    }
                    placeholder="Qty"
                    className="min-h-[38px] px-2.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs tabular-nums text-[#111827] dark:text-[#F3F6FA]"
                  />
                  <select
                    value={it.unit}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, unit: e.target.value } : row)),
                      )
                    }
                    className="min-h-[38px] px-2 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs text-[#111827] dark:text-[#F3F6FA]"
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
                    value={it.totalPrice || ''}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, totalPrice: Number(e.target.value) } : row,
                        ),
                      )
                    }
                    placeholder="₹ Total"
                    className="min-h-[38px] px-2.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold tabular-nums text-[#111827] dark:text-[#F3F6FA]"
                  />
                </div>
                <select
                  value={it.category}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, category: e.target.value } : row,
                      ),
                    )
                  }
                  className="w-full min-h-[36px] px-2.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs text-[#5B6472] dark:text-[#9CA7B5]"
                >
                  {GROCERY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {error && (
            <div role="alert" className="rounded-xl bg-[#E05A16]/10 text-[#9B3E0E] dark:text-[#FFB48C] p-3 text-xs font-medium">
              {error}
            </div>
          )}

          <div className="pt-2 pb-safe">
            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[50px] rounded-2xl bg-[#0A5C48] hover:bg-[#074335] text-white text-sm font-bold flex items-center justify-center gap-2 transition-transform active:scale-[0.99] disabled:opacity-50 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              {effectiveTotal > 0 ? `Save ${formatINR(effectiveTotal, true)} purchase` : 'Save purchase'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
