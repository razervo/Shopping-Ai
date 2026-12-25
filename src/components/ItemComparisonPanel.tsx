import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  TrendingDown,
  TrendingUp,
  Minus,
  AlertCircle,
  Store,
  ReceiptText,
} from 'lucide-react';
import type { ItemComparisonRow, TripComparisonSummary } from '../lib/itemComparison';
import { formatINR } from '../lib/units';

interface ItemComparisonPanelProps {
  summary: TripComparisonSummary;
  title?: string;
  compact?: boolean;
}

type FilterKey = 'all' | 'over' | 'under' | 'partial' | 'unbought';

function badgeStyle(badge: ItemComparisonRow['badge']): string {
  switch (badge) {
    case 'under_estimate':
      return 'text-[#0A5C48] dark:text-[#5FD1B6] bg-[#0A5C48]/10';
    case 'over_estimate':
      return 'text-[#C24A0E] dark:text-[#FFB48C] bg-[#E05A16]/12';
    case 'equal':
      return 'text-[#374151] dark:text-[#D1D5DB] bg-[#111827]/6 dark:bg-white/10';
    case 'not_purchased':
    case 'unavailable':
      return 'text-[#5B6472] dark:text-[#9CA7B5] bg-[#111827]/6 dark:bg-white/8';
    case 'no_estimate':
    case 'pending':
    default:
      return 'text-[#92400E] dark:text-[#FCD34D] bg-amber-500/12';
  }
}

function formatDiff(val: number | null): string {
  if (val === null) return '—';
  if (Math.abs(val) < 0.01) return '₹0';
  return `${val > 0 ? '+' : '-'}₹${Math.abs(val).toFixed(2).replace(/\.00$/, '')}`;
}

