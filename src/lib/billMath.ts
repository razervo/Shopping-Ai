// Friendly tiered validation engine for Indian household grocery bills.
// Follows Indian retail rounding (CGST §170 nearest-rupee round-off):
// - Up to ₹1.00 difference (and tiny per-line rate rounding like 12 eggs @ ₹9.17): auto-passes!
// - ₹1.01 to ₹10.00: soft warning ("minor") — user can verify directly or fix in one tap.
// - Over ₹10.00, missing total, or 10x decimal error: "major" — asks user to check bill photo.

import type { Bill, BillLineItem, BillMathIssue, BillMathValidationResult } from '../types';
import { toPaise, fromPaise } from './money';

export const DEFAULT_BILL_TOLERANCE_RUPEES = 1.0;
export const DEFAULT_BILL_TOLERANCE_PAISE = 100;
export const MINOR_VARIANCE_RUPEES = 10.0;
export const MINOR_VARIANCE_PAISE = 1000;

function signedToPaise(rupees: number | null | undefined): number {
  const n = Number(rupees);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

function normText(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface BillMathInput {
  lineItems: Array<Pick<BillLineItem, 'name' | 'quantity' | 'unitPrice' | 'totalPrice' | 'itemDiscount'>>;
  subtotal?: number;
  tax?: number;
  discount?: number;
  otherCharges?: number;
  roundOff?: number;
  adjustments?: number; // Signed: positive for deposits/special charges, negative for refunds/credits
  taxInclusive?: boolean;
  totalAmount: number;
  toleranceRupees?: number;
}

/**
 * Checks whether two positive numbers look like a decimal-shift OCR mistake (e.g. 10x or 100x off).
 */
function looksLikeDecimalShift(aPaise: number, bPaise: number): boolean {
  if (aPaise <= 0 || bPaise <= 0) return false;
  const ratio = aPaise > bPaise ? aPaise / bPaise : bPaise / aPaise;
  return Math.abs(ratio - 10) < 0.08 || Math.abs(ratio - 100) < 0.5;
}

/**
 * Independently recalculates every line item, subtotal, discounts, taxes,
 * charges, deposits/refunds, and round-off, then compares against the printed payable total.
 */
export function validateBillMath(input: BillMathInput): BillMathValidationResult {
  const toleranceRupees =
    input.toleranceRupees !== undefined && Number.isFinite(input.toleranceRupees) && input.toleranceRupees >= 0
      ? input.toleranceRupees
      : DEFAULT_BILL_TOLERANCE_RUPEES;
  const tolerancePaise = Math.max(0, Math.round(toleranceRupees * 100));

  const issues: BillMathIssue[] = [];
  const activeLines = (input.lineItems || []).filter((li) => (li.name || '').trim().length > 0 || (Number(li.totalPrice) || 0) > 0);

  let linesGrossPaise = 0;
  let itemDiscountsPaise = 0;
  let lineTotalSumPaise = 0;
  let lineMultiplicationErrors = 0;

  const seenLineFingerprints = new Map<string, number>();

  activeLines.forEach((li, idx) => {
    const label = (li.name || '').trim() || `Item #${idx + 1}`;
    const qty = Number(li.quantity);
    const unitPrice = Number(li.unitPrice);
    const rowTotal = Number(li.totalPrice);
    const itemDiscount = Number(li.itemDiscount || 0);

    const qtyPaiseOk = Number.isFinite(qty) && qty > 0;
    const unitPricePaise = toPaise(unitPrice);
    const rowTotalPaise = toPaise(rowTotal);
    const discPaise = toPaise(itemDiscount);

    if (!qtyPaiseOk) {
      issues.push({
        code: 'INVALID_QTY',
        severity: 'critical',
        message: `${label}: quantity must be greater than 0.`,
        lineIndex: idx,
      });
    }
    if (!Number.isFinite(rowTotal) || rowTotal < 0) {
      issues.push({
        code: 'NEGATIVE_LINE',
        severity: 'critical',
        message: `${label}: row total cannot be negative.`,
        lineIndex: idx,
      });
    }

    if (qtyPaiseOk && unitPricePaise > 0) {
      const expectedGrossPaise = Math.round(qty * unitPricePaise);
      const expectedNetPaise = Math.max(0, expectedGrossPaise - discPaise);
      linesGrossPaise += expectedGrossPaise;

      // Allow small per-line rounding from truncated unit rates (e.g. 12 eggs × ₹9.17 = ₹110.04 vs ₹110.00)
      const lineRoundingAllowancePaise = Math.max(
        50,
        Math.min(100, Math.round(Math.abs(qty) * 2)),
      );
      const effectiveLineTolPaise = Math.max(tolerancePaise, lineRoundingAllowancePaise);

      if (rowTotalPaise > 0 && Math.abs(rowTotalPaise - expectedNetPaise) > effectiveLineTolPaise) {
        lineMultiplicationErrors += 1;
        const diff = fromPaise(rowTotalPaise - expectedNetPaise);
        const decimalWarn = looksLikeDecimalShift(rowTotalPaise, expectedNetPaise);
        issues.push({
          code: decimalWarn ? 'OCR_DECIMAL_SUSPECT' : 'LINE_MULTIPLICATION_ERROR',
          severity: decimalWarn || Math.abs(rowTotalPaise - expectedNetPaise) > MINOR_VARIANCE_PAISE ? 'critical' : 'warning',
          message: decimalWarn
            ? `${label}: price looks off by a decimal (${qty} × ₹${unitPrice.toFixed(2)} = ₹${fromPaise(expectedNetPaise).toFixed(2)}, bill shows ₹${fromPaise(rowTotalPaise).toFixed(2)}).`
            : `${label}: ${qty} × ₹${unitPrice.toFixed(2)}${itemDiscount > 0 ? ` − ₹${itemDiscount.toFixed(2)}` : ''} is ₹${fromPaise(expectedNetPaise).toFixed(2)}, bill shows ₹${fromPaise(rowTotalPaise).toFixed(2)}.`,
          lineIndex: idx,
          expectedAmount: fromPaise(expectedNetPaise),
          actualAmount: fromPaise(rowTotalPaise),
          difference: diff,
        });
      }
    } else if (qtyPaiseOk && unitPricePaise === 0 && rowTotalPaise > 0) {
      // Single row total without unit rate printed is valid on kirana bills; treat as gross
      linesGrossPaise += rowTotalPaise + discPaise;
    }

    itemDiscountsPaise += discPaise;
    lineTotalSumPaise += rowTotalPaise;

    // Duplicate line detection (same name + qty + total)
    const fp = `${normText(label)}|${Number.isFinite(qty) ? qty : 0}|${rowTotalPaise}`;
    if (normText(label) && rowTotalPaise > 0) {
      if (seenLineFingerprints.has(fp)) {
        const prevIdx = seenLineFingerprints.get(fp)!;
        issues.push({
          code: 'DUPLICATE_LINE',
          severity: 'warning',
          message: `${label} (₹${fromPaise(rowTotalPaise).toFixed(2)}) appears identical to row #${prevIdx + 1}. Confirm it was bought twice.`,
          lineIndex: idx,
        });
      } else {
        seenLineFingerprints.set(fp, idx);
      }
    }
  });

  const printedSubtotalPaise = toPaise(input.subtotal);
  const taxPaise = toPaise(input.tax);
  const discountPaise = toPaise(input.discount);
  const otherChargesPaise = toPaise(input.otherCharges);
  const roundOffPaise = signedToPaise(input.roundOff);
  const adjustmentsPaise = signedToPaise(input.adjustments);
  const printedTotalPaise = toPaise(input.totalAmount);

  // Use line total sum as authoritative base when line items are present
  const subtotalBasePaise =
    activeLines.length > 0 && lineTotalSumPaise > 0 ? lineTotalSumPaise : printedSubtotalPaise;

  // Check printed subtotal against line items sum (if both are provided)
  if (activeLines.length > 0 && lineTotalSumPaise > 0 && printedSubtotalPaise > 0) {
    const subDiffPaise = printedSubtotalPaise - lineTotalSumPaise;
    // Allow printed subtotal to equal either net line total sum OR gross line total sum (before item discounts)
    const grossMinusSubPaise = printedSubtotalPaise - linesGrossPaise;
    const matchesNet = Math.abs(subDiffPaise) <= tolerancePaise;
    const matchesGross = itemDiscountsPaise > 0 && Math.abs(grossMinusSubPaise) <= tolerancePaise;
    if (!matchesNet && !matchesGross) {
      const subDiff = fromPaise(subDiffPaise);
      issues.push({
        code: 'SUBTOTAL_MISMATCH',
        severity: Math.abs(subDiffPaise) > MINOR_VARIANCE_PAISE ? 'critical' : 'warning',
        message: `Items add up to ₹${fromPaise(lineTotalSumPaise).toFixed(2)}, printed subtotal is ₹${fromPaise(printedSubtotalPaise).toFixed(2)}. Check if an item was missed.`,
        expectedAmount: fromPaise(lineTotalSumPaise),
        actualAmount: fromPaise(printedSubtotalPaise),
        difference: subDiff,
      });
    }
  }

  // Flag unusually large round-off (> ₹5) as suspicious
  if (Math.abs(roundOffPaise) > 500) {
    issues.push({
      code: 'LARGE_ROUNDOFF',
      severity: 'warning',
      message: `Round-off of ${roundOffPaise > 0 ? '+' : ''}₹${fromPaise(roundOffPaise).toFixed(2)} is unusually large (typically under ±₹1.00). Confirm on receipt.`,
    });
  }

  // If taxInclusive is true, GST is already included inside the item prices/subtotal
  const effectiveTaxAddedPaise = input.taxInclusive ? 0 : taxPaise;

  // Authoritative independent calculation
  const calculatedPayablePaise =
    subtotalBasePaise +
    effectiveTaxAddedPaise +
    otherChargesPaise +
    adjustmentsPaise +
    roundOffPaise -
    discountPaise;

  // Guard against impossible negative payable or missing total
  if (printedTotalPaise <= 0) {
    issues.push({
      code: 'MISSING_TOTAL',
      severity: 'critical',
      message: 'Final payable amount (₹) is missing or zero.',
    });
  }

  if (calculatedPayablePaise < 0) {
    issues.push({
      code: 'NEGATIVE_CALCULATED_TOTAL',
      severity: 'critical',
      message: `Discounts/refunds exceed the subtotal, producing a negative calculated total (₹${fromPaise(calculatedPayablePaise).toFixed(2)}).`,
    });
  }

  // Also detect possible tax double-counting hint when taxInclusive is NOT checked
  const differencePaise = printedTotalPaise - calculatedPayablePaise;
  if (
    printedTotalPaise > 0 &&
    !input.taxInclusive &&
    taxPaise > 0 &&
    Math.abs(differencePaise + taxPaise) <= tolerancePaise
  ) {
    issues.push({
      code: 'POSSIBLE_TAX_INCLUSIVE',
      severity: 'warning',
      message: `Difference equals GST (₹${fromPaise(taxPaise).toFixed(2)}). If item prices already include GST, turn on “Prices are tax-inclusive”.`,
    });
  }

  // Possible misplaced decimal on grand total
  if (
    printedTotalPaise > 0 &&
    calculatedPayablePaise > 0 &&
    Math.abs(differencePaise) > tolerancePaise &&
    looksLikeDecimalShift(printedTotalPaise, calculatedPayablePaise)
  ) {
    issues.push({
      code: 'OCR_TOTAL_DECIMAL_SUSPECT',
      severity: 'critical',
      message: `Grand total ₹${fromPaise(printedTotalPaise).toFixed(2)} looks like an OCR decimal shift vs calculated ₹${fromPaise(calculatedPayablePaise).toFixed(2)}.`,
    });
  }

  // Final total difference check using tiered Indian household tolerance:
  // ≤ ₹1.00 = normal shop rounding (auto-pass)
  // ₹1.01–₹10.00 = minor difference (soft warning, non-blocking)
  // > ₹10.00 = major difference (check receipt photo)
  const absDiffPaise = Math.abs(differencePaise);
  const hasDecimalShift =
    printedTotalPaise > 0 &&
    calculatedPayablePaise > 0 &&
    absDiffPaise > tolerancePaise &&
    looksLikeDecimalShift(printedTotalPaise, calculatedPayablePaise);

  if (printedTotalPaise > 0 && absDiffPaise > tolerancePaise) {
    const diffRupees = fromPaise(differencePaise);
    const isMajor = absDiffPaise > MINOR_VARIANCE_PAISE || hasDecimalShift;
    issues.push({
      code: 'TOTAL_MISMATCH',
      severity: isMajor ? 'critical' : 'warning',
      message: isMajor
        ? `Items come to ₹${fromPaise(calculatedPayablePaise).toFixed(2)}, but total paid is ₹${fromPaise(printedTotalPaise).toFixed(2)} (off by ${diffRupees > 0 ? '+' : ''}₹${diffRupees.toFixed(2)}). Check for a missed item or misread digit.`
        : `Small ₹${Math.abs(diffRupees).toFixed(2)} difference (items ₹${fromPaise(calculatedPayablePaise).toFixed(2)} vs bill ₹${fromPaise(printedTotalPaise).toFixed(2)}) — possibly carry bag, discount, or rounding.`,
      expectedAmount: fromPaise(calculatedPayablePaise),
      actualAmount: fromPaise(printedTotalPaise),
      difference: diffRupees,
    });
  }

  const criticalIssues = issues.filter((i) => i.severity === 'critical');
  let varianceLevel: 'match' | 'rounding' | 'minor' | 'major' = 'match';
  if (printedTotalPaise <= 0 || criticalIssues.length > 0 || absDiffPaise > MINOR_VARIANCE_PAISE) {
    varianceLevel = 'major';
  } else if (absDiffPaise > tolerancePaise) {
    varianceLevel = 'minor';
  } else if (absDiffPaise > 1) {
    varianceLevel = 'rounding';
  }

  const status: 'passed' | 'mismatch' =
    varianceLevel === 'match' || varianceLevel === 'rounding' ? 'passed' : 'mismatch';

  return {
    status,
    varianceLevel,
    toleranceRupees,
    lineCount: activeLines.length,
    linesGrossAmount: fromPaise(linesGrossPaise),
    itemDiscountsAmount: fromPaise(itemDiscountsPaise),
    lineTotalSum: fromPaise(lineTotalSumPaise),
    printedSubtotal: fromPaise(printedSubtotalPaise),
    taxAmount: fromPaise(taxPaise),
    taxAppliedToTotal: fromPaise(effectiveTaxAddedPaise),
    taxInclusive: Boolean(input.taxInclusive),
    billDiscountAmount: fromPaise(discountPaise),
    otherChargesAmount: fromPaise(otherChargesPaise),
    adjustmentsAmount: fromPaise(adjustmentsPaise),
    roundOffAmount: fromPaise(roundOffPaise),
    calculatedPayable: fromPaise(calculatedPayablePaise),
    printedPayable: fromPaise(printedTotalPaise),
    difference: fromPaise(differencePaise),
    hasLineMultiplicationErrors: lineMultiplicationErrors > 0,
    criticalCount: criticalIssues.length,
    warningCount: issues.filter((i) => i.severity === 'warning').length,
    issues,
  };
}

/**
 * Convenience helper to validate an existing saved Bill record directly.
 */
export function validateSavedBillMath(bill: Bill, toleranceRupees = DEFAULT_BILL_TOLERANCE_RUPEES): BillMathValidationResult {
  return validateBillMath({
    lineItems: bill.lineItems || [],
    subtotal: bill.subtotal || 0,
    tax: bill.tax || 0,
    discount: bill.discount || 0,
    otherCharges: bill.otherCharges || 0,
    roundOff: bill.roundOff || 0,
    adjustments: bill.adjustments || 0,
    taxInclusive: Boolean(bill.taxInclusive),
    totalAmount: bill.totalAmount || 0,
    toleranceRupees,
  });
}

export interface DuplicateMatchResult {
  bill: Bill;
  reason: 'exact_file' | 'same_invoice' | 'same_shop_date_total';
  message: string;
}

/**
 * Detects possible duplicate receipts by:
 * 1) Exact SHA-256 file hash
 * 2) Matching shop name + non-empty receipt/invoice number
 * 3) Same shop name + same date + same total amount (within ₹0.01)
 */
export function detectPossibleDuplicateBill(
  candidate: {
    id?: string;
    imageHash?: string;
    shopName?: string;
    receiptNumber?: string;
    purchaseDate?: string;
    totalAmount?: number;
  },
  existingBills: Bill[],
): DuplicateMatchResult | null {
  const cHash = (candidate.imageHash || '').trim();
  const cShop = normText(candidate.shopName || '');
  const cInv = (candidate.receiptNumber || '').trim().toLowerCase();
  const cDate = (candidate.purchaseDate || '').trim();
  const cTotalPaise = toPaise(candidate.totalAmount);

  for (const b of existingBills) {
    if (candidate.id && b.id === candidate.id) continue;
    if (b.status === 'void' || b.status === 'excluded') continue;

    if (cHash && b.imageHash && b.imageHash === cHash) {
      return {
        bill: b,
        reason: 'exact_file',
        message: `Exact same receipt file as ${b.shopName || 'Store'} (₹${(b.totalAmount || 0).toFixed(2)}, ${b.purchaseDate}).`,
      };
    }

    const bShop = normText(b.shopName || '');
    const bInv = (b.receiptNumber || '').trim().toLowerCase();
    if (cInv && bInv && cInv === bInv && (!cShop || !bShop || cShop === bShop)) {
      return {
        bill: b,
        reason: 'same_invoice',
        message: `Invoice #${b.receiptNumber} at ${b.shopName || 'Store'} was already added (${b.purchaseDate}).`,
      };
    }

    const bTotalPaise = toPaise(b.totalAmount);
    if (
      cShop &&
      bShop &&
      cShop === bShop &&
      cDate &&
      b.purchaseDate === cDate &&
      cTotalPaise > 0 &&
      Math.abs(cTotalPaise - bTotalPaise) <= 1
    ) {
      return {
        bill: b,
        reason: 'same_shop_date_total',
        message: `Possible duplicate: ${b.shopName} already has a bill for ₹${(b.totalAmount || 0).toFixed(2)} on ${b.purchaseDate}.`,
      };
    }
  }
  return null;
}

/**
 * Serializes OCR-extracted values into a compact immutable JSON string for audit trail persistence.
 */
export function buildOcrSnapshotJson(input: {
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
  lineCount: number;
  warnings?: string[];
  capturedAt: string;
}): string {
  const payload = {
    shopName: input.shopName.slice(0, 80),
    receiptNumber: (input.receiptNumber || '').slice(0, 40),
    purchaseDate: input.purchaseDate,
    subtotal: Number(input.subtotal || 0),
    tax: Number(input.tax || 0),
    discount: Number(input.discount || 0),
    otherCharges: Number(input.otherCharges || 0),
    roundOff: Number(input.roundOff || 0),
    adjustments: Number(input.adjustments || 0),
    taxInclusive: Boolean(input.taxInclusive),
    totalAmount: Number(input.totalAmount || 0),
    lineCount: input.lineCount,
    warnings: (input.warnings || []).slice(0, 5).map((w) => w.slice(0, 100)),
    capturedAt: input.capturedAt,
  };
  return JSON.stringify(payload).slice(0, 1800);
}
