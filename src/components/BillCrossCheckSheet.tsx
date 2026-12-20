import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  PlusCircle,
  Link2,
  Loader2,
  ScanLine,
  Scale,
  ShoppingBag,
  ChevronDown,
  ChevronUp,
  Plus,
  Minus,
} from 'lucide-react';
import {
  GROCERY_CATEGORIES,
  STANDARD_UNITS,
  type Bill,
  type ShoppingItem,
} from '../types';
import {
  buildBillCrossCheck,
  buildDefaultDecisions,
  type CrossCheckAction,
  type CrossCheckDecision,
  type CrossCheckLineResult,
} from '../lib/billCrossCheck';
import { validateSavedBillMath } from '../lib/billMath';
import { formatDateShort, formatINR, guessCategory } from '../lib/units';
import { StatusBadge } from './StatusBadge';

export interface BillCrossCheckSheetProps {
  open: boolean;
  bill: Bill | null;
  tripItems: ShoppingItem[];
  otherSessionBills: Bill[];
  onClose: () => void;
  onEditBillMath?: (bill: Bill) => void;
  onScanAnotherBill?: () => void;
  onApply: (params: {
    bill: Bill;
    decisions: CrossCheckDecision[];
    summary: ReturnType<typeof buildBillCrossCheck>;
  }) => Promise<void>;
}

function getSmartStep(unit: string): number {
  const u = (unit || '').toLowerCase();
  if (u === 'g' || u === 'ml') return 50;
  if (u === 'kg' || u === 'litre' || u === 'l') return 0.5;
  return 1;
}

function formatQtyNum(n: number): string {
  const r = Math.round(n * 1000) / 1000;
  return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/\.?0+$/, '');
}