export const ItemComparisonPanel: React.FC<ItemComparisonPanelProps> = ({
  summary,
  title = 'Item-by-item spending comparison',
  compact = false,
}) => {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);

  const filteredRows = useMemo(() => {
    switch (filter) {
      case 'over':
        return summary.rows.filter((r) => r.badge === 'over_estimate');
      case 'under':
        return summary.rows.filter((r) => r.badge === 'under_estimate');
      case 'partial':
        return summary.rows.filter((r) => r.status === 'partial');
      case 'unbought':
        return summary.rows.filter((r) => r.status === 'not_purchased' || r.status === 'unavailable');
      case 'all':
      default:
        return summary.rows;
    }
  }, [summary.rows, filter]);

  const filterOptions: Array<{ id: FilterKey; label: string; count: number }> = [
    { id: 'all', label: 'All', count: summary.rows.length },
    { id: 'over', label: 'Over', count: summary.overBudgetCount },
    { id: 'under', label: 'Under', count: summary.underBudgetCount },
    { id: 'partial', label: 'Partial', count: summary.partialCount },
    { id: 'unbought', label: 'Not bought', count: summary.notPurchasedCount + summary.unavailableCount },
  ];

  if (summary.rows.length === 0) {
    return null;
  }

  return (
    <section className={compact ? 'space-y-3' : 'super-card rounded-3xl p-5 space-y-4'}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-extrabold text-[#111827] dark:text-[#F3F6FA]">{title}</h3>
          <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5">
            Difference = Actual − Estimate. Quantities that differ use unit-rate comparison. Tap any item for calculation details.
          </p>
        </div>
      </div>

      {/* Trip-level summary metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3">
          <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5]">Est. spending</p>
          <p className="text-sm font-extrabold tabular-nums mt-0.5">{formatINR(summary.totalEstimated)}</p>
        </div>
        <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3">
          <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5]">Actual spent</p>
          <p className="text-sm font-extrabold tabular-nums mt-0.5">{formatINR(summary.totalActual)}</p>
        </div>
        <div className="rounded-2xl bg-[#0A5C48]/8 dark:bg-[#0A5C48]/20 p-3">
          <p className="text-[11px] text-[#0A5C48] dark:text-[#5FD1B6]">Total savings</p>
          <p className="text-sm font-extrabold tabular-nums text-[#0A5C48] dark:text-[#5FD1B6] mt-0.5">
            {summary.totalSavings > 0 ? `-${formatINR(summary.totalSavings)}` : '₹0'}
          </p>
        </div>
        <div className="rounded-2xl bg-[#E05A16]/8 dark:bg-[#E05A16]/20 p-3">
          <p className="text-[11px] text-[#C24A0E] dark:text-[#FFB48C]">Overspending</p>
          <p className="text-sm font-extrabold tabular-nums text-[#C24A0E] dark:text-[#FFB48C] mt-0.5">
            {summary.totalOverspending > 0 ? `+${formatINR(summary.totalOverspending)}` : '₹0'}
          </p>
        </div>
        <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3">
          <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5]">Over budget</p>
          <p className="text-sm font-extrabold tabular-nums text-[#C24A0E] dark:text-[#FFB48C] mt-0.5">
            {summary.overBudgetCount} item{summary.overBudgetCount === 1 ? '' : 's'}
          </p>
        </div>
        <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3">
          <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5]">Under budget</p>
          <p className="text-sm font-extrabold tabular-nums text-[#0A5C48] dark:text-[#5FD1B6] mt-0.5">
            {summary.underBudgetCount} item{summary.underBudgetCount === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {/* Closed-by-default accordion for comparison breakdown table */}
      <button
        type="button"
        onClick={() => setShowTable((v) => !v)}
        aria-expanded={showTable}
        className="w-full min-h-[44px] px-4 rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] border border-[#111827]/8 dark:border-white/10 flex items-center justify-between gap-2 text-xs font-bold text-[#111827] dark:text-[#F3F6FA] cursor-pointer"
      >
        <span>
          {showTable ? 'Hide item comparison table' : `Show item comparison table (${summary.rows.length} items)`}
        </span>
        {showTable ? <ChevronUp className="w-4 h-4 text-[#5B6472]" /> : <ChevronDown className="w-4 h-4 text-[#5B6472]" />}
      </button>

      {showTable && (
        <div className="space-y-3 sm-fade-up">
          {/* Filter tabs */}
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter items by budget status">
        {filterOptions.map((opt) => (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={filter === opt.id}
            onClick={() => setFilter(opt.id)}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              filter === opt.id
                ? 'bg-[#0A5C48] text-white'
                : 'bg-[#F4F6F9] dark:bg-[#0D1218] text-[#5B6472] dark:text-[#9CA7B5]'
            }`}
          >
            {opt.label} ({opt.count})
          </button>
        ))}
      </div>

      {/* Column headers */}
      <div className="grid grid-cols-12 gap-2 px-3 text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5] border-b border-[#111827]/8 dark:border-white/10 pb-2">
        <div className="col-span-5">Item</div>
        <div className="col-span-2 text-right">Est.</div>
        <div className="col-span-2 text-right">Actual</div>
        <div className="col-span-3 text-right">Diff</div>
      </div>

      {/* Expandable rows */}
      <div className="divide-y divide-[#111827]/6 dark:divide-white/8">
        {filteredRows.length === 0 ? (
          <p className="py-5 text-center text-xs text-[#5B6472]">No items match this filter.</p>
        ) : (
          filteredRows.map((row) => {
            const isOpen = expandedId === row.id;
            const isBought =
              row.status === 'purchased' || row.status === 'partial' || row.status === 'substituted';
            const diffColor =
              row.comparableDifference === null
                ? 'text-[#5B6472]'
                : row.comparableDifference > 0.01
                ? 'text-[#C24A0E] dark:text-[#FFB48C]'
                : row.comparableDifference < -0.01
                ? 'text-[#0A5C48] dark:text-[#5FD1B6]'
                : 'text-[#374151] dark:text-[#D1D5DB]';

            return (
              <div key={row.id} className="py-2.5">
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : row.id)}
                  aria-expanded={isOpen}
                  className="w-full grid grid-cols-12 gap-2 items-center px-2 py-1 rounded-xl hover:bg-[#F4F6F9] dark:hover:bg-[#0D1218]/60 text-left cursor-pointer"
                >
                  <div className="col-span-5 min-w-0">
                    <p className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA] truncate flex items-center gap-1">
                      <span className="truncate">{row.name}</span>
                      {isOpen ? (
                        <ChevronUp className="w-3.5 h-3.5 text-[#5B6472] shrink-0" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-[#5B6472] shrink-0" />
                      )}
                    </p>
                    <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] truncate mt-0.5 flex items-center gap-1.5">
                      <span className={`font-semibold px-1.5 py-0.5 rounded-md ${badgeStyle(row.badge)}`}>
                        {row.badgeLabel}
                      </span>
                      {row.quantitiesDiffer && (
                        <span className="tabular-nums">
                          {row.purchasedQuantity}/{row.plannedQuantity} {row.unit}
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="col-span-2 text-right tabular-nums">
                    <p className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5]">
                      {row.estimatedTotal > 0 ? formatINR(row.estimatedTotal) : '—'}
                    </p>
                    {row.quantitiesDiffer && row.normalizedEstimatedForPurchasedQty !== null && (
                      <p className="text-[10px] text-[#5B6472]" title="Normalized estimate for purchased quantity">
                        ({formatINR(row.normalizedEstimatedForPurchasedQty)})
                      </p>
                    )}
                  </div>

                  <div className="col-span-2 text-right tabular-nums">
                    <p className="text-xs font-bold text-[#111827] dark:text-[#F3F6FA]">
                      {isBought ? formatINR(row.actualTotal) : '—'}
                    </p>
                  </div>

                  <div className={`col-span-3 text-right tabular-nums flex items-center justify-end gap-1 ${diffColor}`}>
                    {row.comparableDifference !== null && row.comparableDifference > 0.01 && (
                      <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                    )}
                    {row.comparableDifference !== null && row.comparableDifference < -0.01 && (
                      <TrendingDown className="w-3.5 h-3.5 shrink-0" />
                    )}
                    {row.comparableDifference !== null && Math.abs(row.comparableDifference) <= 0.01 && (
                      <Minus className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="text-xs font-extrabold">{formatDiff(row.comparableDifference)}</span>
                  </div>
                </button>

                {isOpen && (
                  <div className="mt-2 mx-2 rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3.5 text-xs space-y-2.5">
                    {row.substituteName && (
                      <p className="font-semibold text-[#0A5C48] dark:text-[#5FD1B6]">
                        Substituted with: {row.substituteName}
                      </p>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
                      <div>
                        <p className="text-[10px] text-[#5B6472]">Planned qty</p>
                        <p className="font-bold">
                          {row.plannedQuantity} {row.unit}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#5B6472]">Est. rate / {row.unit || 'unit'}</p>
                        <p className="font-bold">
                          {row.estimatedUnitPrice > 0 ? `₹${row.estimatedUnitPrice.toFixed(2)}` : '—'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#5B6472]">Bought qty</p>
                        <p className="font-bold">
                          {isBought ? `${row.purchasedQuantity} ${row.unit}` : '0'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#5B6472]">Actual rate / {row.unit || 'unit'}</p>
                        <p className="font-bold">
                          {row.actualUnitPrice > 0 ? `₹${row.actualUnitPrice.toFixed(2)}` : '—'}
                        </p>
                      </div>
                    </div>

                    {row.unitPriceDifference !== null && Math.abs(row.unitPriceDifference) > 0.01 && (
                      <p className="text-[11px] font-semibold text-[#111827] dark:text-[#E5EBF3] tabular-nums">
                        Unit price change:{' '}
                        <span
                          className={
                            row.unitPriceDifference > 0
                              ? 'text-[#C24A0E] dark:text-[#FFB48C]'
                              : 'text-[#0A5C48] dark:text-[#5FD1B6]'
                          }
                        >
                          {row.unitPriceDifference > 0 ? '+' : '-'}₹{Math.abs(row.unitPriceDifference).toFixed(2)}/{row.unit}
                          {row.unitPriceDiffPercent !== null ? ` (${row.unitPriceDiffPercent > 0 ? '+' : ''}${row.unitPriceDiffPercent}%)` : ''}
                        </span>
                      </p>
                    )}

                    <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] flex items-start gap-1.5 leading-relaxed">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#0A5C48] dark:text-[#5FD1B6]" />
                      <span>{row.explanation}</span>
                    </p>

                    {(row.shopName || row.linkedBillShop) && (
                      <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-[#5B6472] dark:text-[#9CA7B5]">
                        <span className="inline-flex items-center gap-1 font-semibold">
                          <Store className="w-3.5 h-3.5 text-[#0A5C48]" />
                          {row.shopName || row.linkedBillShop}
                        </span>
                        {row.linkedBillId && (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#0A5C48] dark:text-[#5FD1B6]">
                            <ReceiptText className="w-3.5 h-3.5" />
                            Matched to bill
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
        </div>
      </div>
      )}
    </section>
  );
};
