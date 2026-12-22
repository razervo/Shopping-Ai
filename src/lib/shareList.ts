import type {
  ActualPurchase,
  Bill,
  PantryQueueItem,
  ShoppingItem,
  ShoppingList,
  ShoppingSession,
} from '../types';
import { formatDateShort, formatINR } from './units';

export interface ShareListOptions {
  title: string;
  groupBySection: boolean;
  includeEstimates: boolean;
  remainingOnly: boolean;
}

export interface ShareableItemInput {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  section: string;
  estimatedTotal?: number;
  priceSource?: string;
  purchased?: boolean;
  status?: string;
  urgent?: boolean;
}

export interface EstimateReportInput {
  title: string;
  tripDate: string;
  totalEstimated: number;
  pricedCount: number;
  unpricedCount: number;
  unavailableCount: number;
  excludedCount: number;
  items: ShareableItemInput[];
  includeItems: boolean;
}

export interface CompletedTripReportInput {
  title: string;
  tripDate: string;
  shopNames: string[];
  estimatedTotal: number;
  finalActualTotal: number;
  savingsOrOverspend: number;
  purchasedCount: number;
  missedCount: number;
  billCount: number;
  adjustmentNote?: string;
  purchases?: ActualPurchase[];
  liveItems?: ShoppingItem[];
  bills?: Bill[];
  includeItems: boolean;
  isFinal?: boolean;
}

function formatQty(qty: number, unit: string): string {
  const n = Number(qty);
  const qStr = Number.isFinite(n) && n > 0 ? String(Number(n.toFixed(2))) : '1';
  return `${qStr} ${unit || 'unit'}`.trim();
}

export function fromShoppingItems(
  items: ShoppingItem[],
  lists: ShoppingList[],
): ShareableItemInput[] {
  const listMap = new Map(lists.map((l) => [l.id, l.name]));
  return items.map((item) => ({
    id: item.id,
    name: item.name,
    quantity: item.quantity,
    unit: item.unit,
    section: listMap.get(item.listId) || item.category || 'Grocery',
    estimatedTotal: item.excludedFromEstimate ? 0 : item.estimatedTotal || 0,
    priceSource: item.priceSource,
    purchased: item.status === 'purchased' || item.status === 'partial' || item.status === 'substituted',
    status: item.status,
  }));
}

