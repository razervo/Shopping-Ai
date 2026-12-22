import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import writeXlsxFile, { type Row } from 'write-excel-file/browser';
import type { ActualPurchase, Bill, ShoppingSession } from '../types';
import { formatDateShort, formatINR } from './units';

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadBlob(blob: Blob, filename: string): void {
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

export function triggerPrintView(): void {
  if (typeof window !== 'undefined') {
    window.print();
  }
}

// ---------------------------------------------------------------------------
// CSV EXPORTS (with UTF-8 BOM for Microsoft Excel compatibility)
// ---------------------------------------------------------------------------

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
  let grandEstimate = 0;
  let grandActual = 0;

  for (const s of sessions) {
    grandEstimate += s.estimatedTotal;
    grandActual += s.finalActualTotal;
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

  // Grand summary row
  rows.push([
    'TOTAL',
    `${sessions.length} trip(s)`,
    '',
    '',
    '',
    '',
    '',
    '',
    grandActual.toFixed(2),
    '',
    grandEstimate.toFixed(2),
    grandActual.toFixed(2),
    (grandEstimate - grandActual).toFixed(2),
  ]);

  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))].join(
      '\n',
    );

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
    'Receipt Number',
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
    b.receiptNumber || '—',
    b.status,
    b.subtotal.toFixed(2),
    b.tax.toFixed(2),
    b.discount.toFixed(2),
    b.totalAmount.toFixed(2),
    String(b.lineItems.length),
    b.discrepancyFlag ? 'Yes' : 'No',
  ]);

  const grandTotal = bills.reduce((acc, b) => acc + b.totalAmount, 0);
  rows.push(['TOTAL', `${bills.length} bills`, '', '', '', '', '', grandTotal.toFixed(2), '', '']);

  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))].join(
      '\n',
    );
  return new File([csvContent], filename, { type: 'text/csv;charset=utf-8;' });
}

export function exportBillsCSV(bills: Bill[], filename = 'shopping-hisab-bills.csv'): void {
  const file = buildBillsCSVFile(bills, filename);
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

  const totalEst = items.reduce((acc, i) => acc + (i.estimatedTotal || 0), 0);
  rows.push(['TOTAL', tripDate, '', `${items.length} item(s)`, '', '', totalEst.toFixed(2), '']);

  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))].join(
      '\n',
    );
  return new File([csvContent], filename, { type: 'text/csv;charset=utf-8;' });
}

// ---------------------------------------------------------------------------
// MULTI-SHEET EXCEL (.XLSX) WORKBOOKS via write-excel-file/browser
// ---------------------------------------------------------------------------

