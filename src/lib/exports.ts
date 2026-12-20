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

export function exportTripsCSV(
  sessions: ShoppingSession[],
  purchasesBySession: Record<string, ActualPurchase[]>,
  filename = 'shopping-hisab-report.csv',
): void {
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

  downloadBlob(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }), filename);
}

export function exportBillsCSV(bills: Bill[], filename = 'shopping-hisab-bills.csv'): void {
  const headers = ['Purchase Date', 'Shop Name', 'Status', 'Subtotal (INR)', 'Tax (INR)', 'Discount (INR)', 'Total (INR)', 'Items Count', 'Discrepancy'];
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
  const csvContent = [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))].join('\n');
  downloadBlob(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }), filename);
}

export function exportTripsPDF(
  title: string,
  sessions: ShoppingSession[],
  purchasesBySession: Record<string, ActualPurchase[]>,
  filename = 'shopping-hisab-report.pdf',
): void {
  const doc = new jsPDF();
  const totalEstimated = sessions.reduce((acc, s) => acc + s.estimatedTotal, 0);
  const totalActual = sessions.reduce((acc, s) => acc + s.finalActualTotal, 0);
  const diff = totalEstimated - totalActual;

  // Header
  doc.setFillColor(15, 92, 76);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text('Shopping Hisab', 14, 13);
  doc.setFontSize(10);
  doc.text(`${title}  |  Generated ${formatDateShort(new Date().toISOString())}`, 14, 21);

  // Summary block
  doc.setTextColor(26, 36, 33);
  doc.setFontSize(11);
  doc.text(`Trips: ${sessions.length}`, 14, 38);
  doc.text(`Estimated: Rs. ${totalEstimated.toFixed(2)}`, 60, 38);
  doc.text(`Actual: Rs. ${totalActual.toFixed(2)}`, 115, 38);
  doc.text(`${diff >= 0 ? 'Saved' : 'Overspent'}: Rs. ${Math.abs(diff).toFixed(2)}`, 160, 38);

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
    headStyles: { fillColor: [15, 92, 76] },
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
      headStyles: { fillColor: [217, 93, 26] },
      styles: { fontSize: 8 },
    });
  }

  doc.save(filename);
}
