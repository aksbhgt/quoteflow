import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import type { BusinessProfile } from '@/features/business-profile/types';
import type { Invoice } from '@/features/invoices/types';
import { formatINR } from '@/features/quotations/formatting';
import type { Quotation } from '@/features/quotations/types';
import { buildInvoicePdfBytes, buildQuotationPdfBytes, type PdfRenderOptions } from './pdf-builder';

export class PdfExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdfExportError';
  }
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character];
  });
}

function dateLabel(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function money(value: number): string {
  return escapeHtml(formatINR(value));
}

function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || 'document';
}

export function getQuotationPdfFilename(quotation: Pick<Quotation, 'quotationNumber'>): string {
  return `${sanitizeFilename(quotation.quotationNumber || 'Quotation')}.pdf`;
}

export function getInvoicePdfFilename(invoice: Pick<Invoice, 'invoiceNumber' | 'status'>): string {
  if (invoice.status === 'draft' || !invoice.invoiceNumber) {
    return 'Invoice-Draft.pdf';
  }
  return `${sanitizeFilename(invoice.invoiceNumber)}.pdf`;
}

function detail(label: string, value: unknown): string {
  const rendered = escapeHtml(value || '—');
  return `<p><strong>${escapeHtml(label)}:</strong> ${rendered}</p>`;
}