export async function buildTripsXLSXFile(
  reportTitle: string,
  sessions: ShoppingSession[],
  purchasesBySession: Record<string, ActualPurchase[]>,
  bills: Bill[] = [],
  filename = 'shopmint-report.xlsx',
): Promise<File> {
  const totalEst = sessions.reduce((acc, s) => acc + s.estimatedTotal, 0);
  const totalActual = sessions.reduce((acc, s) => acc + s.finalActualTotal, 0);
  const variance = totalEst - totalActual;

  // 1. Summary Sheet
  const summaryRows: Row[] = [
    [{ value: reportTitle, fontWeight: 'bold' }],
    [{ value: `Generated on ${formatDateShort(new Date().toISOString())} · ShopMint` }],
    [],
    [
      { value: 'Metric', fontWeight: 'bold' },
      { value: 'Value', fontWeight: 'bold' },
    ],
    [{ value: 'Completed Trips' }, { value: sessions.length }],
    [{ value: 'Estimated Budget' }, { value: Number(totalEst.toFixed(2)), format: '₹#,##0.00' }],
    [{ value: 'Final Expenditure' }, { value: Number(totalActual.toFixed(2)), format: '₹#,##0.00' }],
    [
      { value: variance >= 0 ? 'Net Savings' : 'Overspend' },
      { value: Number(Math.abs(variance).toFixed(2)), format: '₹#,##0.00' },
    ],
    [],
    [
      { value: 'Date', fontWeight: 'bold' },
      { value: 'Trip Title', fontWeight: 'bold' },
      { value: 'Store(s)', fontWeight: 'bold' },
      { value: 'Purchased Items', fontWeight: 'bold' },
      { value: 'Estimated (INR)', fontWeight: 'bold' },
      { value: 'Actual Spent (INR)', fontWeight: 'bold' },
      { value: 'Savings (INR)', fontWeight: 'bold' },
    ],
    ...sessions.map((s): Row => [
      { value: s.tripDate },
      { value: s.title },
      { value: s.shopNames.join(', ') || '—' },
      { value: s.purchasedCount },
      { value: Number(s.estimatedTotal.toFixed(2)), format: '₹#,##0.00' },
      { value: Number(s.finalActualTotal.toFixed(2)), format: '₹#,##0.00' },
      { value: Number(s.savingsOrOverspend.toFixed(2)), format: '₹#,##0.00' },
    ]),
  ];

  // 2. Category Breakdown Sheet
  const categoryMap = new Map<string, { total: number; count: number }>();
  for (const s of sessions) {
    for (const p of purchasesBySession[s.id] || []) {
      if (p.totalPrice <= 0) continue;
      const cat = p.category || 'Grocery';
      const cur = categoryMap.get(cat) || { total: 0, count: 0 };
      cur.total += p.totalPrice;
      cur.count += 1;
      categoryMap.set(cat, cur);
    }
  }
  const categoryRows: Row[] = [
    [{ value: 'Category', fontWeight: 'bold' }, { value: 'Items Count', fontWeight: 'bold' }, { value: 'Total Spent (INR)', fontWeight: 'bold' }, { value: 'Share of Spend', fontWeight: 'bold' }],
    ...Array.from(categoryMap.entries())
      .sort((a, b) => b[1].total - a[1].total)
      .map(([cat, info]): Row => [
        { value: cat },
        { value: info.count },
        { value: Number(info.total.toFixed(2)), format: '₹#,##0.00' },
        { value: totalActual > 0 ? Number(((info.total / totalActual) * 100).toFixed(1)) : 0, format: '0.0"%"' },
      ]),
  ];

  // 3. Itemized Purchases Sheet
  const itemRows: Row[] = [
    [
      { value: 'Trip Date', fontWeight: 'bold' },
      { value: 'Trip Title', fontWeight: 'bold' },
      { value: 'Store', fontWeight: 'bold' },
      { value: 'Item Name', fontWeight: 'bold' },
      { value: 'Category', fontWeight: 'bold' },
      { value: 'Quantity', fontWeight: 'bold' },
      { value: 'Unit', fontWeight: 'bold' },
      { value: 'Unit Price (INR)', fontWeight: 'bold' },
      { value: 'Total Price (INR)', fontWeight: 'bold' },
      { value: 'Status', fontWeight: 'bold' },
    ],
  ];
  for (const s of sessions) {
    for (const p of purchasesBySession[s.id] || []) {
      itemRows.push([
        { value: s.tripDate },
        { value: s.title },
        { value: p.shopName || s.shopNames[0] || '—' },
        { value: p.substituteName ? `${p.itemName} (sub: ${p.substituteName})` : p.itemName },
        { value: p.category },
        { value: Number(p.quantityPurchased) || 1 },
        { value: p.unit },
        { value: Number(p.unitPrice.toFixed(2)), format: '₹#,##0.00' },
        { value: Number(p.totalPrice.toFixed(2)), format: '₹#,##0.00' },
        { value: p.status },
      ]);
    }
  }

  // 4. Bills Sheet (if available)
  const sessionIds = new Set(sessions.map((s) => s.id));
  const relevantBills = bills.filter((b) => !b.sessionId || sessionIds.has(b.sessionId));
  const billRows: Row[] = [
    [
      { value: 'Date', fontWeight: 'bold' },
      { value: 'Store', fontWeight: 'bold' },
      { value: 'Receipt #', fontWeight: 'bold' },
      { value: 'Items Count', fontWeight: 'bold' },
      { value: 'Tax (INR)', fontWeight: 'bold' },
      { value: 'Discount (INR)', fontWeight: 'bold' },
      { value: 'Total Billed (INR)', fontWeight: 'bold' },
      { value: 'Status', fontWeight: 'bold' },
      { value: 'Discrepancy', fontWeight: 'bold' },
    ],
    ...relevantBills.map((b): Row => [
      { value: b.purchaseDate },
      { value: b.shopName },
      { value: b.receiptNumber || '—' },
      { value: b.lineItems.length },
      { value: Number(b.tax.toFixed(2)), format: '₹#,##0.00' },
      { value: Number(b.discount.toFixed(2)), format: '₹#,##0.00' },
      { value: Number(b.totalAmount.toFixed(2)), format: '₹#,##0.00' },
      { value: b.status },
      { value: b.discrepancyFlag ? 'Discrepancy flagged' : 'Verified' },
    ]),
  ];

  const sheets = [
    { data: summaryRows, sheet: 'Summary' },
    { data: categoryRows, sheet: 'Categories' },
    { data: itemRows, sheet: 'Itemized Purchases' },
  ];
  if (relevantBills.length > 0) {
    sheets.push({ data: billRows, sheet: 'Bills Ledger' });
  }

  // write-excel-file browser returns an object with toBlob()
  const output = (writeXlsxFile as unknown as (s: unknown) => { toBlob: () => Promise<Blob> })(sheets);
  const blob = await output.toBlob();

  return new File([blob], filename, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export async function buildEstimateXLSXFile(
  title: string,
  tripDate: string,
  items: EstimateExportItem[],
  filename = 'shopmint-estimate.xlsx',
): Promise<File> {
  const totalEst = items.reduce((acc, i) => acc + (i.estimatedTotal || 0), 0);
  const rows: Row[] = [
    [{ value: `${title} — Planned Budget`, fontWeight: 'bold' }],
    [{ value: `Planned Date: ${formatDateShort(tripDate)} · Total: ₹${totalEst.toFixed(2)}` }],
    [],
    [
      { value: 'Section', fontWeight: 'bold' },
      { value: 'Item', fontWeight: 'bold' },
      { value: 'Quantity', fontWeight: 'bold' },
      { value: 'Unit', fontWeight: 'bold' },
      { value: 'Estimated Price (INR)', fontWeight: 'bold' },
      { value: 'Status', fontWeight: 'bold' },
    ],
    ...items.map((i): Row => [
      { value: i.section || 'Grocery' },
      { value: i.name },
      { value: Number(i.quantity) || 1 },
      { value: i.unit },
      { value: Number((i.estimatedTotal || 0).toFixed(2)), format: '₹#,##0.00' },
      { value: i.status || 'planned' },
    ]),
    [],
    [
      { value: 'TOTAL', fontWeight: 'bold' },
      { value: `${items.length} items` },
      { value: '' },
      { value: '' },
      { value: Number(totalEst.toFixed(2)), fontWeight: 'bold', format: '₹#,##0.00' },
      { value: '' },
    ],
  ];

  const output = writeXlsxFile(rows, {
    sheet: 'Budget Estimate',
  });
  const blob = await (output as { toBlob: () => Promise<Blob> }).toBlob();

  return new File([blob], filename, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

// ---------------------------------------------------------------------------
// EXECUTIVE PDFS & PRINTABLE CHECKLISTS (jspdf + jspdf-autotable)
// ---------------------------------------------------------------------------

export function buildTripsPDFFile(
  title: string,
  sessions: ShoppingSession[],
  purchasesBySession: Record<string, ActualPurchase[]>,
  filename = 'shopmint-report.pdf',
  bills: Bill[] = [],
): File {
  const doc = new jsPDF();
  const totalEstimated = sessions.reduce((acc, s) => acc + s.estimatedTotal, 0);
  const totalActual = sessions.reduce((acc, s) => acc + s.finalActualTotal, 0);
  const diff = totalEstimated - totalActual;

  // Header Banner
  doc.setFillColor(10, 92, 72); // #0A5C48 Deep Emerald
  doc.rect(0, 0, 210, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text('ShopMint', 14, 12);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`${title}  |  Generated ${formatDateShort(new Date().toISOString())}`, 14, 20);

  // KPI Strip
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 30, 182, 16, 2, 2, 'FD');

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(7.5);
  doc.text('TRIPS', 18, 36);
  doc.text('ESTIMATED BUDGET', 62, 36);
  doc.text('ACTUAL SPENT', 114, 36);
  doc.text(diff >= 0 ? 'NET SAVINGS' : 'OVER BUDGET', 160, 36);

  doc.setTextColor(17, 24, 39);
  doc.setFontSize(10.5);
  doc.setFont('helvetica', 'bold');
  doc.text(String(sessions.length), 18, 42);
  doc.text(`Rs. ${totalEstimated.toFixed(2)}`, 62, 42);
  doc.text(`Rs. ${totalActual.toFixed(2)}`, 114, 42);
  doc.setTextColor(diff >= 0 ? 10 : 194, diff >= 0 ? 92 : 74, diff >= 0 ? 72 : 14);
  doc.text(`Rs. ${Math.abs(diff).toFixed(2)}`, 160, 42);

  // Trips Summary Table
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
    startY: 50,
    head: [['Date', 'Trip', 'Store(s)', 'Items', 'Estimate', 'Actual', 'Variance']],
    body: summaryRows,
    headStyles: { fillColor: [10, 92, 72] },
    styles: { fontSize: 8 },
  });

  // Category Breakdown Table
  const categoryMap = new Map<string, number>();
  for (const s of sessions) {
    for (const p of purchasesBySession[s.id] || []) {
      if (p.totalPrice > 0) {
        categoryMap.set(p.category, (categoryMap.get(p.category) || 0) + p.totalPrice);
      }
    }
  }

  let lastY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 80;

  if (categoryMap.size > 0) {
    if (lastY > 220) {
      doc.addPage();
      lastY = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(17, 24, 39);
    doc.text('Category Spending Breakdown', 14, lastY + 8);

    const categoryRows = Array.from(categoryMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([cat, amount]) => [
        cat,
        `Rs. ${amount.toFixed(2)}`,
        totalActual > 0 ? `${((amount / totalActual) * 100).toFixed(1)}%` : '0%',
      ]);

    autoTable(doc, {
      startY: lastY + 11,
      head: [['Category', 'Total Spent', '% of Spend']],
      body: categoryRows,
      headStyles: { fillColor: [224, 90, 22] }, // ShopMint warm accent
      styles: { fontSize: 8 },
    });
    lastY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || lastY + 20;
  }

  // Bills Ledger Table (if any)
  const sessionIds = new Set(sessions.map((s) => s.id));
  const relevantBills = bills.filter((b) => !b.sessionId || sessionIds.has(b.sessionId));
  if (relevantBills.length > 0) {
    if (lastY > 220) {
      doc.addPage();
      lastY = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(17, 24, 39);
    doc.text('Attached Bills Ledger', 14, lastY + 8);

    const billRows = relevantBills.map((b) => [
      formatDateShort(b.purchaseDate),
      b.shopName || 'Store Receipt',
      b.receiptNumber ? `#${b.receiptNumber}` : '—',
      String(b.lineItems.length),
      `Rs. ${b.tax.toFixed(2)}`,
      `Rs. ${b.discount.toFixed(2)}`,
      `Rs. ${b.totalAmount.toFixed(2)}`,
      b.status === 'verified' ? 'Verified' : 'Pending',
    ]);

    autoTable(doc, {
      startY: lastY + 11,
      head: [['Date', 'Store', 'Receipt #', 'Lines', 'Tax', 'Discount', 'Total Billed', 'Status']],
      body: billRows,
      headStyles: { fillColor: [17, 150, 117] },
      styles: { fontSize: 8 },
    });
    lastY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || lastY + 20;
  }

  // Itemized Purchases Table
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
    if (lastY > 210) {
      doc.addPage();
      lastY = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(17, 24, 39);
    doc.text('Itemized Purchase Lines', 14, lastY + 8);

    autoTable(doc, {
      startY: lastY + 11,
      head: [['Date', 'Item', 'Category', 'Qty', 'Store', 'Total', 'Status']],
      body: itemRows.slice(0, 450),
      headStyles: { fillColor: [10, 92, 72] },
      styles: { fontSize: 7.5 },
    });
  }

  // Page Numbers
  const pageCount = (doc as unknown as { internal: { getNumberOfPages: () => number } }).internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(`ShopMint · Smart Household Grocery Ledger  |  Page ${i} of ${pageCount}`, 14, 290);
  }

  const blob = doc.output('blob');
  return new File([blob], filename, { type: 'application/pdf' });
}

export function exportTripsPDF(
  title: string,
  sessions: ShoppingSession[],
  purchasesBySession: Record<string, ActualPurchase[]>,
  filename = 'shopping-hisab-report.pdf',
  bills: Bill[] = [],
): void {
  const file = buildTripsPDFFile(title, sessions, purchasesBySession, filename, bills);
  downloadBlob(file, file.name);
}

export function buildChecklistPDFFile(
  title: string,
  items: Array<{ name: string; quantity: number; unit: string; section?: string; estimatedTotal?: number }>,
  filename = 'shopmint-checklist.pdf',
): File {
  const doc = new jsPDF();
  const totalEst = items.reduce((acc, i) => acc + (i.estimatedTotal || 0), 0);

  // Header Banner
  doc.setFillColor(10, 92, 72);
  doc.rect(0, 0, 210, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text('ShopMint — Grocery Checklist', 14, 11);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`${title}  |  ${items.length} items  |  ${formatDateShort(new Date().toISOString())}`, 14, 18);

  const rows = items.map((i) => [
    '[   ]',
    i.section || 'Grocery',
    i.name,
    `${i.quantity} ${i.unit}`,
    i.estimatedTotal && i.estimatedTotal > 0 ? `Rs. ${i.estimatedTotal.toFixed(2)}` : '—',
  ]);

  autoTable(doc, {
    startY: 30,
    head: [['Tick', 'Section / Aisle', 'Item Description', 'Quantity', 'Est. Price']],
    body: rows,
    headStyles: { fillColor: [10, 92, 72] },
    columnStyles: {
      0: { cellWidth: 16, halign: 'center' },
    },
    styles: { fontSize: 8.5 },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 80;
  if (totalEst > 0) {
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(10, 92, 72);
    doc.text(`Estimated Total Budget: Rs. ${totalEst.toFixed(2)}`, 14, finalY + 10);
  }

  const pageCount = (doc as unknown as { internal: { getNumberOfPages: () => number } }).internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(`ShopMint Grocery Checklist  |  Page ${i} of ${pageCount}`, 14, 290);
  }

  const blob = doc.output('blob');
  return new File([blob], filename, { type: 'application/pdf' });
}

export function buildBillsPDFFile(
  title: string,
  bills: Bill[],
  filename = 'shopmint-bills.pdf',
): File {
  const doc = new jsPDF();
  const totalAmount = bills.reduce((acc, b) => acc + b.totalAmount, 0);
  const totalTax = bills.reduce((acc, b) => acc + b.tax, 0);
  const totalDiscount = bills.reduce((acc, b) => acc + b.discount, 0);
  const verifiedCount = bills.filter((b) => b.status === 'verified').length;

  // Header Banner
  doc.setFillColor(10, 92, 72);
  doc.rect(0, 0, 210, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text('ShopMint — Bills & Receipts Statement', 14, 12);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`${title}  |  Generated ${formatDateShort(new Date().toISOString())}`, 14, 20);

  // Summary Cards
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 30, 182, 16, 2, 2, 'FD');

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(7.5);
  doc.text('TOTAL BILLS', 18, 36);
  doc.text('VERIFIED', 62, 36);
  doc.text('TOTAL TAX / FEES', 114, 36);
  doc.text('TOTAL BILLED', 160, 36);

  doc.setTextColor(17, 24, 39);
  doc.setFontSize(10.5);
  doc.setFont('helvetica', 'bold');
  doc.text(String(bills.length), 18, 42);
  doc.text(`${verifiedCount} of ${bills.length}`, 62, 42);
  doc.text(`Rs. ${totalTax.toFixed(2)} (disc: Rs. ${totalDiscount.toFixed(2)})`, 114, 42);
  doc.text(`Rs. ${totalAmount.toFixed(2)}`, 160, 42);

  const rows = bills.map((b) => [
    formatDateShort(b.purchaseDate),
    b.shopName || 'Store bill',
    b.receiptNumber ? `#${b.receiptNumber}` : '—',
    String(b.lineItems.length),
    `Rs. ${b.tax.toFixed(2)}`,
    `Rs. ${b.discount.toFixed(2)}`,
    `Rs. ${b.totalAmount.toFixed(2)}`,
    b.status === 'verified' ? 'Verified' : 'Pending',
  ]);

  autoTable(doc, {
    startY: 50,
    head: [['Date', 'Store', 'Receipt #', 'Lines', 'Tax', 'Discount', 'Total Billed', 'Status']],
    body: rows,
    headStyles: { fillColor: [10, 92, 72] },
    styles: { fontSize: 8 },
  });

  const pageCount = (doc as unknown as { internal: { getNumberOfPages: () => number } }).internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(`ShopMint Bills Statement  |  Page ${i} of ${pageCount}`, 14, 290);
  }

  const blob = doc.output('blob');
  return new File([blob], filename, { type: 'application/pdf' });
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
  doc.rect(0, 0, 210, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text('ShopMint — Budget Estimate', 14, 12);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`${title}  |  Planned Date: ${formatDateShort(tripDate)}`, 14, 20);

  doc.setTextColor(17, 24, 39);
  doc.setFontSize(10.5);
  doc.setFont('helvetica', 'bold');
  doc.text(`Items: ${items.length}   |   Estimated Budget: Rs. ${totalEstimated.toFixed(2)}`, 14, 34);

  const rows = items.map((i) => [
    i.section || 'Grocery',
    i.name,
    `${i.quantity} ${i.unit}`,
    i.estimatedTotal && i.estimatedTotal > 0 ? `Rs. ${i.estimatedTotal.toFixed(2)}` : 'No price',
    i.status || 'planned',
  ]);

  autoTable(doc, {
    startY: 40,
    head: [['Section / Aisle', 'Item Description', 'Qty', 'Estimated Total', 'Status']],
    body: rows,
    headStyles: { fillColor: [10, 92, 72] },
    styles: { fontSize: 8.5 },
  });

  const blob = doc.output('blob');
  return new File([blob], filename, { type: 'application/pdf' });
}

// ---------------------------------------------------------------------------
// 2X RETINA CANVAS PNG CARD GENERATOR
// ---------------------------------------------------------------------------

export async function generateReceiptCardPNG(data: {
  title: string;
  subtitle: string;
  estimatedTotal?: number;
  actualTotal?: number;
  savings?: number;
  items: Array<{ name: string; quantity: number; unit: string; price?: number }>;
  categoryBreakdown?: Array<{ name: string; total: number }>;
  tagline?: string;
  filename?: string;
}): Promise<File> {
  const width = 1080;
  const cardItems = data.items.slice(0, 12);
  const categories = (data.categoryBreakdown || []).slice(0, 4);

  let height = 620 + cardItems.length * 48;
  if (categories.length > 0) height += 160;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize canvas context');

  // Background
  ctx.fillStyle = '#063B2F';
  ctx.fillRect(0, 0, width, height);

  // Card Body
  const margin = 48;
  const innerW = width - margin * 2;
  const innerH = height - margin * 2;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(margin, margin, innerW, innerH, 36);
  ctx.fill();

  // Top Deep Emerald Header inside card
  ctx.fillStyle = '#0A5C48';
  ctx.beginPath();
  ctx.roundRect(margin, margin, innerW, 140, [36, 36, 0, 0]);
  ctx.fill();

  // ShopMint Emblem & Wordmark in header
  ctx.fillStyle = '#F2A93B'; // Gold sparkle
  ctx.font = 'bold 32px sans-serif';
  ctx.fillText('✦ ShopMint', margin + 36, margin + 60);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(data.title.slice(0, 40), margin + 36, margin + 104);

  ctx.fillStyle = '#A7D7C9';
  ctx.font = '18px sans-serif';
  ctx.fillText(data.subtitle.slice(0, 50), margin + innerW - 320, margin + 60);

  // KPI Row
  let cursorY = margin + 180;
  if (typeof data.actualTotal === 'number' || typeof data.estimatedTotal === 'number') {
    const kpiW = (innerW - 72 - 32) / 3;
    const kpis = [
      { label: 'ESTIMATED', value: formatINR(data.estimatedTotal || 0), color: '#5B6472' },
      { label: 'ACTUAL SPENT', value: formatINR(data.actualTotal || 0), color: '#111827' },
      {
        label: (data.savings || 0) >= 0 ? 'NET SAVINGS' : 'OVERSPEND',
        value: formatINR(Math.abs(data.savings || 0)),
        color: (data.savings || 0) >= 0 ? '#0A5C48' : '#C24A0E',
      },
    ];

    kpis.forEach((kpi, idx) => {
      const kpiX = margin + 36 + idx * (kpiW + 16);
      ctx.fillStyle = '#F4F6F9';
      ctx.beginPath();
      ctx.roundRect(kpiX, cursorY, kpiW, 90, 18);
      ctx.fill();

      ctx.fillStyle = '#5B6472';
      ctx.font = 'bold 15px sans-serif';
      ctx.fillText(kpi.label, kpiX + 20, cursorY + 34);

      ctx.fillStyle = kpi.color;
      ctx.font = 'bold 26px monospace';
      ctx.fillText(kpi.value, kpiX + 20, cursorY + 70);
    });

    cursorY += 120;
  }

  // Category Spend Bars (if any)
  if (categories.length > 0) {
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('Top Spending Categories', margin + 36, cursorY + 10);
    cursorY += 34;

    const maxCat = Math.max(...categories.map((c) => c.total), 1);
    categories.forEach((cat) => {
      ctx.fillStyle = '#5B6472';
      ctx.font = '16px sans-serif';
      ctx.fillText(cat.name, margin + 36, cursorY + 16);

      ctx.fillStyle = '#111827';
      ctx.font = 'bold 16px monospace';
      const valStr = formatINR(cat.total);
      ctx.fillText(valStr, margin + innerW - 36 - ctx.measureText(valStr).width, cursorY + 16);

      // Bar
      const barY = cursorY + 24;
      const barW = innerW - 72;
      ctx.fillStyle = '#E7ECF2';
      ctx.beginPath();
      ctx.roundRect(margin + 36, barY, barW, 8, 4);
      ctx.fill();

      const fillW = Math.max(12, (cat.total / maxCat) * barW);
      ctx.fillStyle = '#119675';
      ctx.beginPath();
      ctx.roundRect(margin + 36, barY, fillW, 8, 4);
      ctx.fill();

      cursorY += 46;
    });

    cursorY += 20;
  }

  // Itemized Lines
  if (cardItems.length > 0) {
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('Purchased Items', margin + 36, cursorY + 10);
    cursorY += 32;

    ctx.strokeStyle = '#E7ECF2';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(margin + 36, cursorY);
    ctx.lineTo(margin + innerW - 36, cursorY);
    ctx.stroke();
    cursorY += 16;

    cardItems.forEach((it) => {
      ctx.fillStyle = '#111827';
      ctx.font = '18px sans-serif';
      const label = `• ${it.name} (${it.quantity} ${it.unit})`;
      ctx.fillText(label.slice(0, 36), margin + 36, cursorY + 20);

      if (typeof it.price === 'number' && it.price > 0) {
        ctx.fillStyle = '#0A5C48';
        ctx.font = 'bold 18px monospace';
        const pStr = formatINR(it.price);
        ctx.fillText(pStr, margin + innerW - 36 - ctx.measureText(pStr).width, cursorY + 20);
      }
      cursorY += 42;
    });
  }

  // Footer Tagline
  ctx.fillStyle = '#5B6472';
  ctx.font = '16px sans-serif';
  const tag = data.tagline || 'ShopMint · Smart Household Grocery Ledger';
  ctx.fillText(tag, margin + 36, margin + innerH - 30);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to generate PNG blob'));
        return;
      }
      const fname = data.filename || 'shopmint-card.png';
      resolve(new File([blob], fname, { type: 'image/png' }));
    }, 'image/png');
  });
}

