import React, { useEffect, useState } from 'react';
import { AlertTriangle, HardDrive, Loader2, Trash2, X } from 'lucide-react';
import type { ShoppingSession } from '../types';
import { formatDateShort, formatINR } from '../lib/units';

interface DeleteTripModalProps {
  open: boolean;
  trip: ShoppingSession | null;
  billCount: number;
  driveBillCount: number;
  driveConnected: boolean;
  itemCount?: number;
  onClose: () => void;
  onConfirm: (opts: { deleteDriveFiles: boolean }) => Promise<void>;
}

export const DeleteTripModal: React.FC<DeleteTripModalProps> = ({
  open,
  trip,
  billCount,
  driveBillCount,
  driveConnected,
  itemCount,
  onClose,
  onConfirm,
}) => {
  const [deleteDriveFiles, setDeleteDriveFiles] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDeleteDriveFiles(false);
      setBusy(false);
      setError(null);
    }
  }, [open, trip?.id]);

  if (!open || !trip) return null;

  const isCompleted = trip.status === 'completed';

  const handleConfirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm({ deleteDriveFiles: driveConnected && driveBillCount > 0 && deleteDriveFiles });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete trip. Please try again.');
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-trip-title"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md bg-white dark:bg-[#192320] rounded-3xl p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="delete-trip-title"
                className="text-base font-extrabold text-[#111827] dark:text-[#F3F6FA]"
              >
                Delete {isCompleted ? 'completed' : 'unfinished'} trip?
              </h2>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5]">
                Please review what will be removed
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#5B6472] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-2xl bg-red-50 border border-red-200 dark:bg-red-500/10 dark:border-red-400/25 p-4 space-y-1.5">
          <p className="text-sm font-extrabold text-red-950 dark:text-red-100 break-words">
            {trip.title}
          </p>
          <p className="text-xs text-red-800 dark:text-red-200 tabular-nums">
            {formatDateShort(trip.tripDate)}
            {' · '}
            {isCompleted ? `Completed · ${formatINR(trip.finalActualTotal)}` : `Stage ${trip.stage || 1} of 4 · Unfinished`}
          </p>
          <p className="text-xs text-red-800/90 dark:text-red-200/90 mt-1">
            This will remove the trip record, its purchase snapshots
            {typeof itemCount === 'number' && itemCount > 0 ? ` (${itemCount} tracked items)` : ''}
            , estimate snapshots, and{' '}
            {billCount > 0
              ? `${billCount} linked bill record${billCount === 1 ? '' : 's'} (and its price history entries)`
              : 'linked estimate history'}
            . Your reusable shopping lists are kept safe.
          </p>
        </div>

        {driveBillCount > 0 && (
          <div className="rounded-2xl bg-slate-50 border border-slate-200 dark:bg-slate-800/60 dark:border-slate-700 p-3.5 space-y-2">
            <div className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200">
              <HardDrive className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6] shrink-0 mt-0.5" />
              <span>
                <strong>{driveBillCount}</strong> original receipt file
                {driveBillCount === 1 ? ' is' : 's are'} saved in your personal Google Drive and will{' '}
                <strong>not be deleted</strong> unless you opt in below.
              </span>
            </div>
            {driveConnected && (
              <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteDriveFiles}
                  onChange={(e) => setDeleteDriveFiles(e.target.checked)}
                  className="mt-0.5 accent-red-600"
                />
                <span>
                  Also permanently delete the {driveBillCount} original receipt file
                  {driveBillCount === 1 ? '' : 's'} from my Google Drive
                </span>
              </label>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-500/15 rounded-xl p-3">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConfirm()}
            className="min-h-[44px] px-5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
            Delete trip
          </button>
        </div>
      </div>
    </div>
  );
};
