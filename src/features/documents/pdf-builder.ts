import type { BusinessProfile } from '@/features/business-profile/types';
import type { Invoice } from '@/features/invoices/types';
import type { Quotation } from '@/features/quotations/types';

export type PdfRenderOptions = {
  includeWatermark?: boolean;
};

type PdfPageLine =
  | { kind: 'text'; x: number; y: number; text: string; size: number; bold?: boolean; color?: [number, number, number] }
  | { kind: 'rule'; x1: number; y1: number; x2: number; y2: number; width?: number; color?: [number, number, number] };

function toPdfAscii(value: string): string {
  return value
    .replace(/₹/g, 'INR ')
    .replace(/—/g, '-')
    .replace(/–/g, '-')
    .replace(/−/g, '-')
    .replace(/·/g, '|')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function escapePdfText(value: string): string {
  return toPdfAscii(value)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function formatPdfMoney(value: number): string {
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return value < 0 ? `-INR ${formatted}` : `INR ${formatted}`;
}

function formatPdfDate(value: string | null | undefined): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return toPdfAscii(d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }));
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = toPdfAscii(text).trim();
  if (!clean) return ['-'];
  const lines: string[] = [];
  for (const paragraph of clean.split(/\r?\n/)) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      if (word.length > maxChars) {
        if (current) {
          lines.push(current);
          current = '';
        }
        for (let i = 0; i < word.length; i += maxChars) {
          lines.push(word.slice(i, i + maxChars));
        }
        continue;
      }
      const next = current ? `${current} ${word}` : word;
      if (next.length > maxChars) {
        lines.push(current);
        current = word;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : ['-'];
}

