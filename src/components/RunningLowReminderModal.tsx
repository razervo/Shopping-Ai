import React, { useEffect, useMemo, useState } from 'react';
import { Bell, Check, Plus, X } from 'lucide-react';
import type { PantryQueueItem } from '../types';

interface RunningLowReminderModalProps {
  open: boolean;
  notes: PantryQueueItem[];
  onAddSelected: (ids: string[]) => void;
  onSkip: () => void;
}

/**
 * Clean reminder dialog shown automatically inside Create Trip when the user
 * has items saved in their Running low note from the past 3–7 days.
 * Urgent items float to the top and are pre-selected by default.
 */
export const RunningLowReminderModal: React.FC<RunningLowReminderModalProps> = ({
  open,
  notes,
  onAddSelected,
  onSkip,
}) => {
  const sorted = useMemo(
    () =>
      [...notes].sort((a, b) => {
        const au = a.urgency === 'urgent' ? 0 : 1;
        const bu = b.urgency === 'urgent' ? 0 : 1;
        if (au !== bu) return au - bu;
        return (b.createdAt || 0) - (a.createdAt || 0);
      }),
    [notes],
  );

  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    const urgentIds = sorted.filter((n) => n.urgency === 'urgent').map((n) => n.id);
    setSelectedIds(urgentIds.length > 0 ? urgentIds : sorted.map((n) => n.id));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onSkip();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, sorted, onSkip]);

  if (!open || sorted.length === 0) return null;

  const allSelected = sorted.every((n) => selectedIds.includes(n.id));
  const toggle = (id: string) =>
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Running low note reminder"
      onClick={onSkip}
    >
      <div
        className="w-full sm:max-w-md bg-white dark:bg-[#151C25] text-[#111827] dark:text-[#F3F6FA] rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 sm-fade-up max-h-[88vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full bg-[#111827]/15 dark:bg-white/20 mx-auto sm:hidden -mt-1" />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#0A5C48]/10 text-[#0A5C48] dark:bg-[#5FD1B6]/15 dark:text-[#5FD1B6] flex items-center justify-center shrink-0">
              <Bell className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold tracking-tight">
                From your Running low note
              </h2>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5">
                Items you add will be removed from your note. Skipped items stay saved.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onSkip}
            aria-label="Close reminder"
            className="min-h-[40px] min-w-[40px] -mr-1 -mt-1 rounded-xl flex items-center justify-center text-[#5B6472] hover:bg-[#F4F6F9] dark:hover:bg-white/8 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center justify-between text-xs px-0.5">
          <span className="font-semibold text-[#5B6472] dark:text-[#9CA7B5] tabular-nums">
            {selectedIds.length} of {sorted.length} selected
          </span>
          <button
            type="button"
            onClick={() => setSelectedIds(allSelected ? [] : sorted.map((n) => n.id))}
            className="font-semibold text-[#0A5C48] dark:text-[#5FD1B6] min-h-[32px] px-2 cursor-pointer"
          >
            {allSelected ? 'Clear all' : 'Select all'}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#111827]/7 dark:divide-white/8 -mx-1 px-1">
          {sorted.map((item) => {
            const checked = selectedIds.includes(item.id);
            const isUrgent = item.urgency === 'urgent';
            return (
              <label
                key={item.id}
                className="py-2.5 flex items-center justify-between gap-3 cursor-pointer select-none min-h-[52px]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                      checked
                        ? 'bg-[#0A5C48] text-white'
                        : 'border border-[#111827]/20 dark:border-white/25 bg-transparent'
                    }`}
                  >
                    {checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </span>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(item.id)}
                    className="sr-only"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate text-[#111827] dark:text-[#F3F6FA]">
                      {item.name}
                    </p>
                    <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] tabular-nums">
                      {item.quantity} {item.unit} · {item.category}
                      {isUrgent && (
                        <span className="font-semibold text-[#C24A0E] dark:text-[#FFB48C]">
                          {' '}
                          · Urgent
                        </span>
                      )}
                    </p>
                  </div>
                </div>
              </label>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1 pb-safe">
          <button
            type="button"
            onClick={onSkip}
            className="min-h-[46px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#1B2430] text-sm font-semibold cursor-pointer"
          >
            Skip for now
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => onAddSelected(selectedIds)}
            className="min-h-[46px] px-4 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <Plus className="w-4 h-4" />
            Add {selectedIds.length > 0 ? selectedIds.length : ''} to trip
          </button>
        </div>
      </div>
    </div>
  );
};