export async function generateChecklistCardPNG(data: {
  title: string;
  subtitle: string;
  items: Array<{ name: string; quantity: number; unit: string; section?: string; price?: number }>;
  filename?: string;
}): Promise<File> {
  const width = 1080;
  const listItems = data.items.slice(0, 16);
  const height = 480 + listItems.length * 52;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize canvas context');

  // Outer Background
  ctx.fillStyle = '#063B2F';
  ctx.fillRect(0, 0, width, height);

  // Card Body
  const margin = 48;
  const innerW = width - margin * 2;
  const innerH = height - margin * 2;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(margin, margin, innerW, innerH, 36);
  ctx.fill();

  // Header Banner
  ctx.fillStyle = '#0A5C48';
  ctx.beginPath();
  ctx.roundRect(margin, margin, innerW, 140, [36, 36, 0, 0]);
  ctx.fill();

  ctx.fillStyle = '#F2A93B';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText('✦ ShopMint Grocery Checklist', margin + 36, margin + 60);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(data.title.slice(0, 42), margin + 36, margin + 104);

  ctx.fillStyle = '#A7D7C9';
  ctx.font = '18px sans-serif';
  ctx.fillText(data.subtitle.slice(0, 40), margin + innerW - 320, margin + 60);

  // List Rows with Checkboxes
  let cursorY = margin + 180;
  listItems.forEach((it) => {
    // Checkbox box
    ctx.strokeStyle = '#0A5C48';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(margin + 36, cursorY, 26, 26, 6);
    ctx.stroke();

    // Item text
    ctx.fillStyle = '#111827';
    ctx.font = '20px sans-serif';
    const text = `${it.name} (${it.quantity} ${it.unit})${it.section ? ` · ${it.section}` : ''}`;
    ctx.fillText(text.slice(0, 44), margin + 76, cursorY + 21);

    if (it.price && it.price > 0) {
      ctx.fillStyle = '#5B6472';
      ctx.font = '18px monospace';
      const pStr = formatINR(it.price);
      ctx.fillText(pStr, margin + innerW - 36 - ctx.measureText(pStr).width, cursorY + 21);
    }

    cursorY += 50;
  });

  // Footer
  ctx.fillStyle = '#5B6472';
  ctx.font = '16px sans-serif';
  ctx.fillText('Shop fast, shop smart · ShopMint', margin + 36, margin + innerH - 30);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to generate PNG blob'));
        return;
      }
      const fname = data.filename || 'shopmint-checklist.png';
      resolve(new File([blob], fname, { type: 'image/png' }));
    }, 'image/png');
  });
}