function buildPdfFromPages(pages: PdfPageLine[][], includeWatermark: boolean): Uint8Array {
  const objects: string[] = [];
  const addObj = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const pagesId = addObj(''); // placeholder for /Pages
  const pageIds: number[] = [];

  for (const lines of pages) {
    const commands: string[] = [];

    if (includeWatermark) {
      // Subtle diagonal QuoteFlow watermark behind content
      commands.push('q');
      commands.push('0.91 0.93 0.92 rg');
      commands.push('BT');
      commands.push(`/F2 56 Tf`);
      // Rotation matrix for ~32 deg centered on A4 (595 x 842)
      commands.push('0.848 0.530 -0.530 0.848 165 335 Tm');
      commands.push('(QuoteFlow) Tj');
      commands.push('ET');
      commands.push('Q');
    }

    for (const item of lines) {
      if (item.kind === 'rule') {
        const [r, g, b] = item.color ?? [0.82, 0.85, 0.83];
        commands.push('q');
        commands.push(`${r} ${g} ${b} RG`);
        commands.push(`${item.width ?? 0.75} w`);
        commands.push(`${item.x1} ${item.y1} m ${item.x2} ${item.y2} l S`);
        commands.push('Q');
      } else {
        const [r, g, b] = item.color ?? [0.1, 0.14, 0.16];
        const fontRef = item.bold ? '/F2' : '/F1';
        commands.push('BT');
        commands.push(`${r} ${g} ${b} rg`);
        commands.push(`${fontRef} ${item.size} Tf`);
        commands.push(`1 0 0 1 ${item.x} ${item.y} Tm`);
        commands.push(`(${escapePdfText(item.text)}) Tj`);
        commands.push('ET');
      }
    }

    const stream = commands.join('\n');
    const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

  const chunks: string[] = ['%PDF-1.4\n'];
  const offsets: number[] = [0];
  let currentOffset = chunks[0].length;

  for (let i = 0; i < objects.length; i++) {
    offsets.push(currentOffset);
    const objStr = `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    chunks.push(objStr);
    currentOffset += objStr.length;
  }

  const xrefOffset = currentOffset;
  chunks.push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= objects.length; i++) {
    chunks.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  chunks.push(`trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const full = chunks.join('');
  const bytes = new Uint8Array(full.length);
  for (let i = 0; i < full.length; i++) {
    bytes[i] = full.charCodeAt(i) & 0xff;
  }
  return bytes;
}

class PdfCursor {
  pages: PdfPageLine[][] = [[]];
  y = 790;
  readonly left = 42;
  readonly right = 553;
  readonly bottom = 52;

  private current(): PdfPageLine[] {
    return this.pages[this.pages.length - 1];
  }

  ensureSpace(needed: number) {
    if (this.y - needed < this.bottom) {
      this.pages.push([]);
      this.y = 790;
    }
  }

  text(x: number, text: string, size = 10, bold = false, color?: [number, number, number]) {
    this.ensureSpace(size + 6);
    this.current().push({ kind: 'text', x, y: this.y, text, size, bold, color });
  }

  line(text: string, size = 10, bold = false, color?: [number, number, number], maxChars = 92) {
    for (const part of wrapText(text, maxChars)) {
      this.ensureSpace(size + 5);
      this.current().push({ kind: 'text', x: this.left, y: this.y, text: part, size, bold, color });
      this.y -= size + 5;
    }
  }

  rule(color?: [number, number, number], width = 0.75) {
    this.ensureSpace(10);
    this.current().push({ kind: 'rule', x1: this.left, y1: this.y, x2: this.right, y2: this.y, color, width });
    this.y -= 10;
  }

  gap(pts = 8) {
    this.y -= pts;
  }
}

const INVOICE_DOC_LABELS: Record<Invoice['documentType'], string> = {
  tax_invoice: 'TAX INVOICE',
  bill_of_supply: 'BILL OF SUPPLY',
  non_gst_invoice: 'NON-GST INVOICE',
};

export function buildInvoicePdfBytes(invoice: Invoice, options: PdfRenderOptions = {}): Uint8Array {
  const includeWatermark = options.includeWatermark !== false;
  const c = new PdfCursor();

  c.line(INVOICE_DOC_LABELS[invoice.documentType], 18, true, [0, 0.29, 0.25]);
  c.line(
    `${invoice.invoiceNumber ?? 'DRAFT'}   |   Status: ${invoice.status.toUpperCase()}`,
    11,
    true,
    [0.2, 0.24, 0.25]
  );
  c.gap(4);
  c.rule([0, 0.29, 0.25], 1.2);

  c.line('SUPPLIER', 9, true, [0.38, 0.42, 0.4]);
  c.line(`Business: ${invoice.supplierSnapshot?.businessName || invoice.supplierSnapshot?.name || '-'}`, 10);
  if (invoice.supplierSnapshot?.gstin) c.line(`GSTIN: ${invoice.supplierSnapshot.gstin}`, 10);
  if (invoice.supplierSnapshot?.address) c.line(`Address: ${invoice.supplierSnapshot.address}`, 10);
  c.line(`State code: ${invoice.supplierSnapshot?.stateCode || '-'}`, 10);
  c.gap(6);

  if (invoice.clientSnapshot) {
    c.line('CLIENT', 9, true, [0.38, 0.42, 0.4]);
    c.line(`Name: ${invoice.clientSnapshot.name}`, 10);
    if (invoice.clientSnapshot.businessName) c.line(`Business: ${invoice.clientSnapshot.businessName}`, 10);
    c.line(`Phone: ${invoice.clientSnapshot.phone}`, 10);
    if (invoice.clientSnapshot.gstin) c.line(`GSTIN: ${invoice.clientSnapshot.gstin}`, 10);
    if (invoice.clientSnapshot.billingAddress) c.line(`Address: ${invoice.clientSnapshot.billingAddress}`, 10);
    c.gap(6);
  }

  c.line('DOCUMENT DETAILS', 9, true, [0.38, 0.42, 0.4]);
  c.line(`Created: ${formatPdfDate(invoice.createdAt)}   |   Place of supply: ${invoice.placeOfSupply} (${invoice.isInterState ? 'Inter-state IGST' : 'Intra-state CGST+SGST'})`, 9.5);
  if (invoice.finalizedAt) c.line(`Finalized: ${formatPdfDate(invoice.finalizedAt)}   |   FY: ${invoice.financialYear ?? '-'}`, 9.5);
  if (invoice.cancelledAt) c.line(`Cancelled: ${formatPdfDate(invoice.cancelledAt)}`, 9.5);
  c.gap(6);
  c.rule();

  c.line('LINE ITEMS', 9, true, [0.38, 0.42, 0.4]);
  invoice.items.forEach((item, idx) => {
    const hsn = item.hsnSac ? ` | HSN/SAC: ${item.hsnSac}` : '';
    c.line(`${idx + 1}. ${item.description}${hsn}`, 10, true);
    c.line(
      `   Qty ${item.quantity} x ${formatPdfMoney(item.unitRate)} | Disc ${item.discountPercent}% | GST ${item.gstRatePercent}% | Taxable ${formatPdfMoney(item.taxableValue)} | Total ${formatPdfMoney(item.lineTotal)}`,
      9,
      false,
      [0.32, 0.35, 0.34]
    );
  });

  c.gap(4);
  c.rule();
  c.line(`Taxable value: ${formatPdfMoney(invoice.taxSummary.taxableTotal)}`, 10);
  if (invoice.isInterState) {
    c.line(`IGST: ${formatPdfMoney(invoice.taxSummary.totalIgst)}`, 10);
  } else {
    c.line(`CGST: ${formatPdfMoney(invoice.taxSummary.totalCgst)}`, 10);
    c.line(`SGST: ${formatPdfMoney(invoice.taxSummary.totalSgst)}`, 10);
  }
  c.line(`Total tax: ${formatPdfMoney(invoice.taxSummary.totalTax)}`, 10);
  c.line(`GRAND TOTAL: ${formatPdfMoney(invoice.taxSummary.grandTotal)}`, 12, true, [0.14, 0.49, 0.18]);

  if (invoice.notes) {
    c.gap(6);
    c.line('NOTES', 9, true, [0.38, 0.42, 0.4]);
    c.line(invoice.notes, 9.5);
  }
  if (invoice.terms) {
    c.gap(6);
    c.line('TERMS & CONDITIONS', 9, true, [0.38, 0.42, 0.4]);
    c.line(invoice.terms, 9.5);
  }

  c.gap(10);
  c.rule();
  c.line('Generated with QuoteFlow. Verify all details and tax treatment before relying on this document.', 8, false, [0.45, 0.48, 0.46]);

  return buildPdfFromPages(c.pages, includeWatermark);
}

export function buildQuotationPdfBytes(
  quotation: Quotation,
  businessProfile?: BusinessProfile | null,
  options: PdfRenderOptions = {}
): Uint8Array {
  const includeWatermark = options.includeWatermark !== false;
  const c = new PdfCursor();

  c.line('QUOTATION', 18, true, [0, 0.29, 0.25]);
  c.line(`${quotation.quotationNumber}   |   Status: ${quotation.status.toUpperCase()}`, 11, true, [0.2, 0.24, 0.25]);
  c.gap(4);
  c.rule([0, 0.29, 0.25], 1.2);

  if (businessProfile) {
    c.line('FROM', 9, true, [0.38, 0.42, 0.4]);
    c.line(`Business: ${businessProfile.businessName || businessProfile.ownerName}`, 10);
    if (businessProfile.gstin) c.line(`GSTIN: ${businessProfile.gstin}`, 10);
    if (businessProfile.address) c.line(`Address: ${businessProfile.address}`, 10);
    c.gap(6);
  }

  if (quotation.clientSnapshot) {
    c.line('PREPARED FOR', 9, true, [0.38, 0.42, 0.4]);
    c.line(`Name: ${quotation.clientSnapshot.name}`, 10);
    if (quotation.clientSnapshot.businessName) c.line(`Business: ${quotation.clientSnapshot.businessName}`, 10);
    c.line(`Phone: ${quotation.clientSnapshot.phone}`, 10);
    c.gap(6);
  }

  c.line(`Created: ${formatPdfDate(quotation.createdAt)}   |   Updated: ${formatPdfDate(quotation.updatedAt)}`, 9.5);
  c.gap(6);
  c.rule();

  c.line('ITEMS', 9, true, [0.38, 0.42, 0.4]);
  quotation.items.forEach((item, idx) => {
    c.line(`${idx + 1}. ${item.description}`, 10, true);
    c.line(
      `   Qty ${item.quantity} x ${formatPdfMoney(item.unitRate)} | Disc ${item.discountPercent}% | Total ${formatPdfMoney(item.total)}`,
      9,
      false,
      [0.32, 0.35, 0.34]
    );
  });

  c.gap(4);
  c.rule();
  c.line(`Subtotal: ${formatPdfMoney(quotation.subtotal)}`, 10);
  if (quotation.discountAmount > 0) {
    c.line(`Discount (${quotation.discountPercent}%): -${formatPdfMoney(quotation.discountAmount)}`, 10);
  }
  c.line(`GRAND TOTAL: ${formatPdfMoney(quotation.grandTotal)}`, 12, true, [0.14, 0.49, 0.18]);

  if (quotation.notes) {
    c.gap(6);
    c.line('NOTES', 9, true, [0.38, 0.42, 0.4]);
    c.line(quotation.notes, 9.5);
  }

  c.gap(10);
  c.rule();
  c.line('Generated with QuoteFlow. Quotation document - not a tax invoice.', 8, false, [0.45, 0.48, 0.46]);

  return buildPdfFromPages(c.pages, includeWatermark);
}