export function fromPantryQueue(queue: PantryQueueItem[]): ShareableItemInput[] {
  const sorted = [...queue].sort((a, b) => {
    const au = a.urgency === 'urgent' ? 0 : 1;
    const bu = b.urgency === 'urgent' ? 0 : 1;
    if (au !== bu) return au - bu;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
  return sorted.map((item) => ({
    id: item.id,
    name: item.name,
    quantity: item.quantity,
    unit: item.unit,
    section: item.category || 'Kitchen Staples',
    estimatedTotal: 0,
    purchased: false,
    urgent: item.urgency === 'urgent',
  }));
}

export function formatShareListText(
  items: ShareableItemInput[],
  options: ShareListOptions,
): string {
  const filtered = options.remainingOnly ? items.filter((i) => !i.purchased) : items;
  if (filtered.length === 0) return '';

  const lines: string[] = [];
  lines.push(`*${options.title.trim() || 'Grocery List'}*`);
  lines.push(`${filtered.length} item${filtered.length === 1 ? '' : 's'} · ShopMint`);
  lines.push('');

  const formatLine = (item: ShareableItemInput) => {
    const qty = formatQty(item.quantity, item.unit);
    const est =
      options.includeEstimates && item.estimatedTotal && item.estimatedTotal > 0
        ? ` — ${formatINR(item.estimatedTotal)}`
        : '';
    const mark = item.purchased ? '[x]' : '•';
    const urgentTag = item.urgent ? ' [Urgent]' : '';
    return `${mark} ${item.name} (${qty})${urgentTag}${est}`;
  };

  if (options.groupBySection) {
    const groups = new Map<string, ShareableItemInput[]>();
    for (const item of filtered) {
      const key = item.section || 'Other';
      const bucket = groups.get(key) || [];
      bucket.push(item);
      groups.set(key, bucket);
    }
    for (const [section, sectionItems] of groups.entries()) {
      lines.push(`*${section}*`);
      for (const item of sectionItems) {
        lines.push(formatLine(item));
      }
      lines.push('');
    }
  } else {
    for (const item of filtered) {
      lines.push(formatLine(item));
    }
    lines.push('');
  }

  if (options.includeEstimates) {
    const totalEst = filtered.reduce((sum, i) => sum + (i.estimatedTotal || 0), 0);
    if (totalEst > 0) {
      lines.push(`*Estimated Total:* ${formatINR(totalEst)}`);
    }
  }

  lines.push('_ShopMint · Shop fast, shop smart._');
  return lines.join('\n').trim();
}

export function formatEstimateReportText(input: EstimateReportInput): string {
  const lines: string[] = [];
  const heading = input.title.trim() || 'Grocery Trip';
  lines.push(`*${heading} — Estimate*`);
  lines.push(`${formatDateShort(input.tripDate)} · ${input.items.length} item${input.items.length === 1 ? '' : 's'}`);
  lines.push('');
  lines.push(`*Estimated Budget:* ${formatINR(input.totalEstimated)}`);

  const notes: string[] = [];
  if (input.pricedCount > 0) notes.push(`${input.pricedCount} priced`);
  if (input.unpricedCount > 0) notes.push(`${input.unpricedCount} unpriced`);
  if (input.unavailableCount > 0) notes.push(`${input.unavailableCount} unavailable`);
  if (input.excludedCount > 0) notes.push(`${input.excludedCount} excluded`);
  if (notes.length > 0) {
    lines.push(notes.join(' · '));
  }

  if (input.includeItems && input.items.length > 0) {
    lines.push('');
    const groups = new Map<string, ShareableItemInput[]>();
    for (const item of input.items) {
      const key = item.section || 'Other';
      const bucket = groups.get(key) || [];
      bucket.push(item);
      groups.set(key, bucket);
    }
    for (const [section, sectionItems] of groups.entries()) {
      lines.push(`*${section}*`);
      for (const item of sectionItems) {
        const qty = formatQty(item.quantity, item.unit);
        const estText =
          item.estimatedTotal && item.estimatedTotal > 0
            ? formatINR(item.estimatedTotal)
            : 'No price';
        lines.push(`• ${item.name} (${qty}) — ${estText}`);
      }
      lines.push('');
    }
  } else {
    lines.push('');
  }

  lines.push('_ShopMint · Shop fast, shop smart._');
  return lines.join('\n').trim();
}

export function formatCompletedTripReportText(input: CompletedTripReportInput): string {
  const lines: string[] = [];
  const heading = input.title.trim() || 'Grocery Trip';
  const label = input.isFinal === false ? 'Trip Review' : 'Trip Summary';
  const variance = Number((input.estimatedTotal - input.finalActualTotal).toFixed(2));
  const varianceLabel = variance >= 0 ? 'Saved' : 'Over estimate';

  lines.push(`*${heading} — ${label}*`);
  const metaParts = [formatDateShort(input.tripDate)];
  if (input.shopNames.length > 0) metaParts.push(input.shopNames.slice(0, 3).join(', '));
  lines.push(metaParts.join(' · '));
  lines.push('');

  lines.push(`Estimated: ${formatINR(input.estimatedTotal)}`);
  lines.push(`*Actual Spent:* ${formatINR(input.finalActualTotal)}`);
  if (input.estimatedTotal > 0 || variance !== 0) {
    lines.push(`${varianceLabel}: ${formatINR(Math.abs(variance))}`);
  }
  lines.push(
    `Items: ${input.purchasedCount} bought${input.missedCount > 0 ? `, ${input.missedCount} missed` : ''}` +
      `${input.billCount > 0 ? ` · ${input.billCount} bill${input.billCount === 1 ? '' : 's'}` : ''}`,
  );

  if (input.adjustmentNote && input.adjustmentNote.trim()) {
    lines.push(`Note: ${input.adjustmentNote.trim()}`);
  }

  if (input.includeItems) {
    const boughtLines: string[] = [];
    const missedLines: string[] = [];

    if (input.purchases && input.purchases.length > 0) {
      for (const p of input.purchases) {
        const isBought =
          p.status === 'purchased' || p.status === 'partial' || p.status === 'substituted';
        const displayName = p.substituteName || p.itemName;
        if (isBought) {
          const qty = formatQty(p.quantityPurchased || p.plannedQuantity, p.unit);
          const price = p.totalPrice > 0 ? ` — ${formatINR(p.totalPrice)}` : '';
          boughtLines.push(`• ${displayName} (${qty})${price}`);
        } else {
          const qty = formatQty(p.plannedQuantity, p.unit);
          missedLines.push(`• ${displayName} (${qty})`);
        }
      }
    } else if (input.liveItems && input.liveItems.length > 0) {
      for (const i of input.liveItems) {
        const isBought =
          i.status === 'purchased' || i.status === 'partial' || i.status === 'substituted';
        const displayName = i.substituteName || i.name;
        if (isBought) {
          const qty = formatQty(i.actualQuantity > 0 ? i.actualQuantity : i.quantity, i.unit);
          const price = i.actualTotal > 0 ? ` — ${formatINR(i.actualTotal)}` : '';
          boughtLines.push(`• ${displayName} (${qty})${price}`);
        } else {
          const qty = formatQty(i.quantity, i.unit);
          missedLines.push(`• ${displayName} (${qty})`);
        }
      }
    }

    if (boughtLines.length > 0) {
      lines.push('');
      lines.push('*Purchased*');
      lines.push(...boughtLines);
    }
    if (missedLines.length > 0) {
      lines.push('');
      lines.push('*Not bought*');
      lines.push(...missedLines);
    }
  }

  lines.push('');
  lines.push('_ShopMint · Shop fast, shop smart._');
  return lines.join('\n').trim();
}

export function buildSessionReportInput(
  session: ShoppingSession,
  purchases?: ActualPurchase[],
  bills?: Bill[],
  includeItems = false,
): CompletedTripReportInput {
  const sessionBills = (bills || []).filter((b) => b.sessionId === session.id);
  return {
    title: session.title,
    tripDate: session.tripDate,
    shopNames: session.shopNames || [],
    estimatedTotal: session.estimatedTotal,
    finalActualTotal: session.finalActualTotal,
    savingsOrOverspend: session.savingsOrOverspend,
    purchasedCount: session.purchasedCount,
    missedCount: session.pendingCount,
    billCount: session.billCount || sessionBills.length,
    adjustmentNote: session.finalAdjustmentNote,
    purchases,
    bills: sessionBills,
    includeItems,
    isFinal: true,
  };
}

export interface MultiTripReportInput {
  title: string;
  sessions: ShoppingSession[];
  purchasesBySession?: Record<string, ActualPurchase[]>;
  includeItems?: boolean;
}

export function formatMultiTripReportText(input: MultiTripReportInput): string {
  const { sessions } = input;
  if (sessions.length === 0) return '';

  const totalEst = sessions.reduce((s, t) => s + t.estimatedTotal, 0);
  const totalActual = sessions.reduce((s, t) => s + t.finalActualTotal, 0);
  const variance = Number((totalEst - totalActual).toFixed(2));
  const varianceLabel = variance >= 0 ? 'Net Saved' : 'Over estimate';

  const dates = sessions
    .map((s) => s.tripDate)
    .filter(Boolean)
    .sort();
  const rangeLabel =
    dates.length > 1
      ? `${formatDateShort(dates[0])} – ${formatDateShort(dates[dates.length - 1])}`
      : dates.length === 1
      ? formatDateShort(dates[0])
      : '';

  const lines: string[] = [];
  lines.push(`*${input.title.trim() || 'Trip Report'}*`);
  lines.push(
    `${sessions.length} trip${sessions.length === 1 ? '' : 's'}${rangeLabel ? ` · ${rangeLabel}` : ''}`,
  );
  lines.push('');
  lines.push(`Estimated: ${formatINR(totalEst)}`);
  lines.push(`*Actual Spent:* ${formatINR(totalActual)}`);
  if (totalEst > 0 || variance !== 0) {
    lines.push(`${varianceLabel}: ${formatINR(Math.abs(variance))}`);
  }
  lines.push('');
  lines.push('*Trips*');

  const displaySessions = sessions.slice(0, 15);
  for (const s of displaySessions) {
    lines.push(
      `• ${formatDateShort(s.tripDate)} — ${s.title}: *${formatINR(s.finalActualTotal)}*`,
    );
    if (input.includeItems && input.purchasesBySession?.[s.id]?.length) {
      const bought = input.purchasesBySession[s.id].filter(
        (p) => p.status === 'purchased' || p.status === 'partial' || p.status === 'substituted',
      );
      for (const p of bought.slice(0, 10)) {
        const qty = formatQty(p.quantityPurchased || p.plannedQuantity, p.unit);
        lines.push(`   – ${p.substituteName || p.itemName} (${qty}) · ${formatINR(p.totalPrice)}`);
      }
      if (bought.length > 10) {
        lines.push(`   – …and ${bought.length - 10} more items`);
      }
    }
  }
  if (sessions.length > displaySessions.length) {
    lines.push(`…and ${sessions.length - displaySessions.length} more trips (full list in PDF/CSV)`);
  }

  lines.push('');
  lines.push('_ShopMint · Shop fast, shop smart._');
  return lines.join('\n').trim();
}

export interface BillsReportInput {
  title: string;
  bills: Bill[];
}

export function formatBillsReportText(input: BillsReportInput): string {
  const { bills } = input;
  if (bills.length === 0) return '';

  const totalAmount = bills.reduce((sum, b) => sum + b.totalAmount, 0);
  const verifiedCount = bills.filter((b) => b.status === 'verified').length;
  const mismatchCount = bills.filter((b) => b.discrepancyFlag || b.status === 'needs_correction').length;

  const lines: string[] = [];
  lines.push(`*${input.title.trim() || 'Bills Report'}*`);
  lines.push(
    `${bills.length} bill${bills.length === 1 ? '' : 's'} · ${verifiedCount} verified` +
      `${mismatchCount > 0 ? ` · ${mismatchCount} mismatch` : ''}`,
  );
  lines.push(`*Total Billed:* ${formatINR(totalAmount)}`);
  lines.push('');
  lines.push('*Receipts*');

  const displayBills = bills.slice(0, 20);
  for (const b of displayBills) {
    lines.push(
      `• ${formatDateShort(b.purchaseDate)} — ${b.shopName || 'Store bill'}: *${formatINR(b.totalAmount)}*`,
    );
  }
  if (bills.length > displayBills.length) {
    lines.push(`…and ${bills.length - displayBills.length} more bills (full list in CSV)`);
  }

  lines.push('');
  lines.push('_ShopMint · Shop fast, shop smart._');
  return lines.join('\n').trim();
}

/**
 * Normalizes a phone number into digits for WhatsApp wa.me links.
 * Automatically prepends India country code (91) for bare 10-digit mobile numbers.
 * Returns empty string if fewer than 10 or more than 15 digits remain.
 */
export function normalizeWhatsAppPhone(raw: string): string {
  let digits = (raw || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  if (digits.length < 10 || digits.length > 15) return '';
  return digits;
}

export function formatWhatsAppPhoneDisplay(digits: string): string {
  const clean = normalizeWhatsAppPhone(digits);
  if (!clean) return digits;
  if (clean.length === 12 && clean.startsWith('91')) {
    return `+91 ${clean.slice(2, 7)} ${clean.slice(7)}`;
  }
  return `+${clean}`;
}

export function buildWhatsAppShareUrl(text: string, phone?: string): string {
  const normalized = phone ? normalizeWhatsAppPhone(phone) : '';
  const base = normalized ? `https://wa.me/${normalized}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(text)}`;
}