export const BillCrossCheckSheet: React.FC<BillCrossCheckSheetProps> = ({
  open,
  bill,
  tripItems,
  otherSessionBills,
  onClose,
  onEditBillMath,
  onScanAnotherBill,
  onApply,
}) => {
  const [decisions, setDecisions] = useState<CrossCheckDecision[]>([]);
  const [applying, setApplying] = useState(false);
  const [showPending, setShowPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const summary = useMemo(() => {
    if (!bill) return null;
    return buildBillCrossCheck({ bill, tripItems, otherSessionBills });
  }, [bill, tripItems, otherSessionBills]);

  const mathCheck = useMemo(() => (bill ? validateSavedBillMath(bill) : null), [bill]);

  useEffect(() => {
    if (!open || !summary) return;
    setDecisions(buildDefaultDecisions(summary));
    setError(null);
    setShowPending(false);
  }, [open, bill?.id, summary?.rows.length]);

  if (!open || !bill || !summary) return null;

  const getDecision = (lineIndex: number): CrossCheckDecision | undefined =>
    decisions.find((d) => d.lineIndex === lineIndex);

  const patchDecision = (lineIndex: number, patch: Partial<CrossCheckDecision>) => {
    setDecisions((prev) =>
      prev.map((d) => (d.lineIndex === lineIndex ? { ...d, ...patch } : d)),
    );
  };

  const qtyIssueRows = summary.rows.filter(
    (r) => r.category === 'qty_less' || r.category === 'qty_more' || r.category === 'unit_mismatch',
  );
  const additionalRows = summary.rows.filter((r) => r.category === 'additional');
  const exactRows = summary.rows.filter((r) => r.category === 'exact_match');

  const unresolvedCount = decisions.filter((d) => !d.resolved).length;
  const updateCount = decisions.filter(
    (d) =>
      d.resolved &&
      (d.action === 'update_purchased' ||
        d.action === 'update_partial' ||
        (d.action === 'link_existing' && Boolean(d.targetItemId))),
  ).length;
  const addExtraCount = decisions.filter(
    (d) => d.resolved && d.action === 'add_extra' && (d.name || '').trim().length > 0,
  ).length;
  const ignoredCount = decisions.filter((d) => d.resolved && d.action === 'skip').length;
  const canSubmit = !applying && unresolvedCount === 0 && (decisions.length === 0 || updateCount + addExtraCount + ignoredCount > 0);

  const handleApply = async () => {
    setError(null);
    if (unresolvedCount > 0) {
      setError(`Choose Add or Less for the ${unresolvedCount} pending item${unresolvedCount === 1 ? '' : 's'} first.`);
      return;
    }

    for (const d of decisions) {
      if (d.action === 'add_extra') {
        if (!(d.name || '').trim()) {
          setError('Enter a name for every extra item, or switch it to Don’t add.');
          return;
        }
        if (!(Number(d.quantity) > 0)) {
          setError(`Enter a valid quantity (> 0) for extra item "${d.name}".`);
          return;
        }
      }
      if (d.action === 'link_existing' && !d.targetItemId) {
        setError('Pick a planned item to link, or switch to Add extra / Don’t add.');
        return;
      }
      if (d.action === 'update_purchased' || d.action === 'update_partial') {
        const effQty = d.overrideTotalQty !== undefined ? d.overrideTotalQty : d.quantity;
        if (!(Number(effQty) > 0)) {
          setError('Quantity must be greater than 0 — or choose "Don’t add (keep existing)" if it was a duplicate.');
          return;
        }
      }
    }

    setApplying(true);
    try {
      await onApply({ bill, decisions, summary });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update trip from this bill.');
    } finally {
      setApplying(false);
    }
  };

  const renderQtyStepper = (
    val: number,
    unit: string,
    onChange: (nextVal: number) => void,
    min = 0,
  ) => {
    const step = getSmartStep(unit);
    return (
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onChange(Math.max(min, Number((val - step).toFixed(3))))}
          aria-label="Less quantity"
          className="min-h-[38px] min-w-[34px] rounded-lg bg-[#FAF6F0] dark:bg-[#24322E] border border-black/10 dark:border-white/10 flex items-center justify-center text-[#1A2421] dark:text-[#F4F1EA] cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <input
          type="number"
          inputMode="decimal"
          min={min}
          step="any"
          value={val}
          onChange={(e) => onChange(Math.max(min, Number(e.target.value) || 0))}
          className="w-full min-h-[38px] px-2 rounded-lg bg-white dark:bg-[#151E1B] border border-black/10 dark:border-white/15 text-xs font-bold tabular-nums text-center"
        />
        <button
          type="button"
          onClick={() => onChange(Number((val + step).toFixed(3)))}
          aria-label="Add quantity"
          className="min-h-[38px] min-w-[34px] rounded-lg bg-[#FAF6F0] dark:bg-[#24322E] border border-black/10 dark:border-white/10 flex items-center justify-center text-[#1A2421] dark:text-[#F4F1EA] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  const renderIssueRow = (r: CrossCheckLineResult) => {
    const d = getDecision(r.lineIndex);
    if (!d) return null;

    const lineQty =
      r.convertedBilledQty !== null && r.convertedBilledQty > 0 ? r.convertedBilledQty : r.billedQty || 1;
    const lineRupees = Number(
      (Number(r.line.totalPrice) || (Number(r.line.unitPrice) || 0) * r.billedQty).toFixed(2),
    );
    const isAddSelected = d.resolved && d.choiceMode === 'add';
    const isLessSelected = d.resolved && d.choiceMode === 'less';
    const isIgnored = d.resolved && d.action === 'skip';

    const badgeTone = r.duplicateRisk
      ? 'error'
      : r.category === 'qty_less'
      ? 'in_progress'
      : 'pending';
    const badgeLabel = r.duplicateRisk
      ? 'Possible duplicate'
      : r.category === 'qty_less'
      ? 'Less qty'
      : r.category === 'qty_more'
      ? 'Extra qty'
      : 'Unit mismatch';

    const chooseAdd = () => {
      patchDecision(r.lineIndex, {
        resolved: true,
        choiceMode: 'add',
        action: 'update_purchased',
        targetItemId: r.matchedItem?.id,
        targetStatus: 'purchased',
        overrideTotalQty: undefined,
        overrideTotalAmount: undefined,
        quantity: Number(lineQty.toFixed(3)),
        unit: r.plannedUnit,
        totalPrice: lineRupees,
      });
    };

    const chooseAddSeparate = () => {
      patchDecision(r.lineIndex, {
        resolved: true,
        choiceMode: 'add',
        action: 'add_extra',
        overrideTotalQty: undefined,
        overrideTotalAmount: undefined,
        name: `${r.line.name.trim()}${bill.shopName ? ` (${bill.shopName})` : ''}`,
        category: r.line.category || guessCategory(r.line.name),
        quantity: Math.max(0.001, r.billedQty || 1),
        unit: r.billedUnit,
        totalPrice: lineRupees,
      });
    };

    const chooseLess = () => {
      if (r.category === 'qty_less') {
        // Mark partial for the billed amount (user can toggle Done with less too)
        patchDecision(r.lineIndex, {
          resolved: true,
          choiceMode: 'less',
          action: 'update_partial',
          targetItemId: r.matchedItem?.id,
          targetStatus: 'partial',
          overrideTotalQty: undefined,
          overrideTotalAmount: undefined,
          quantity: Number(lineQty.toFixed(3)),
          unit: r.plannedUnit,
          totalPrice: lineRupees,
        });
      } else if (r.duplicateRisk) {
        // Default Less on duplicate risk: don't double count (keep prior billed qty cleanly)
        patchDecision(r.lineIndex, {
          resolved: true,
          choiceMode: 'less',
          action: 'skip',
          overrideTotalQty: undefined,
          overrideTotalAmount: undefined,
        });
      } else if (r.category === 'qty_more') {
        // Bought extra or reducing down to planned quantity
        const lowerTarget = Math.max(0.5, r.plannedQty || lineQty);
        patchDecision(r.lineIndex, {
          resolved: true,
          choiceMode: 'less',
          action: 'update_purchased',
          targetItemId: r.matchedItem?.id,
          targetStatus: 'purchased',
          overrideTotalQty: r.priorBillsQty > 0 ? lowerTarget : undefined,
          overrideTotalAmount: r.priorBillsQty > 0 ? r.priorBillsTotal : undefined,
          quantity: Number(lowerTarget.toFixed(3)),
          unit: r.plannedUnit,
          totalPrice: lineRupees,
        });
      } else {
        // unit_mismatch + Less => Partial
        patchDecision(r.lineIndex, {
          resolved: true,
          choiceMode: 'less',
          action: 'update_partial',
          targetItemId: r.matchedItem?.id,
          targetStatus: 'partial',
          overrideTotalQty: undefined,
          overrideTotalAmount: undefined,
          quantity: Number(lineQty.toFixed(3)),
          unit: r.plannedUnit,
          totalPrice: lineRupees,
        });
      }
    };

    const chooseReduceTotal = () => {
      const targetQty = Math.max(0.5, r.plannedQty || r.priorBillsQty || lineQty);
      patchDecision(r.lineIndex, {
        resolved: true,
        choiceMode: 'less',
        action: 'update_purchased',
        targetItemId: r.matchedItem?.id,
        targetStatus: 'purchased',
        overrideTotalQty: Number(targetQty.toFixed(3)),
        overrideTotalAmount: Number((r.priorBillsTotal || lineRupees).toFixed(2)),
        quantity: Number(lineQty.toFixed(3)),
        unit: r.plannedUnit,
        totalPrice: lineRupees,
      });
    };

    return (
      <div
        key={r.lineIndex}
        className={`rounded-2xl p-3.5 border space-y-3 transition-colors ${
          !d.resolved
            ? 'bg-white border-amber-400 shadow-sm dark:bg-[#192320] dark:border-amber-400/60'
            : isIgnored
            ? 'bg-slate-50 border-slate-200 dark:bg-slate-800/40 dark:border-slate-700'
            : 'bg-emerald-50/60 border-emerald-300 dark:bg-emerald-500/10 dark:border-emerald-400/35'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA]">
                {r.matchedItem?.name}
              </p>
              <StatusBadge
                tone={badgeTone}
                label={badgeLabel}
                iconVariant="alert"
              />
            </div>
            <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] mt-0.5 tabular-nums">
              Plan: {formatQtyNum(r.plannedQty)} {r.plannedUnit}
              {r.priorBillsQty > 0 ? ` · Earlier bills: ${formatQtyNum(r.priorBillsQty)} ${r.plannedUnit}` : ''}
              {` · This bill: ${formatQtyNum(r.billedQty)} ${r.billedUnit} (${formatINR(lineRupees, true)})`}
            </p>
            <p className="text-[11px] font-medium text-[#1A2421] dark:text-[#E5EBF3] mt-1">
              {r.message}
            </p>
          </div>
          <span
            className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1 ${
              !d.resolved
                ? 'bg-[#E5E7EB] text-[#6B7280] dark:bg-[#2A333D] dark:text-[#9CA3AF]'
                : isIgnored
                ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200'
            }`}
          >
            {!d.resolved ? (
              'Pick Add or Less'
            ) : isIgnored ? (
              'Kept existing'
            ) : (
              <>
                <CheckCircle2 className="w-3 h-3" />
                Ready to update
              </>
            )}
          </span>
        </div>

        {/* Clear Add / Less Task Buttons (replaces passive Skip checkbox) */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={chooseAdd}
            className={`min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer border transition-colors ${
              isAddSelected
                ? 'bg-[#0A5C48] text-white border-[#0A5C48]'
                : 'bg-[#FAF6F0] dark:bg-[#24322E] text-[#1A2421] dark:text-[#F4F1EA] border-black/10 dark:border-white/10 hover:border-[#0A5C48]/50'
            }`}
          >
            <Plus className="w-4 h-4 shrink-0" />
            {r.duplicateRisk || r.category === 'qty_more'
              ? `Add (+${formatQtyNum(lineQty)} ${r.plannedUnit})`
              : r.category === 'qty_less'
              ? 'Add / Edit qty'
              : 'Add to trip'}
          </button>

          <button
            type="button"
            onClick={chooseLess}
            className={`min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer border transition-colors ${
              isLessSelected
                ? 'bg-amber-700 text-white border-amber-700 dark:bg-amber-500 dark:text-amber-950'
                : 'bg-[#FAF6F0] dark:bg-[#24322E] text-[#1A2421] dark:text-[#F4F1EA] border-black/10 dark:border-white/10 hover:border-amber-500/60'
            }`}
          >
            <Minus className="w-4 h-4 shrink-0" />
            {r.duplicateRisk
              ? 'Less / Don’t add'
              : r.category === 'qty_less'
              ? `Less (Partial ${formatQtyNum(lineQty)})`
              : 'Less / Reduce qty'}
          </button>
        </div>

        {/* Smart sub-options & stepper after user picks Add or Less */}
        {isAddSelected && (
          <div className="space-y-2.5 pt-2 border-t border-black/8 dark:border-white/10">
            {(r.duplicateRisk || r.category === 'qty_more') && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={chooseAdd}
                  className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                    d.action !== 'add_extra'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-white dark:bg-[#151E1B] text-[#5B6472] border border-black/10 dark:border-white/10'
                  }`}
                >
                  Combine with {r.matchedItem?.name} (total {formatQtyNum(r.priorBillsQty + d.quantity)} {r.plannedUnit})
                </button>
                <button
                  type="button"
                  onClick={chooseAddSeparate}
                  className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                    d.action === 'add_extra'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-white dark:bg-[#151E1B] text-[#5B6472] border border-black/10 dark:border-white/10'
                  }`}
                >
                  Add as separate extra item
                </button>
              </div>
            )}

            <div className="grid grid-cols-12 gap-2 items-end">
              <div className="col-span-6 sm:col-span-5">
                <label className="block text-[10px] font-semibold text-[#5B6472] mb-0.5">
                  {d.action === 'add_extra' ? `Extra qty (${d.unit})` : `Add qty (${r.plannedUnit})`}
                </label>
                {renderQtyStepper(
                  d.quantity,
                  d.unit,
                  (next) => patchDecision(r.lineIndex, { quantity: next }),
                  0.001,
                )}
              </div>
              <div className="col-span-6 sm:col-span-4">
                <label className="block text-[10px] font-semibold text-[#5B6472] mb-0.5">
                  Amount (₹)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={d.totalPrice}
                  onChange={(e) =>
                    patchDecision(r.lineIndex, { totalPrice: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full min-h-[38px] px-2.5 rounded-lg bg-white dark:bg-[#151E1B] border border-black/10 dark:border-white/15 text-xs font-bold tabular-nums"
                />
              </div>
              {d.action !== 'add_extra' && (
                <div className="col-span-12 sm:col-span-3">
                  <label className="block text-[10px] font-semibold text-[#5B6472] mb-0.5">
                    Status
                  </label>
                  <select
                    value={d.action === 'update_partial' ? 'update_partial' : 'update_purchased'}
                    onChange={(e) => {
                      const nextAction = e.target.value as CrossCheckAction;
                      patchDecision(r.lineIndex, {
                        action: nextAction,
                        targetStatus: nextAction === 'update_partial' ? 'partial' : 'purchased',
                      });
                    }}
                    className="w-full min-h-[38px] px-2 rounded-lg bg-white dark:bg-[#151E1B] border border-black/10 dark:border-white/15 text-xs font-semibold"
                  >
                    <option value="update_purchased">Purchased</option>
                    <option value="update_partial">Partial</option>
                  </select>
                </div>
              )}
            </div>
          </div>
        )}

        {isLessSelected && (
          <div className="space-y-2.5 pt-2 border-t border-black/8 dark:border-white/10">
            {(r.duplicateRisk || r.priorBillsQty > 0) && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    patchDecision(r.lineIndex, {
                      resolved: true,
                      choiceMode: 'less',
                      action: 'skip',
                      overrideTotalQty: undefined,
                      overrideTotalAmount: undefined,
                    })
                  }
                  className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                    d.action === 'skip'
                      ? 'bg-amber-800 text-white'
                      : 'bg-white dark:bg-[#151E1B] text-[#5B6472] border border-black/10 dark:border-white/10'
                  }`}
                >
                  Duplicate — don’t add (keep {formatQtyNum(r.priorBillsQty)} {r.plannedUnit})
                </button>
                <button
                  type="button"
                  onClick={chooseReduceTotal}
                  className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                    d.action !== 'skip'
                      ? 'bg-amber-800 text-white'
                      : 'bg-white dark:bg-[#151E1B] text-[#5B6472] border border-black/10 dark:border-white/10'
                  }`}
                >
                  Adjust total qty down
                </button>
              </div>
            )}

            {r.category === 'qty_less' && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    patchDecision(r.lineIndex, {
                      action: 'update_partial',
                      targetStatus: 'partial',
                    })
                  }
                  className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                    d.action === 'update_partial'
                      ? 'bg-amber-800 text-white'
                      : 'bg-white dark:bg-[#151E1B] text-[#5B6472] border border-black/10 dark:border-white/10'
                  }`}
                >
                  Partial (buy rest later)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    patchDecision(r.lineIndex, {
                      action: 'update_purchased',
                      targetStatus: 'purchased',
                    })
                  }
                  className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                    d.action === 'update_purchased'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-white dark:bg-[#151E1B] text-[#5B6472] border border-black/10 dark:border-white/10'
                  }`}
                >
                  Bought less — mark Done
                </button>
              </div>
            )}

            {d.action !== 'skip' && (
              <div className="grid grid-cols-12 gap-2 items-end">
                <div className="col-span-6">
                  <label className="block text-[10px] font-semibold text-[#5B6472] mb-0.5">
                    {d.overrideTotalQty !== undefined
                      ? `Final total (${r.plannedUnit})`
                      : `Bought qty (${r.plannedUnit})`}
                  </label>
                  {renderQtyStepper(
                    d.overrideTotalQty !== undefined ? d.overrideTotalQty : d.quantity,
                    r.plannedUnit,
                    (next) =>
                      patchDecision(
                        r.lineIndex,
                        d.overrideTotalQty !== undefined
                          ? { overrideTotalQty: next }
                          : { quantity: next },
                      ),
                    0.001,
                  )}
                </div>
                <div className="col-span-6">
                  <label className="block text-[10px] font-semibold text-[#5B6472] mb-0.5">
                    {d.overrideTotalQty !== undefined ? 'Final total (₹)' : 'Bill line ₹'}
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={
                      d.overrideTotalAmount !== undefined ? d.overrideTotalAmount : d.totalPrice
                    }
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      patchDecision(
                        r.lineIndex,
                        d.overrideTotalQty !== undefined
                          ? { overrideTotalAmount: val }
                          : { totalPrice: val },
                      );
                    }}
                    className="w-full min-h-[38px] px-2.5 rounded-lg bg-white dark:bg-[#151E1B] border border-black/10 dark:border-white/15 text-xs font-bold tabular-nums"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderExactRow = (r: CrossCheckLineResult) => {
    const d = getDecision(r.lineIndex);
    if (!d) return null;
    const ignored = d.action === 'skip';

    return (
      <div
        key={r.lineIndex}
        className={`rounded-2xl p-3.5 border space-y-2.5 transition-opacity ${
          ignored
            ? 'bg-slate-50 border-slate-200 dark:bg-slate-800/40 dark:border-slate-700 opacity-70'
            : 'bg-emerald-50/60 border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-400/25'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA]">
                {r.matchedItem?.name}
              </p>
              <StatusBadge tone="completed" label="Exact match" />
            </div>
            <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] mt-0.5 tabular-nums">
              Bill line: “{r.line.name}” · {r.billedQty} {r.billedUnit} · {formatINR(d.totalPrice, true)}
            </p>
            <p className="text-[11px] font-medium text-[#1A2421] dark:text-[#E5EBF3] mt-1">
              {r.message}
            </p>
          </div>
          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold shrink-0 cursor-pointer pt-0.5">
            <input
              type="checkbox"
              checked={!ignored}
              onChange={(e) =>
                patchDecision(r.lineIndex, {
                  resolved: true,
                  choiceMode: e.target.checked ? 'add' : 'ignore',
                  action: e.target.checked ? 'update_purchased' : 'skip',
                })
              }
              className="w-4 h-4 accent-[#0A5C48]"
            />
            <span>{ignored ? 'Don’t update' : 'Update'}</span>
          </label>
        </div>

        {!ignored && (
          <div className="grid grid-cols-12 gap-2 items-end pt-2 border-t border-black/5 dark:border-white/10">
            <div className="col-span-5">
              <label className="block text-[10px] font-semibold text-[#5B6472] mb-0.5">
                Qty ({r.plannedUnit})
              </label>
              {renderQtyStepper(
                d.quantity,
                r.plannedUnit,
                (next) => patchDecision(r.lineIndex, { quantity: next }),
                0.001,
              )}
            </div>
            <div className="col-span-4">
              <label className="block text-[10px] font-semibold text-[#5B6472] mb-0.5">
                Bill line ₹
              </label>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={d.totalPrice}
                onChange={(e) =>
                  patchDecision(r.lineIndex, { totalPrice: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full min-h-[38px] px-2.5 rounded-lg bg-white dark:bg-[#151E1B] border border-black/10 dark:border-white/15 text-xs font-bold tabular-nums"
              />
            </div>
            <div className="col-span-3">
              <label className="block text-[10px] font-semibold text-[#5B6472] mb-0.5">
                Mark as
              </label>
              <select
                value={d.action === 'update_partial' ? 'update_partial' : 'update_purchased'}
                onChange={(e) => {
                  const nextAction = e.target.value as CrossCheckAction;
                  patchDecision(r.lineIndex, {
                    action: nextAction,
                    targetStatus: nextAction === 'update_partial' ? 'partial' : 'purchased',
                  });
                }}
                className="w-full min-h-[38px] px-1.5 rounded-lg bg-white dark:bg-[#151E1B] border border-black/10 dark:border-white/15 text-xs font-semibold"
              >
                <option value="update_purchased">Purchased</option>
                <option value="update_partial">Partial</option>
              </select>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderAdditionalRow = (r: CrossCheckLineResult) => {
    const d = getDecision(r.lineIndex);
    if (!d) return null;
    const isAdd = d.resolved && d.action === 'add_extra';
    const isLink = d.resolved && d.action === 'link_existing';
    const isIgnored = d.resolved && d.action === 'skip';

    return (
      <div
        key={r.lineIndex}
        className={`rounded-2xl p-3.5 border space-y-2.5 ${
          !d.resolved
            ? 'bg-white border-amber-400 shadow-sm dark:bg-[#192320] dark:border-amber-400/60'
            : isIgnored
            ? 'bg-slate-50 border-slate-200 dark:bg-slate-800/40 dark:border-slate-700'
            : 'bg-amber-50/75 border-amber-200 dark:bg-amber-500/10 dark:border-amber-400/30'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA]">
                {r.line.name}
              </p>
              <StatusBadge tone="pending" label="Additional purchase" iconVariant="alert" />
            </div>
            <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] mt-0.5 tabular-nums">
              {r.billedQty} {r.billedUnit} · {formatINR(d.totalPrice, true)} · Not on your planned list
            </p>
          </div>
          <span
            className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold ${
              !d.resolved
                ? 'bg-[#E5E7EB] text-[#6B7280] dark:bg-[#2A333D] dark:text-[#9CA3AF]'
                : isIgnored
                ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200'
            }`}
          >
            {!d.resolved ? 'Action needed' : isIgnored ? 'Excluded' : 'Ready'}
          </span>
        </div>

        {/* 3-way smart selector: Add / Link / Don't add (no Skip) */}
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() =>
              patchDecision(r.lineIndex, {
                resolved: true,
                choiceMode: 'add',
                action: 'add_extra',
                name: d.name || r.line.name,
                category: d.category || guessCategory(r.line.name),
                quantity: d.quantity > 0 ? d.quantity : r.billedQty || 1,
                unit: d.unit || r.billedUnit,
              })
            }
            className={`min-h-[38px] px-2 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer border ${
              isAdd
                ? 'bg-[#0A5C48] text-white border-[#0A5C48]'
                : 'bg-[#FAF6F0] dark:bg-[#151E1B] text-[#1A2421] dark:text-[#F4F1EA] border-black/10 dark:border-white/10'
            }`}
          >
            <PlusCircle className="w-3.5 h-3.5 shrink-0" />
            Add extra
          </button>
          <button
            type="button"
            onClick={() =>
              patchDecision(r.lineIndex, {
                resolved: true,
                choiceMode: 'link',
                action: 'link_existing',
                targetItemId: d.targetItemId || '',
                targetStatus: 'purchased',
              })
            }
            className={`min-h-[38px] px-2 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer border ${
              isLink
                ? 'bg-blue-700 text-white border-blue-700'
                : 'bg-[#FAF6F0] dark:bg-[#151E1B] text-[#1A2421] dark:text-[#F4F1EA] border-black/10 dark:border-white/10'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            Link item
          </button>
          <button
            type="button"
            onClick={() =>
              patchDecision(r.lineIndex, {
                resolved: true,
                choiceMode: 'less',
                action: 'skip',
              })
            }
            className={`min-h-[38px] px-2 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer border ${
              isIgnored
                ? 'bg-slate-600 text-white border-slate-600'
                : 'bg-[#FAF6F0] dark:bg-[#151E1B] text-[#1A2421] dark:text-[#F4F1EA] border-black/10 dark:border-white/10'
            }`}
          >
            <Minus className="w-3.5 h-3.5 shrink-0" />
            Don’t add
          </button>
        </div>

        {isAdd && (
          <div className="grid grid-cols-12 gap-2 pt-1">
            <input
              type="text"
              value={d.name || ''}
              onChange={(e) => patchDecision(r.lineIndex, { name: e.target.value })}
              placeholder="Item name"
              aria-label="Additional item name"
              className="col-span-12 sm:col-span-5 min-h-[38px] px-2.5 rounded-lg bg-white dark:bg-[#151E1B] border border-black/10 dark:border-white/15 text-xs font-semibold"
            />
            <div className="col-span-6 sm:col-span-3">
              {renderQtyStepper(
                d.quantity,
                d.unit,
                (next) => patchDecision(r.lineIndex, { quantity: next }),
                0.001,
              )}
            </div>
            <select
              value={d.unit}
              onChange={(e) => patchDecision(r.lineIndex, { unit: e.target.value })}
              aria-label="Additional item unit"
              className="col-span-3 sm:col-span-2 min-h-[38px] px-1.5 rounded-lg bg-white dark:bg-[#151E1B] border border-black/10 dark:border-white/15 text-xs"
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
              value={d.totalPrice}
              onChange={(e) =>
                patchDecision(r.lineIndex, { totalPrice: Math.max(0, Number(e.target.value) || 0) })
              }
              aria-label="Additional item price"
              className="col-span-3 sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-white dark:bg-[#151E1B] border border-black/10 dark:border-white/15 text-xs font-bold tabular-nums"
            />
            <select
              value={d.category || 'Grocery & Staples'}
              onChange={(e) => patchDecision(r.lineIndex, { category: e.target.value })}
              aria-label="Additional item category"
              className="col-span-12 min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-[#151E1B] border border-black/10 dark:border-white/15 text-xs text-[#5B6472]"
            >
              {GROCERY_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        )}

        {isLink && (
          <div className="space-y-1.5 pt-1">
            <select
              value={d.targetItemId || ''}
              onChange={(e) => {
                const chosen = tripItems.find((si) => si.id === e.target.value);
                patchDecision(r.lineIndex, {
                  targetItemId: e.target.value,
                  unit: chosen?.unit || d.unit,
                });
              }}
              className="w-full min-h-[40px] px-2.5 rounded-lg bg-white dark:bg-[#151E1B] border border-blue-300 dark:border-blue-400/40 text-xs font-semibold"
            >
              <option value="">Select planned item to link…</option>
              {tripItems.map((si) => (
                <option key={si.id} value={si.id}>
                  {si.name} (Plan {si.quantity} {si.unit} · {si.status === 'pending' ? 'Pending' : si.status})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-[#5B6472]">
              Use this when the bill prints a brand or local name for an item already on your list.
            </p>
          </div>
        )}
      </div>
    );
  };

  const billBadgeLabel = mathCheck
    ? mathCheck.status === 'passed'
      ? 'Bill OK'
      : mathCheck.varianceLevel === 'minor'
      ? `Small diff ${mathCheck.difference > 0 ? '+' : ''}₹${mathCheck.difference.toFixed(2)}`
      : `Check total ${mathCheck.difference > 0 ? '+' : ''}₹${mathCheck.difference.toFixed(2)}`
    : null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cross-check bill and update trip"
        className="w-full sm:max-w-2xl bg-[#FAF6F0] dark:bg-[#151E1B] rounded-t-3xl sm:rounded-3xl max-h-[93vh] flex flex-col shadow-2xl overflow-hidden"
      >
        <div className="sm:hidden w-10 h-1.5 bg-[#1A2421]/15 dark:bg-white/20 rounded-full mx-auto mt-3 shrink-0" />

        {/* Header */}
        <div className="px-5 py-4 flex items-start justify-between gap-3 border-b border-[#1A2421]/8 dark:border-white/10 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-[#1A2421] dark:text-[#F4F1EA]">
                Cross-check &amp; update trip
              </h2>
              {mathCheck && billBadgeLabel && (
                <StatusBadge
                  tone={
                    mathCheck.status === 'passed'
                      ? 'completed'
                      : mathCheck.varianceLevel === 'minor'
                      ? 'pending'
                      : 'error'
                  }
                  label={billBadgeLabel}
                />
              )}
            </div>
            <p className="text-xs text-[#5C6B66] dark:text-[#A3B3AE] mt-0.5 tabular-nums">
              {bill.shopName || 'Store'} · {formatDateShort(bill.purchaseDate)} ·{' '}
              <strong>{formatINR(bill.totalAmount, true)}</strong> · {summary.rows.length} line{summary.rows.length === 1 ? '' : 's'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cross-check"
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#5C6B66] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
          {mathCheck && mathCheck.varianceLevel === 'major' && (
            <div className="rounded-2xl bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-400/35 p-3.5 text-xs text-red-900 dark:text-red-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  This bill has a large total difference ({mathCheck.difference > 0 ? '+' : ''}₹{mathCheck.difference.toFixed(2)}). Check the bill photo before finishing your trip.
                </span>
              </div>
              {onEditBillMath && (
                <button
                  type="button"
                  onClick={() => onEditBillMath(bill)}
                  className="min-h-[34px] px-3 rounded-lg bg-red-600 text-white font-bold shrink-0 cursor-pointer"
                >
                  Check bill
                </button>
              )}
            </div>
          )}

          {/* Summary counts strip */}
          <div className="flex flex-wrap items-center gap-2">
            {summary.exactCount > 0 && (
              <StatusBadge tone="completed" label="Exact match" count={summary.exactCount} />
            )}
            {unresolvedCount > 0 && (
              <StatusBadge
                tone="pending"
                label="Needs choice"
                count={unresolvedCount}
                iconVariant="alert"
              />
            )}
            {summary.duplicateRiskCount > 0 && (
              <StatusBadge
                tone="error"
                label="Duplicate risk"
                count={summary.duplicateRiskCount}
              />
            )}
            {summary.stillPendingItems.length > 0 && (
              <StatusBadge
                tone="not_started"
                label="Not on this bill"
                count={summary.stillPendingItems.length}
              />
            )}
          </div>

          {summary.rows.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#192320] p-6 text-center space-y-2">
              <ShoppingBag className="w-8 h-8 mx-auto text-[#5B6472]" />
              <p className="text-sm font-bold">No item lines found on this bill</p>
              <p className="text-xs text-[#5B6472]">
                Edit the bill to add line items if you want automatic checklist syncing.
              </p>
            </div>
          ) : (
            <>
              {/* 1. Quantity / Unit Checks */}
              {qtyIssueRows.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center gap-1.5">
                    <Scale className="w-4 h-4 text-amber-700 dark:text-amber-300" />
                    <h3 className="text-xs font-extrabold uppercase tracking-wide text-amber-900 dark:text-amber-200">
                      Check &amp; choose Add or Less ({qtyIssueRows.length})
                    </h3>
                  </div>
                  <div className="space-y-2.5">{qtyIssueRows.map(renderIssueRow)}</div>
                </section>
              )}

              {/* 2. Additional Purchases */}
              {additionalRows.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-300" />
                      <h3 className="text-xs font-extrabold uppercase tracking-wide text-amber-900 dark:text-amber-200">
                        Additional purchases ({additionalRows.length})
                      </h3>
                    </div>
                    {additionalRows.some((r) => !getDecision(r.lineIndex)?.resolved) && (
                      <button
                        type="button"
                        onClick={() => {
                          setDecisions((prev) =>
                            prev.map((d) => {
                              const row = additionalRows.find((r) => r.lineIndex === d.lineIndex);
                              if (!row || d.resolved) return d;
                              return {
                                ...d,
                                resolved: true,
                                choiceMode: 'add',
                                action: 'add_extra',
                                name: d.name || row.line.name,
                                category: d.category || guessCategory(row.line.name),
                                quantity: d.quantity > 0 ? d.quantity : row.billedQty || 1,
                                unit: d.unit || row.billedUnit,
                              };
                            }),
                          );
                        }}
                        className="min-h-[30px] px-2.5 rounded-lg bg-[#0A5C48]/10 text-[#0A5C48] dark:text-[#5FD1B6] text-[11px] font-bold cursor-pointer"
                      >
                        + Add all extra
                      </button>
                    )}
                  </div>
                  <div className="space-y-2.5">{additionalRows.map(renderAdditionalRow)}</div>
                </section>
              )}

              {/* 3. Exact Matches */}
              {exactRows.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
                    <h3 className="text-xs font-extrabold uppercase tracking-wide text-emerald-900 dark:text-emerald-200">
                      Exact matches ready to update ({exactRows.length})
                    </h3>
                  </div>
                  <div className="space-y-2.5">{exactRows.map(renderExactRow)}</div>
                </section>
              )}

              {/* 4. Still pending items */}
              {summary.stillPendingItems.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-[#192320] border border-[#1A2421]/8 dark:border-white/10 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowPending((v) => !v)}
                    className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold text-[#5B6472] dark:text-[#9CA7B5] cursor-pointer"
                  >
                    <span>
                      {summary.stillPendingItems.length} planned item{summary.stillPendingItems.length === 1 ? '' : 's'} not on this bill (stays Pending for another bill)
                    </span>
                    {showPending ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                  {showPending && (
                    <div className="px-4 pb-3 pt-1 border-t border-[#1A2421]/6 dark:border-white/8 text-xs text-[#5B6472] dark:text-[#9CA7B5] space-y-1">
                      {summary.stillPendingItems.map((si) => (
                        <p key={si.id} className="tabular-nums">
                          • {si.name} ({si.quantity} {si.unit})
                        </p>
                      ))}
                      {onScanAnotherBill && (
                        <button
                          type="button"
                          onClick={onScanAnotherBill}
                          className="mt-2 min-h-[34px] px-3 rounded-lg bg-[#0A5C48]/10 text-[#0A5C48] dark:text-[#5FD1B6] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <ScanLine className="w-3.5 h-3.5" />
                          Scan another bill for these items
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {error && (
            <div role="alert" className="rounded-xl bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-400/35 p-3 text-xs font-semibold text-red-900 dark:text-red-200">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 bg-white dark:bg-[#192320] border-t border-[#1A2421]/8 dark:border-white/10 space-y-2.5 pb-safe shrink-0">
          <p className="text-[11px] font-semibold text-center tabular-nums">
            {unresolvedCount > 0 ? (
              <span className="text-amber-800 dark:text-amber-300">
                Choose Add or Less for {unresolvedCount} pending item{unresolvedCount === 1 ? '' : 's'} above to enable Update
              </span>
            ) : (
              <span className="text-[#5B6472] dark:text-[#9CA7B5]">
                Ready: update {updateCount} item{updateCount === 1 ? '' : 's'}
                {addExtraCount > 0 ? ` · add ${addExtraCount} extra` : ''}
                {ignoredCount > 0 ? ` · keep ${ignoredCount} unchanged` : ''}
              </span>
            )}
          </p>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={applying}
              className="min-h-[48px] px-4 rounded-xl bg-[#FAF6F0] dark:bg-[#24322E] text-sm font-semibold text-[#1A2421] dark:text-[#F4F1EA] cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => void handleApply()}
              disabled={!canSubmit}
              className={`flex-1 min-h-[48px] px-5 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors ${
                canSubmit
                  ? 'bg-[#0A5C48] hover:bg-[#074335] text-white cursor-pointer'
                  : 'bg-[#E5E7EB] dark:bg-[#2A333D] text-[#6B7280] dark:text-[#9CA3AF] cursor-not-allowed'
              }`}
            >
              {applying ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              {unresolvedCount > 0
                ? 'Update (choose Add / Less first)'
                : updateCount + addExtraCount === 0 && ignoredCount > 0
                ? 'Save choices'
                : 'Apply & update trip'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
