import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Check,
  CheckCircle2,
  Loader2,
  ChevronDown,
  ChevronUp,
  ScanLine,
  Link2,
} from 'lucide-react';
import type { Bill, ShoppingItem } from '../types';
import {
  buildBillCrossCheck,
  buildDefaultDecisions,
  type CrossCheckDecision,
  type CrossCheckLineResult,
} from '../lib/billCrossCheck';
import { expandGroceryShorthand } from '../lib/groceryShorthand';
import { validateSavedBillMath } from '../lib/billMath';
import { formatDateShort, formatINR, guessCategory } from '../lib/units';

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

function fmtQty(n: number): string {
  const r = Math.round(n * 1000) / 1000;
  return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/\.?0+$/, '');
}

function getLineAmount(r: CrossCheckLineResult): number {
  return Number(
    (Number(r.line.totalPrice) || (Number(r.line.unitPrice) || 0) * (r.billedQty || 0)).toFixed(2),
  );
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
  const [showMatched, setShowMatched] = useState(false);
  const [linkingLineIndex, setLinkingLineIndex] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const summary = useMemo(() => {
    if (!bill) return null;
    return buildBillCrossCheck({ bill, tripItems, otherSessionBills });
  }, [bill, tripItems, otherSessionBills]);

  const mathCheck = useMemo(() => (bill ? validateSavedBillMath(bill) : null), [bill]);

  useEffect(() => {
    if (!open || !summary) return;
    const defaults = buildDefaultDecisions(summary).map((d) => {
      const row = summary.rows.find((r) => r.lineIndex === d.lineIndex);
      if (!row) return { ...d, resolved: true };
      if (row.category === 'additional') {
        const expandedName = expandGroceryShorthand(d.name || row.line.name.trim());
        return {
          ...d,
          name: expandedName,
          resolved: true,
          action: 'add_extra' as const,
          choiceMode: 'add' as const,
        };
      }
      if (row.duplicateRisk) {
        return { ...d, resolved: true, action: 'skip' as const, choiceMode: 'ignore' as const };
      }
      const lineQty =
        row.convertedBilledQty !== null && row.convertedBilledQty > 0
          ? row.convertedBilledQty
          : row.billedQty || 1;
      const lineTotal = getLineAmount(row);
      return {
        ...d,
        resolved: true,
        action: row.category === 'qty_less' ? ('update_partial' as const) : ('update_purchased' as const),
        choiceMode: 'add' as const,
        overrideTotalQty: row.priorBillsQty > 0 ? undefined : lineQty,
        overrideTotalAmount: row.priorBillsQty > 0 ? undefined : lineTotal,
      };
    });
    setDecisions(defaults);
    setShowMatched(false);
    setLinkingLineIndex(null);
    setError(null);
  }, [open, bill?.id, summary?.rows.length]);

  const matchedRows = useMemo(
    () => (summary ? summary.rows.filter((r) => r.category === 'exact_match' && !r.duplicateRisk) : []),
    [summary],
  );
  const checkRows = useMemo(
    () => (summary ? summary.rows.filter((r) => !(r.category === 'exact_match' && !r.duplicateRisk)) : []),
    [summary],
  );

  // Simple live totals for the header strip & footer preview
  const liveStats = useMemo(() => {
    let updatingCount = 0;
    let addingCount = 0;
    let skippingCount = 0;
    let selectedTotal = 0;
    for (const r of summary?.rows || []) {
      const d = decisions.find((x) => x.lineIndex === r.lineIndex);
      if (!d) continue;
      const amt = getLineAmount(r);
      if (d.action === 'skip') {
        skippingCount += 1;
      } else if (d.action === 'add_extra') {
        addingCount += 1;
        selectedTotal += amt;
      } else {
        updatingCount += 1;
        selectedTotal += amt;
      }
    }
    const plannedTotal = tripItems.reduce((sum, item) => {
      const est = Number(item.estimatedTotal ?? (item.estimatedUnitPrice || 0) * (item.quantity || 0)) || 0;
      return sum + est;
    }, 0);
    return {
      updatingCount,
      addingCount,
      skippingCount,
      selectedTotal: Number(selectedTotal.toFixed(2)),
      plannedTotal: Number(plannedTotal.toFixed(2)),
    };
  }, [decisions, summary, tripItems]);

  if (!open || !bill || !summary) return null;

  const getDecision = (lineIndex: number) => decisions.find((d) => d.lineIndex === lineIndex);

  const patchDecision = (lineIndex: number, patch: Partial<CrossCheckDecision>) => {
    setDecisions((prev) =>
      prev.map((d) => (d.lineIndex === lineIndex ? { ...d, ...patch, resolved: true } : d)),
    );
  };

  const handleSave = async () => {
    setError(null);
    const normalizedDecisions = decisions.map((d) =>
      d.action === 'add_extra' && d.name
        ? { ...d, name: expandGroceryShorthand(d.name.trim()) }
        : d,
    );
    for (const d of normalizedDecisions) {
      if (d.action === 'add_extra' && !(d.name || '').trim()) {
        setError('Give every extra item a name, or tap No to skip it.');
        return;
      }
    }
    setApplying(true);
    try {
      await onApply({ bill, decisions: normalizedDecisions, summary });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update trip from this bill.');
    } finally {
      setApplying(false);
    }
  };

  const renderChecklistRow = (r: CrossCheckLineResult) => {
    const d = getDecision(r.lineIndex);
    if (!d) return null;

    const lineQty =
      r.convertedBilledQty !== null && r.convertedBilledQty > 0 ? r.convertedBilledQty : r.billedQty || 1;
    const lineTotal = getLineAmount(r);
    const hasPrior = r.priorBillsQty > 0;
    const combinedQty = Number((r.priorBillsQty + lineQty).toFixed(3));
    const combinedTotal = Number((r.priorBillsTotal + lineTotal).toFixed(2));
    const isExtra = r.category === 'additional';
    const isLinkingOpen = linkingLineIndex === r.lineIndex;
    const isLinked = d.action === 'link_existing';
    const isSkip = d.action === 'skip';
    const isAddBoth = !isExtra && !isSkip && hasPrior && d.overrideTotalQty === undefined;
    const isYes = isExtra ? d.action === 'add_extra' || isLinked : !isSkip && !isAddBoth;

    // Plain-English Yes/No question for every row
    let badgeText = 'Qty check';
    let badgeClass = 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200';
    let questionText = '';
    let yesLabel = 'Yes, update';
    let noLabel = 'No, keep';

    if (isExtra) {
      badgeText = 'Extra item';
      badgeClass = 'bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200';
      questionText = isLinked && d.targetItemId
        ? `Linked to ${tripItems.find((i) => i.id === d.targetItemId)?.name || 'list item'}`
        : `Not on your list — Add ${fmtQty(r.billedQty || 1)} ${r.billedUnit} to this trip?`;
      yesLabel = 'Yes, add';
      noLabel = 'No, skip';
    } else if (r.duplicateRisk) {
      badgeText = 'Already billed';
      badgeClass = 'bg-rose-100 text-rose-900 dark:bg-rose-500/20 dark:text-rose-200';
      questionText = `Already billed ${fmtQty(r.priorBillsQty)} ${r.plannedUnit}${r.priorBillShops.length ? ` at ${r.priorBillShops.join(', ')}` : ''} — Count again?`;
      yesLabel = 'Yes, count';
      noLabel = 'No, skip';
    } else if (r.category === 'unit_mismatch') {
      badgeText = 'Unit differs';
      badgeClass = 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200';
      questionText = `Planned ${fmtQty(r.plannedQty)} ${r.plannedUnit} · Bill says ${fmtQty(r.billedQty)} ${r.billedUnit} — Update item?`;
      yesLabel = 'Yes, update';
      noLabel = 'No, skip';
    } else if (r.category === 'qty_less') {
      badgeText = 'Short qty';
      badgeClass = 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200';
      questionText = `Planned ${fmtQty(r.plannedQty)} ${r.plannedUnit} · Bill has ${fmtQty(lineQty)} ${r.plannedUnit} — Use bill qty?`;
      yesLabel = `Yes, ${fmtQty(lineQty)} ${r.plannedUnit}`;
      noLabel = `No, keep ${fmtQty(r.plannedQty)}`;
    } else {
      badgeText = 'Extra qty';
      badgeClass = 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200';
      questionText = `Planned ${fmtQty(r.plannedQty)} ${r.plannedUnit} · Bill has ${fmtQty(lineQty)} ${r.plannedUnit} — Update to ${fmtQty(lineQty)}?`;
      yesLabel = `Yes, ${fmtQty(lineQty)} ${r.plannedUnit}`;
      noLabel = `No, keep ${fmtQty(r.plannedQty)}`;
    }

    return (
      <div
        key={r.lineIndex}
        className={`rounded-2xl border p-3.5 space-y-2.5 transition-colors ${
          isSkip
            ? 'bg-[#F4F6F9]/80 dark:bg-[#0D1218]/60 border-transparent opacity-75'
            : isExtra
            ? 'bg-sky-50/70 dark:bg-sky-950/25 border-sky-200/80 dark:border-sky-800/45'
            : 'bg-white dark:bg-[#1A242D] border-amber-200/80 dark:border-amber-800/45'
        }`}
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2">
              <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${badgeClass}`}>
                {badgeText}
              </span>
              {isExtra && d.action === 'add_extra' ? (
                <input
                  type="text"
                  value={d.name || ''}
                  onChange={(e) => patchDecision(r.lineIndex, { name: e.target.value })}
                  onBlur={(e) =>
                    patchDecision(r.lineIndex, { name: expandGroceryShorthand(e.target.value.trim()) })
                  }
                  aria-label="Extra item name"
                  className="flex-1 min-w-0 min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-[#151C25] text-sm font-bold text-[#111827] dark:text-[#F3F6FA] border border-sky-200 dark:border-sky-800/60"
                />
              ) : (
                <p className="text-sm font-extrabold text-[#111827] dark:text-[#F3F6FA] truncate">
                  {isExtra ? d.name || expandGroceryShorthand(r.line.name) : r.matchedItem?.name || r.line.name}
                </p>
              )}
            </div>
            <p className="text-xs text-[#4B5563] dark:text-[#B4C0CC] tabular-nums">
              {questionText}
            </p>
          </div>
          <span className="text-sm font-extrabold tabular-nums text-[#111827] dark:text-[#F3F6FA] shrink-0 pt-0.5">
            {formatINR(lineTotal)}
          </span>
        </div>

        {/* Crisp Yes / No tick buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setLinkingLineIndex(null);
              if (isExtra) {
                patchDecision(r.lineIndex, {
                  action: 'add_extra',
                  name: expandGroceryShorthand((d.name || r.line.name).trim()),
                  category: d.category || r.line.category || guessCategory(r.line.name),
                  quantity: Math.max(0.001, r.billedQty || 1),
                  unit: r.billedUnit,
                  totalPrice: lineTotal,
                });
              } else {
                patchDecision(r.lineIndex, {
                  action: r.category === 'qty_less' && !hasPrior ? 'update_partial' : 'update_purchased',
                  targetItemId: r.matchedItem?.id,
                  overrideTotalQty: lineQty,
                  overrideTotalAmount: lineTotal,
                  quantity: lineQty,
                  unit: r.plannedUnit,
                  totalPrice: lineTotal,
                });
              }
            }}
            aria-pressed={isYes}
            className={`min-h-[40px] px-3.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              isYes
                ? 'bg-[#0A5C48] text-white shadow-xs'
                : 'bg-white dark:bg-[#151C25] text-[#111827] dark:text-[#F3F6FA] border border-black/10 dark:border-white/15 hover:border-[#0A5C48]/50'
            }`}
          >
            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>{yesLabel}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setLinkingLineIndex(null);
              patchDecision(r.lineIndex, {
                action: 'skip',
                targetItemId: isExtra ? undefined : d.targetItemId,
                overrideTotalQty: undefined,
                overrideTotalAmount: undefined,
              });
            }}
            aria-pressed={isSkip}
            className={`min-h-[40px] px-3.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              isSkip
                ? 'bg-[#1F2937] dark:bg-[#F3F6FA] text-white dark:text-[#111827]'
                : 'bg-white dark:bg-[#151C25] text-[#5B6472] dark:text-[#9CA7B5] border border-black/10 dark:border-white/15 hover:border-black/25'
            }`}
          >
            <X className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>{noLabel}</span>
          </button>

          {!isExtra && hasPrior && (
            <button
              type="button"
              onClick={() =>
                patchDecision(r.lineIndex, {
                  action: 'update_purchased',
                  targetItemId: r.matchedItem?.id,
                  overrideTotalQty: undefined,
                  overrideTotalAmount: undefined,
                  quantity: lineQty,
                  unit: r.plannedUnit,
                  totalPrice: lineTotal,
                })
              }
              aria-pressed={isAddBoth}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                isAddBoth
                  ? 'bg-[#0A5C48] text-white'
                  : 'bg-white dark:bg-[#151C25] text-[#0A5C48] dark:text-[#5FD1B6] border border-[#0A5C48]/25'
              }`}
            >
              + Add both ({fmtQty(combinedQty)} · {formatINR(combinedTotal)})
            </button>
          )}

          {isExtra && tripItems.length > 0 && (
            <button
              type="button"
              onClick={() => setLinkingLineIndex(isLinkingOpen ? null : r.lineIndex)}
              className="min-h-[38px] px-2.5 rounded-xl text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5] hover:text-[#111827] dark:hover:text-white inline-flex items-center gap-1 cursor-pointer ml-auto"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Match list item</span>
            </button>
          )}
        </div>

        {isExtra && isLinkingOpen && (
          <select
            value={isLinked ? d.targetItemId || '' : ''}
            onChange={(e) => {
              const targetId = e.target.value;
              if (!targetId) return;
              const target = tripItems.find((i) => i.id === targetId);
              if (!target) return;
              patchDecision(r.lineIndex, {
                action: 'link_existing',
                targetItemId: target.id,
                quantity: Math.max(0.001, r.billedQty || 1),
                unit: target.unit || r.billedUnit,
                totalPrice: lineTotal,
              });
              setLinkingLineIndex(null);
            }}
            aria-label={`Match ${r.line.name} to a trip item`}
            className="w-full min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-xs font-medium border border-sky-300 dark:border-sky-700"
          >
            <option value="">Choose an item from your trip list…</option>
            {tripItems.map((it) => (
              <option key={it.id} value={it.id}>
                {it.name} ({it.quantity} {it.unit})
              </option>
            ))}
          </select>
        )}
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bill-crosscheck-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-xl max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#F8FAFC] dark:bg-[#121820] border border-[#111827]/10 dark:border-white/10 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-white dark:bg-[#151C25] border-b border-[#111827]/8 dark:border-white/10 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="bill-crosscheck-title"
              className="text-base sm:text-lg font-extrabold text-[#111827] dark:text-[#F3F6FA] truncate"
            >
              Check Bill · {bill.shopName || 'Receipt'}
            </h2>
            <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] tabular-nums mt-0.5">
              {formatDateShort(bill.purchaseDate)} · {summary.rows.length} item{summary.rows.length === 1 ? '' : 's'}
              {mathCheck?.status === 'mismatch' ? (
                <span className="text-[#C24A0E] dark:text-[#FFB48C] font-semibold">
                  {' '}· Total off by {formatINR(Math.abs(mathCheck.difference), true)}
                </span>
              ) : null}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onEditBillMath && (
              <button
                type="button"
                onClick={() => onEditBillMath(bill)}
                className="min-h-[36px] px-2.5 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-bold text-[#111827] dark:text-[#F3F6FA] cursor-pointer"
              >
                Edit bill
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close bill check"
              className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[#5B6472] hover:bg-[#F4F6F9] dark:hover:bg-[#0D1218] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {/* Simple Totals Strip */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-2xl bg-white dark:bg-[#151C25] border border-[#111827]/8 dark:border-white/10 p-3">
              <p className="text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5]">Bill Total</p>
              <p className="text-base sm:text-lg font-extrabold tabular-nums text-[#111827] dark:text-[#F3F6FA]">
                {formatINR(bill.totalAmount, false)}
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#151C25] border border-[#111827]/8 dark:border-white/10 p-3">
              <p className="text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5]">Planned</p>
              <p className="text-base sm:text-lg font-extrabold tabular-nums text-[#111827] dark:text-[#F3F6FA]">
                {liveStats.plannedTotal > 0 ? formatINR(liveStats.plannedTotal, false) : '—'}
              </p>
            </div>
            <div className="rounded-2xl bg-emerald-50/90 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/40 p-3">
              <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">Ready</p>
              <p className="text-base sm:text-lg font-extrabold tabular-nums text-emerald-950 dark:text-emerald-100">
                {matchedRows.length}/{summary.rows.length}
              </p>
            </div>
          </div>

          {error && (
            <p role="alert" className="rounded-xl bg-[#E05A16]/12 text-[#9B3E0E] dark:text-[#FFB48C] p-3 text-xs font-semibold">
              {error}
            </p>
          )}

          {/* Checklist Section 1: Needs Your Yes / No */}
          {checkRows.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between px-0.5">
                <h3 className="text-xs font-extrabold text-[#111827] dark:text-[#F3F6FA]">
                  Quick Yes / No check ({checkRows.length})
                </h3>
                <span className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5]">
                  Tap Yes or No on each item
                </span>
              </div>
              <div className="space-y-2.5">{checkRows.map(renderChecklistRow)}</div>
            </section>
          )}

          {/* Checklist Section 2: Matched ✓ (Collapsed by default) */}
          {matchedRows.length > 0 && (
            <section className="rounded-2xl bg-emerald-50/75 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-800/40 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowMatched((v) => !v)}
                aria-expanded={showMatched}
                className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left cursor-pointer"
              >
                <span className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  Already matched ({matchedRows.length}) — all set
                </span>
                <span className="text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 text-[11px] font-semibold">
                  {showMatched ? 'Hide' : 'View'}
                  {showMatched ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </span>
              </button>
              {showMatched && (
                <div className="px-4 pb-3 divide-y divide-emerald-200/60 dark:divide-emerald-800/35 border-t border-emerald-200/60 dark:border-emerald-800/35">
                  {matchedRows.map((r) => (
                    <div key={r.lineIndex} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#111827] dark:text-[#F3F6FA] truncate flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 stroke-[2.5]" />
                        {r.matchedItem?.name || expandGroceryShorthand(r.line.name)}
                      </span>
                      <span className="text-emerald-800 dark:text-emerald-200 tabular-nums shrink-0 font-semibold">
                        {fmtQty(r.billedQty)} {r.billedUnit} · {formatINR(getLineAmount(r))}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {summary.rows.length === 0 && (
            <div className="rounded-2xl bg-white dark:bg-[#151C25] p-6 text-center text-xs text-[#5B6472] dark:text-[#9CA7B5]">
              No line items found on this bill.
            </div>
          )}
        </div>

        {/* Footer Live Summary + Primary Apply Button */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-[#111827]/8 dark:border-white/10 bg-white dark:bg-[#151C25] space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5B6472] dark:text-[#9CA7B5] tabular-nums">
            <span>
              Updating <strong className="text-[#111827] dark:text-[#F3F6FA]">{liveStats.updatingCount}</strong>
              {liveStats.addingCount > 0 ? (
                <>
                  {' '}· Adding <strong className="text-sky-700 dark:text-sky-300">{liveStats.addingCount}</strong>
                </>
              ) : null}
              {liveStats.skippingCount > 0 ? (
                <>
                  {' '}· Skipping <strong>{liveStats.skippingCount}</strong>
                </>
              ) : null}
            </span>
            <span className="font-extrabold text-[#111827] dark:text-[#F3F6FA]">
              Selected: {formatINR(liveStats.selectedTotal)}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {onScanAnotherBill ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onScanAnotherBill();
                }}
                className="min-h-[46px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-bold text-[#111827] dark:text-[#F3F6FA] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <ScanLine className="w-4 h-4" />
                <span className="hidden sm:inline">Scan another</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[46px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-bold text-[#5B6472] dark:text-[#9CA7B5] cursor-pointer shrink-0"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              disabled={applying}
              onClick={() => void handleSave()}
              className="flex-1 min-h-[46px] px-5 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {applying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Updating trip…
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  Apply to Trip
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