function page(title: string, body: string, options: PdfRenderOptions = {}): string {
  const includeWatermark = options.includeWatermark !== false;
  const watermarkHtml = includeWatermark
    ? '<div class="qf-watermark" aria-hidden="true">QuoteFlow</div>'
    : '';
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4; margin: 18mm 14mm 20mm 14mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; color: #252923; font-size: 10px; line-height: 1.5; margin: 0; position: relative; }
    .doc-content { position: relative; z-index: 1; }
    .qf-watermark {
      position: fixed;
      top: 48%;
      left: 50%;
      transform: translate(-50%, -50%) rotate(-32deg);
      font-size: 72px;
      font-weight: 700;
      letter-spacing: 6px;
      color: rgba(0, 75, 64, 0.07);
      white-space: nowrap;
      pointer-events: none;
      user-select: none;
      z-index: 0;
    }
    h1 { font-size: 22px; margin: 0 0 4px; }
    h2 { font-size: 11px; text-transform: uppercase; letter-spacing: .7px; color: #62685f; border-bottom: 1px solid #dfe3dc; padding-bottom: 5px; margin: 22px 0 9px; }
    p { margin: 2px 0; overflow-wrap: anywhere; word-break: break-word; }
    .top { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; border-bottom: 2px solid #004B40; padding-bottom: 14px; margin-bottom: 18px; }
    .muted { color: #697168; }
    .number { font-size: 13px; font-weight: bold; text-align: right; }
    .status { display: inline-block; margin-top: 7px; padding: 5px 9px; border: 1px solid #a9b1a8; font-weight: bold; font-size: 9px; letter-spacing: .5px; }
    .warning { margin: 14px 0; padding: 10px 12px; border: 1px solid #d9b77a; background: #fff8e9; color: #624b20; font-weight: bold; overflow-wrap: anywhere; }
    .draft-banner { margin: 14px 0; padding: 10px 14px; border: 1.5px solid #b85c5c; background: #fff5f5; color: #8a1f1f; font-weight: 700; font-size: 11px; letter-spacing: .8px; text-align: center; }
    .grid { display: flex; gap: 24px; }
    .grid > section { flex: 1; min-width: 0; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 9px; }
    th { text-align: left; background: #eef1ec; color: #38443a; padding: 7px 5px; border-bottom: 1px solid #cbd2c9; }
    td { padding: 7px 5px; border-bottom: 1px solid #e6e9e4; vertical-align: top; overflow-wrap: anywhere; word-break: break-word; }
    .right { text-align: right; white-space: nowrap; }
    .money { color: #247c2f; font-weight: bold; }
    .totals { width: 58%; margin-left: auto; margin-top: 14px; }
    .totals td { border: 0; padding: 4px 5px; }
    .grand td { border-top: 2px solid #004B40; font-size: 12px; font-weight: bold; padding-top: 9px; }
    .notes { white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
    .footer { border-top: 1px solid #dfe3dc; margin-top: 28px; padding-top: 9px; color: #737a71; font-size: 8px; }
    @media print { thead { display: table-header-group; } tr { page-break-inside: avoid; } .top, .grid, .totals { page-break-inside: avoid; } }
  </style>
</head>
<body>
  ${watermarkHtml}
  <div class="doc-content">
    ${body}
    <footer class="footer">Generated using QuoteFlow. Verify all details before sharing or relying on this document.</footer>
  </div>
</body>
</html>`;
}

export function buildQuotationPdfHtml(
  quotation: Quotation,
  businessProfile?: BusinessProfile | null,
  options: PdfRenderOptions = {}
): string {
  const client = quotation.clientSnapshot;
  const rows = quotation.items.map((item, index) => `
    <tr>
      <td>${index + 1}</td>
      <td>${escapeHtml(item.description)}</td>
      <td class="right">${escapeHtml(item.quantity)}</td>
      <td class="right">${money(item.unitRate)}</td>
      <td class="right">${escapeHtml(item.discountPercent)}%</td>
      <td class="right">${money(item.total)}</td>
    </tr>`).join('');

  const body = `
    <div class="top">
      <div>
        <h1>QUOTATION</h1>
        <p class="muted">Quotation document — not an invoice</p>
      </div>
      <div>
        <p class="number">${escapeHtml(quotation.quotationNumber)}</p>
        <p class="status">${escapeHtml(quotation.status.toUpperCase())}</p>
      </div>
    </div>

    <div class="grid">
      <section>
        <h2>From</h2>
        ${detail('Business', businessProfile?.businessName)}
        ${detail('Owner', businessProfile?.ownerName)}
        ${detail('GSTIN', businessProfile?.gstin)}
        ${detail('Address', businessProfile?.address)}
        ${detail('State code', businessProfile?.stateCode)}
      </section>
      <section>
        <h2>Prepared for</h2>
        ${detail('Name', client?.name)}
        ${detail('Business', client?.businessName)}
        ${detail('Phone', client?.phone)}
        ${detail('Email', client?.email)}
        ${detail('Address', client?.billingAddress)}
        ${detail('GSTIN', client?.gstin)}
      </section>
    </div>

    <h2>Document details</h2>
    ${detail('Quotation number', quotation.quotationNumber)}
    ${detail('Status', quotation.status)}
    ${detail('Created', dateLabel(quotation.createdAt))}
    ${detail('Last updated', dateLabel(quotation.updatedAt))}

    <h2>Items</h2>
    <table>
      <thead>
        <tr>
          <th>#</th><th>Description</th><th class="right">Qty</th>
          <th class="right">Rate</th><th class="right">Discount</th><th class="right">Amount</th>
        </tr>
      </thead>
      <tbody>${rows || '<tr><td colspan="6" class="muted">No items</td></tr>'}</tbody>
    </table>

    <table class="totals">
      <tr><td>Subtotal</td><td class="right">${money(quotation.subtotal)}</td></tr>
      ${quotation.discountAmount > 0 ? `<tr><td>Discount (${escapeHtml(quotation.discountPercent)}%)</td><td class="right">−${money(quotation.discountAmount)}</td></tr>` : ''}
      <tr class="grand"><td>Grand total</td><td class="right">${money(quotation.grandTotal)}</td></tr>
    </table>

    ${quotation.notes ? `<h2>Notes</h2><p class="notes">${escapeHtml(quotation.notes)}</p>` : ''}`;

  return page('Quotation', body, options);
}

const INVOICE_TYPE_LABELS: Record<Invoice['documentType'], string> = {
  tax_invoice: 'Tax Invoice',
  bill_of_supply: 'Bill of Supply',
  non_gst_invoice: 'Non-GST Invoice',
};

export function buildInvoicePdfHtml(invoice: Invoice, options: PdfRenderOptions = {}): string {
  const supplier = invoice.supplierSnapshot;
  const client = invoice.clientSnapshot;
  const isDraft = invoice.status === 'draft';
  const statusBanner = isDraft
    ? 'DRAFT — NOT A TAX INVOICE'
    : invoice.status === 'cancelled'
      ? 'CANCELLED — NUMBER RETAINED IN RECORD'
      : 'FINALIZED';

  const rows = invoice.items.map((item, index) => `
    <tr>
      <td>${index + 1}</td>
      <td>
        ${escapeHtml(item.description)}
        ${item.hsnSac ? `<p class="muted">HSN/SAC: ${escapeHtml(item.hsnSac)}</p>` : ''}
        <p class="muted">${escapeHtml(String(item.supplyTreatment).replace(/_/g, ' '))}</p>
      </td>
      <td class="right">${escapeHtml(item.quantity)}</td>
      <td class="right">${money(item.unitRate)}</td>
      <td class="right">${escapeHtml(item.discountPercent)}%</td>
      <td class="right">${escapeHtml(item.gstRatePercent)}%</td>
      <td class="right">${money(item.taxableValue)}</td>
      <td class="right">${money(item.lineTotal)}</td>
    </tr>`).join('');

  const taxRows = invoice.isInterState
    ? `<tr><td>IGST</td><td class="right">${money(invoice.taxSummary.totalIgst)}</td></tr>`
    : `<tr><td>CGST</td><td class="right">${money(invoice.taxSummary.totalCgst)}</td></tr>
       <tr><td>SGST</td><td class="right">${money(invoice.taxSummary.totalSgst)}</td></tr>`;

  const body = `
    <div class="top">
      <div>
        <h1>${escapeHtml(INVOICE_TYPE_LABELS[invoice.documentType])}</h1>
        <p class="muted">${isDraft ? 'Draft invoice preview' : 'QuoteFlow document record'}</p>
      </div>
      <div>
        <p class="number">${escapeHtml(invoice.invoiceNumber ?? 'DRAFT')}</p>
        <p class="status">${escapeHtml(statusBanner)}</p>
      </div>
    </div>

    ${isDraft ? '<div class="draft-banner">DRAFT — NOT A TAX INVOICE</div>' : ''}
    ${isDraft ? '<div class="warning">Draft invoice. Finalize to assign a sequential invoice number before issuing to a client.</div>' : ''}

    <div class="grid">
      <section>
        <h2>Supplier</h2>
        ${detail('Name', supplier?.name)}
        ${detail('Business', supplier?.businessName)}
        ${detail('GSTIN', supplier?.gstin)}
        ${detail('Address', supplier?.address)}
        ${detail('State code', supplier?.stateCode)}
      </section>
      <section>
        <h2>Client</h2>
        ${detail('Name', client?.name)}
        ${detail('Business', client?.businessName)}
        ${detail('Phone', client?.phone)}
        ${detail('Email', client?.email)}
        ${detail('GSTIN', client?.gstin)}
        ${detail('Address', client?.billingAddress)}
      </section>
    </div>

    <h2>Document and supply details</h2>
    ${detail('Document type', INVOICE_TYPE_LABELS[invoice.documentType])}
    ${detail('Status', invoice.status)}
    ${detail('Created', dateLabel(invoice.createdAt))}
    ${detail('Finalized', dateLabel(invoice.finalizedAt))}
    ${detail('Cancelled', dateLabel(invoice.cancelledAt))}
    ${detail('Place of supply', invoice.placeOfSupply)}
    ${detail('Supply type', invoice.isInterState ? 'Inter-state — IGST' : 'Intra-state — CGST + SGST')}
    ${detail('Financial year', invoice.financialYear)}

    <h2>Line items</h2>
    <table>
      <thead>
        <tr>
          <th>#</th><th>Description / HSN</th><th class="right">Qty</th>
          <th class="right">Rate</th><th class="right">Disc.</th>
          <th class="right">GST</th><th class="right">Taxable</th><th class="right">Total</th>
        </tr>
      </thead>
      <tbody>${rows || '<tr><td colspan="8" class="muted">No items</td></tr>'}</tbody>
    </table>

    <table class="totals">
      <tr><td>Taxable value</td><td class="right">${money(invoice.taxSummary.taxableTotal)}</td></tr>
      ${taxRows}
      <tr><td>Total tax</td><td class="right">${money(invoice.taxSummary.totalTax)}</td></tr>
      <tr class="grand"><td>Grand total</td><td class="right">${money(invoice.taxSummary.grandTotal)}</td></tr>
    </table>

    ${invoice.notes ? `<h2>Notes</h2><p class="notes">${escapeHtml(invoice.notes)}</p>` : ''}
    ${invoice.terms ? `<h2>Terms &amp; conditions</h2><p class="notes">${escapeHtml(invoice.terms)}</p>` : ''}

    <div class="warning">GST treatment, tax calculations, and statutory validity should be reviewed by a qualified tax professional before filing. QuoteFlow does not provide e-invoicing, IRN, or QR verification.</div>`;

  return page(INVOICE_TYPE_LABELS[invoice.documentType], body, options);
}

async function ensureNamedPdf(tempUri: string, filename: string): Promise<string> {
  const safe = sanitizeFilename(filename.replace(/\.pdf$/i, '')) + '.pdf';
  const target = `${FileSystem.cacheDirectory ?? ''}${safe}`;
  if (!target || target === tempUri) return tempUri;
  try {
    const info = await FileSystem.getInfoAsync(target);
    if (info.exists) {
      await FileSystem.deleteAsync(target, { idempotent: true });
    }
    await FileSystem.copyAsync({ from: tempUri, to: target });
    return target;
  } catch {
    // fall back to temp URI when file ops are unavailable
    return tempUri;
  }
}

async function createPdfFile(html: string, filename: string): Promise<string> {
  const result = await Print.printToFileAsync({ html });
  return ensureNamedPdf(result.uri, filename);
}

async function printHtmlOnWeb(html: string): Promise<void> {
  if (typeof document === 'undefined') {
    await Print.printAsync({ html });
    return;
  }

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const cleanup = () => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  await new Promise<void>((resolve, reject) => {
    const frameWindow = iframe.contentWindow;
    if (!frameWindow) {
      cleanup();
      reject(new PdfExportError('Unable to open print preview.'));
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      globalThis.setTimeout(() => {
        cleanup();
        resolve();
      }, 250);
    };

    frameWindow.onafterprint = finish;
    frameWindow.document.open();
    frameWindow.document.write(html);
    frameWindow.document.close();

    globalThis.setTimeout(() => {
      try {
        frameWindow.focus();
        frameWindow.print();
        // Some browsers do not fire onafterprint reliably.
        globalThis.setTimeout(finish, 1500);
      } catch (error) {
        cleanup();
        reject(error instanceof Error ? error : new PdfExportError('Unable to open print preview.'));
      }
    }, 250);
  });
}

export type DocumentShareResult = {
  method: 'native' | 'web-share-file' | 'web-share-text' | 'fallback';
  title: string;
  text: string;
  filename: string;
  pdfBytes?: Uint8Array;
};

export type DocumentSaveResult = {
  uriOrFilename: string;
  verified: boolean;
  locationLabel: string;
};

export function buildInvoiceShareSummary(invoice: Invoice): { title: string; text: string } {
  const label = invoice.invoiceNumber ?? 'Draft Invoice';
  const client = invoice.clientSnapshot?.businessName || invoice.clientSnapshot?.name || 'Client';
  const supplier = invoice.supplierSnapshot?.businessName || invoice.supplierSnapshot?.name || 'QuoteFlow';
  return {
    title: `${INVOICE_TYPE_LABELS[invoice.documentType]} ${label}`,
    text: `${INVOICE_TYPE_LABELS[invoice.documentType]} (${label}) from ${supplier} for ${client}. Total: ${formatINR(invoice.taxSummary.grandTotal)}.`,
  };
}

export function buildQuotationShareSummary(quotation: Quotation): { title: string; text: string } {
  const client = quotation.clientSnapshot?.businessName || quotation.clientSnapshot?.name || 'Client';
  return {
    title: `Quotation ${quotation.quotationNumber}`,
    text: `Quotation ${quotation.quotationNumber} for ${client}. Total: ${formatINR(quotation.grandTotal)}.`,
  };
}

function triggerWebPdfDownload(pdfBytes: Uint8Array, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new PdfExportError('File download is not supported in this environment.');
  }
  const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    if (anchor.parentNode) {
      anchor.parentNode.removeChild(anchor);
    }
    globalThis.setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, 1000);
  }
}

export async function previewPdfHtml(html: string): Promise<void> {
  if (Platform.OS === 'web') {
    await printHtmlOnWeb(html);
    return;
  }
  await Print.printAsync({ html });
}

export async function shareDocumentPdf(params: {
  html: string;
  filename: string;
  title: string;
  text: string;
  pdfBytes?: Uint8Array;
}): Promise<DocumentShareResult> {
  const safe = sanitizeFilename(params.filename.replace(/\.pdf$/i, '')) + '.pdf';

  if (Platform.OS === 'web') {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    if (nav && typeof nav.share === 'function') {
      try {
        if (params.pdfBytes && typeof File !== 'undefined') {
          const file = new File([params.pdfBytes as unknown as BlobPart], safe, { type: 'application/pdf' });
          if (typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
            await nav.share({ title: params.title, text: params.text, files: [file] });
            return { method: 'web-share-file', title: params.title, text: params.text, filename: safe };
          }
        }
        await nav.share({ title: params.title, text: params.text });
        return { method: 'web-share-text', title: params.title, text: params.text, filename: safe };
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
          throw new PdfExportError('Share cancelled.');
        }
        // Fall through to fallback options if Web Share fails
      }
    }
    return {
      method: 'fallback',
      title: params.title,
      text: params.text,
      filename: safe,
      pdfBytes: params.pdfBytes,
    };
  }

  const uri = await createPdfFile(params.html, safe);
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new PdfExportError('Sharing is not available on this device.');
  }
  await Sharing.shareAsync(uri, {
    mimeType: 'application/pdf',
    dialogTitle: `Share ${safe}`,
    UTI: '.pdf',
  });
  return { method: 'native', title: params.title, text: params.text, filename: safe };
}

export async function sharePdfHtml(html: string, filename: string): Promise<void> {
  if (Platform.OS === 'web') {
    await printHtmlOnWeb(html);
    return;
  }

  const uri = await createPdfFile(html, filename);
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new PdfExportError('Sharing is not available on this device.');
  }
  await Sharing.shareAsync(uri, {
    mimeType: 'application/pdf',
    dialogTitle: `Share ${filename}`,
    UTI: '.pdf',
  });
}

export async function saveDocumentPdf(params: {
  html: string;
  filename: string;
  pdfBytes?: Uint8Array;
}): Promise<DocumentSaveResult> {
  const safe = sanitizeFilename(params.filename.replace(/\.pdf$/i, '')) + '.pdf';

  if (Platform.OS === 'web') {
    if (!params.pdfBytes) {
      throw new PdfExportError('Could not generate PDF bytes for download.');
    }
    triggerWebPdfDownload(params.pdfBytes, safe);
    return { uriOrFilename: safe, verified: true, locationLabel: 'Downloads folder' };
  }

  const tempUri = await createPdfFile(params.html, safe);

  if (Platform.OS === 'android') {
    const permissions = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
    if (!permissions.granted) {
      throw new PdfExportError('Save cancelled.');
    }
    const base64 = await FileSystem.readAsStringAsync(tempUri, { encoding: FileSystem.EncodingType.Base64 });
    const createdUri = await FileSystem.StorageAccessFramework.createFileAsync(permissions.directoryUri, safe, 'application/pdf');
    await FileSystem.writeAsStringAsync(createdUri, base64, { encoding: FileSystem.EncodingType.Base64 });
    return { uriOrFilename: createdUri, verified: true, locationLabel: 'selected folder' };
  }

  const available = await Sharing.isAvailableAsync();
  if (!available) throw new PdfExportError('Saving/sharing is not available on this device.');
  await Sharing.shareAsync(tempUri, { mimeType: 'application/pdf', dialogTitle: `Save ${safe}`, UTI: '.pdf' });
  return { uriOrFilename: tempUri, verified: false, locationLabel: 'Files' };
}

export async function savePdfHtml(html: string, filename: string): Promise<string> {
  if (Platform.OS === 'web') {
    await printHtmlOnWeb(html);
    return filename;
  }

  const safe = sanitizeFilename(filename.replace(/\.pdf$/i, '')) + '.pdf';
  const tempUri = await createPdfFile(html, safe);

  if (Platform.OS === 'android') {
    const permissions = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
    if (!permissions.granted) {
      throw new PdfExportError('Save cancelled.');
    }
    const base64 = await FileSystem.readAsStringAsync(tempUri, { encoding: FileSystem.EncodingType.Base64 });
    const createdUri = await FileSystem.StorageAccessFramework.createFileAsync(permissions.directoryUri, safe, 'application/pdf');
    await FileSystem.writeAsStringAsync(createdUri, base64, { encoding: FileSystem.EncodingType.Base64 });
    return createdUri;
  }

  // iOS/other: share sheet allows "Save to Files"
  const available = await Sharing.isAvailableAsync();
  if (!available) throw new PdfExportError('Saving/sharing is not available on this device.');
  await Sharing.shareAsync(tempUri, { mimeType: 'application/pdf', dialogTitle: `Save ${safe}`, UTI: '.pdf' });
  return tempUri;
}

export async function exportQuotationPdf(quotation: Quotation, businessProfile?: BusinessProfile | null): Promise<DocumentShareResult> {
  const { title, text } = buildQuotationShareSummary(quotation);
  return shareDocumentPdf({
    html: buildQuotationPdfHtml(quotation, businessProfile, { includeWatermark: true }),
    filename: getQuotationPdfFilename(quotation),
    title,
    text,
    pdfBytes: buildQuotationPdfBytes(quotation, businessProfile, { includeWatermark: true }),
  });
}

export async function exportInvoicePdf(invoice: Invoice): Promise<DocumentShareResult> {
  const { title, text } = buildInvoiceShareSummary(invoice);
  return shareDocumentPdf({
    html: buildInvoicePdfHtml(invoice, { includeWatermark: true }),
    filename: getInvoicePdfFilename(invoice),
    title,
    text,
    pdfBytes: buildInvoicePdfBytes(invoice, { includeWatermark: true }),
  });
}
