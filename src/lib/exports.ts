import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ActualPurchase, Bill, ShoppingSession } from '../types';
import { formatDateShort } from './units';

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export type ShareFileOutcome = 'shared' | 'downloaded' | 'cancelled';

export function downloadFile(file: File): void {
  downloadBlob(file, file.name);
}

export function supportsNativeFileShare(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    const probe = new File([''], 'probe.txt', { type: 'text/plain' });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export async function shareOrDownloadFile(
  file: File,
  meta?: { title?: string; text?: string },
): Promise<ShareFileOutcome> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const canShareFiles =
      typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
    if (canShareFiles) {
      try {
        await navigator.share({
          files: [file],
          ...(meta?.title ? { title: meta.title } : {}),
          ...(meta?.text ? { text: meta.text } : {}),
        });
        return 'shared';
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return 'cancelled';
        }
        // Fall through to direct download on unexpected share error
      }
    }
  }
  downloadBlob(file, file.name);
  return 'downloaded';
}

export function sanitizeExportFilename(name: string, ext: string): string {
  const cleaned = (name || 'shopmint-report')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${cleaned || 'shopmint-report'}.${ext.replace(/^\./, '')}`;
}

export function buildTripsCSVFile(
  sessions: ShoppingSession[],
  purchasesBySession: Record<string, ActualPurchase[]>,
  filename = 'shopmint-report.csv',
): File {
  const headers = [
    'Date',
    'Trip',
    'Shop',
    'Item',
    'Category',
    'Quantity',
    'Unit',
    'Unit Price (INR)',
    'Total Price (INR)',
    'Status',
    'Trip Estimate (INR)',
    'Trip Actual (INR)',
    'Savings/Overspend (INR)',
  ];

  const rows: string[][] = [];
  for (const s of sessions) {
    const purchases = purchasesBySession[s.id] || [];
    if (purchases.length === 0) {
      rows.push([
        s.tripDate,
        s.title,
        s.shopNames.join('; ') || '—',
        'Trip Summary',
        '—',
        '',
        '',
        '',
        s.finalActualTotal.toFixed(2),
        s.status,
        s.estimatedTotal.toFixed(2),
        s.finalActualTotal.toFixed(2),
        s.savingsOrOverspend.toFixed(2),
      ]);
    } else {
      for (const p of purchases) {
        rows.push([
          s.tripDate,
          s.title,
          p.shopName || s.shopNames[0] || '—',
          p.substituteName ? `${p.itemName} (sub: ${p.substituteName})` : p.itemName,
          p.category,
          String(p.quantityPurchased),
          p.unit,
          p.unitPrice.toFixed(2),
          p.totalPrice.toFixed(2),
          p.status,
          s.estimatedTotal.toFixed(2),
          s.finalActualTotal.toFixed(2),
          s.savingsOrOverspend.toFixed(2),
        ]);
      }
    }
  }

  const csvContent = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ].join('\n');

  return new File([csvContent], filename, { type: 'text/csv;charset=utf-8;' });
}

export function exportTripsCSV(
  sessions: ShoppingSession[],
  purchasesBySession: Record<string, ActualPurchase[]>,
  filename = 'shopping-hisab-report.csv',
): void {
  const file = buildTripsCSVFile(sessions, purchasesBySession, filename);
  downloadBlob(file, file.name);
}

export function buildBillsCSVFile(bills: Bill[], filename = 'shopmint-bills.csv'): File {
  const headers = [
    'Purchase Date',
    'Shop Name',
    'Status',
    'Subtotal (INR)',
    'Tax (INR)',
    'Discount (INR)',
    'Total (INR)',
    'Items Count',
    'Discrepancy',
  ];
  const rows = bills.map((b) => [
    b.purchaseDate,
    b.shopName,
    b.status,
    b.subtotal.toFixed(2),
    b.tax.toFixed(2),
    b.discount.toFixed(2),
    b.totalAmount.toFixed(2),
    String(b.lineItems.length),
    b.discrepancyFlag ? 'Yes' : 'No',
  ]);
  const csvContent = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ].join('\n');
  return new File([csvContent], filename, { type: 'text/csv;charset=utf-8;' });
}

export function exportBillsCSV(bills: Bill[], filename = 'shopping-hisab-bills.csv'): void {
  const file = buildBillsCSVFile(bills, filename);
  downloadBlob(file, file.name);
}

export function buildTripsPDFFile(
  title: string,
  sessions: ShoppingSession[],
  purchasesBySession: Record<string, ActualPurchase[]>,
  filename = 'shopmint-report.pdf',
): File {
  const doc = new jsPDF();
  const totalEstimated = sessions.reduce((acc, s) => acc + s.estimatedTotal, 0);
  const totalActual = sessions.reduce((acc, s) => acc + s.finalActualTotal, 0);
  const diff = totalEstimated - totalActual;

  // Header
  doc.setFillColor(10, 92, 72);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text('ShopMint', 14, 13);
  doc.setFontSize(10);
  doc.text(`${title}  |  Generated ${formatDateShort(new Date().toISOString())}`, 14, 21);

  // Summary block
  doc.setTextColor(17, 24, 39);
  doc.setFontSize(11);
  doc.text(`Trips: ${sessions.length}`, 14, 38);
  doc.text(`Estimated: Rs. ${totalEstimated.toFixed(2)}`, 54, 38);
  doc.text(`Actual: Rs. ${totalActual.toFixed(2)}`, 110, 38);
  doc.text(`${diff >= 0 ? 'Saved' : 'Overspent'}: Rs. ${Math.abs(diff).toFixed(2)}`, 154, 38);

  const summaryRows = sessions.map((s) => [
    formatDateShort(s.tripDate),
    s.title,
    s.shopNames.join(', ') || '—',
    String(s.purchasedCount),
    `Rs. ${s.estimatedTotal.toFixed(2)}`,
    `Rs. ${s.finalActualTotal.toFixed(2)}`,
    `${s.savingsOrOverspend >= 0 ? 'Saved' : 'Over'} Rs. ${Math.abs(s.savingsOrOverspend).toFixed(2)}`,
  ]);

  autoTable(doc, {
    startY: 44,
    head: [['Date', 'Trip', 'Shop(s)', 'Items', 'Estimate', 'Actual', 'Variance']],
    body: summaryRows,
    headStyles: { fillColor: [10, 92, 72] },
    styles: { fontSize: 8.5 },
  });

  // Line items table
  const itemRows: string[][] = [];
  for (const s of sessions) {
    for (const p of purchasesBySession[s.id] || []) {
      itemRows.push([
        formatDateShort(s.tripDate),
        p.itemName,
        p.category,
        `${p.quantityPurchased} ${p.unit}`,
        p.shopName || '—',
        `Rs. ${p.totalPrice.toFixed(2)}`,
        p.status,
      ]);
    }
  }

  if (itemRows.length > 0) {
    const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 80;
    doc.setFontSize(12);
    doc.text('Purchased Item Breakdown', 14, finalY + 12);
    autoTable(doc, {
      startY: finalY + 16,
      head: [['Date', 'Item', 'Category', 'Qty', 'Shop', 'Total', 'Status']],
      body: itemRows.slice(0, 400),
      headStyles: { fillColor: [224, 90, 22] },
      styles: { fontSize: 8 },
    });
  }

  const blob = doc.output('blob');
  return new File([blob], filename, { type: 'application/pdf' });
}

export function exportTripsPDF(
  title: string,
  sessions: ShoppingSession[],
  purchasesBySession: Record<string, ActualPurchase[]>,
  filename = 'shopping-hisab-report.pdf',
): void {
  const file = buildTripsPDFFile(title, sessions, purchasesBySession, filename);
  downloadBlob(file, file.name);
}

export interface EstimateExportItem {
  name: string;
  section: string;
  quantity: number;
  unit: string;
  estimatedTotal?: number;
  status?: string;
}

export function buildEstimateCSVFile(
  title: string,
  tripDate: string,
  items: EstimateExportItem[],
  filename = 'shopmint-estimate.csv',
): File {
  const headers = ['Trip', 'Date', 'Section', 'Item', 'Quantity', 'Unit', 'Estimated Total (INR)', 'Status'];
  const rows = items.map((i) => [
    title,
    tripDate,
    i.section || 'Grocery',
    i.name,
    String(i.quantity),
    i.unit,
    (i.estimatedTotal || 0).toFixed(2),
    i.status || 'planned',
  ]);
  const csvContent = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ].join('\n');
  return new File([csvContent], filename, { type: 'text/csv;charset=utf-8;' });
}

export function buildEstimatePDFFile(
  title: string,
  tripDate: string,
  totalEstimated: number,
  items: EstimateExportItem[],
  filename = 'shopmint-estimate.pdf',
): File {
  const doc = new jsPDF();
  doc.setFillColor(10, 92, 72);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text('ShopMint', 14, 13);
  doc.setFontSize(10);
  doc.text(`${title} — Estimate  |  ${formatDateShort(tripDate)}`, 14, 21);

  doc.setTextColor(17, 24, 39);
  doc.setFontSize(11);
  doc.text(`Items: ${items.length}`, 14, 38);
  doc.text(`Estimated Budget: Rs. ${totalEstimated.toFixed(2)}`, 60, 38);

  const rows = items.map((i) => [
    i.section || 'Grocery',
    i.name,
    `${i.quantity} ${i.unit}`,
    i.estimatedTotal && i.estimatedTotal > 0 ? `Rs. ${i.estimatedTotal.toFixed(2)}` : 'No price',
    i.status || 'planned',
  ]);

  autoTable(doc, {
    startY: 44,
    head: [['Section', 'Item', 'Qty', 'Estimated Total', 'Status']],
    body: rows,
    headStyles: { fillColor: [10, 92, 72] },
    styles: { fontSize: 8.5 },
  });

  const blob = doc.output('blob');
  return new File([blob], filename, { type: 'application/pdf' });
}
