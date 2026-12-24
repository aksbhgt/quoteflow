import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import type { BusinessProfile } from '@/features/business-profile/types';
import type { Invoice } from '@/features/invoices/types';
import { formatINR } from '@/features/quotations/formatting';
import type { Quotation } from '@/features/quotations/types';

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

function page(title: string, body: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4; margin: 18mm 14mm 20mm 14mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; color: #252923; font-size: 10px; line-height: 1.5; margin: 0; }
    h1 { font-size: 22px; margin: 0 0 4px; }
    h2 { font-size: 11px; text-transform: uppercase; letter-spacing: .7px; color: #62685f; border-bottom: 1px solid #dfe3dc; padding-bottom: 5px; margin: 22px 0 9px; }
    p { margin: 2px 0; overflow-wrap: anywhere; word-break: break-word; }
    .top { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; border-bottom: 2px solid #35483b; padding-bottom: 14px; margin-bottom: 18px; }
    .muted { color: #697168; }
    .number { font-size: 13px; font-weight: bold; text-align: right; }
    .status { display: inline-block; margin-top: 7px; padding: 5px 9px; border: 1px solid #a9b1a8; font-weight: bold; font-size: 9px; letter-spacing: .5px; }
    .warning { margin: 14px 0; padding: 10px 12px; border: 1px solid #d9b77a; background: #fff8e9; color: #624b20; font-weight: bold; overflow-wrap: anywhere; }
    .draft-watermark { margin: 14px 0; padding: 12px 14px; border: 2px solid #b85c5c; background: #fff1f1; color: #8a1f1f; font-weight: 900; font-size: 14px; letter-spacing: 1px; text-align: center; }
    .grid { display: flex; gap: 24px; }
    .grid > section { flex: 1; min-width: 0; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 9px; }
    th { text-align: left; background: #eef1ec; color: #38443a; padding: 7px 5px; border-bottom: 1px solid #cbd2c9; }
    td { padding: 7px 5px; border-bottom: 1px solid #e6e9e4; vertical-align: top; overflow-wrap: anywhere; word-break: break-word; }
    .right { text-align: right; white-space: nowrap; }
    .totals { width: 58%; margin-left: auto; margin-top: 14px; }
    .totals td { border: 0; padding: 4px 5px; }
    .grand td { border-top: 2px solid #35483b; font-size: 12px; font-weight: bold; padding-top: 9px; }
    .notes { white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
    .footer { border-top: 1px solid #dfe3dc; margin-top: 28px; padding-top: 9px; color: #737a71; font-size: 8px; }
    @media print { thead { display: table-header-group; } tr { page-break-inside: avoid; } .top, .grid, .totals { page-break-inside: avoid; } }
  </style>
</head>
<body>
  ${body}
  <footer class="footer">Generated using QuoteFlow. Verify all details before sharing or relying on this document.</footer>
</body>
</html>`;
}

export function buildQuotationPdfHtml(quotation: Quotation, businessProfile?: BusinessProfile | null): string {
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

  return page('Quotation', body);
}

const INVOICE_TYPE_LABELS: Record<Invoice['documentType'], string> = {
  tax_invoice: 'Tax Invoice',
  bill_of_supply: 'Bill of Supply',
  non_gst_invoice: 'Non-GST Invoice',
};

export function buildInvoicePdfHtml(invoice: Invoice): string {
  const supplier = invoice.supplierSnapshot;
  const client = invoice.clientSnapshot;
  const isDraft = invoice.status === 'draft';
  const statusBanner = isDraft
    ? 'DRAFT — NOT A TAX INVOICE'
    : invoice.status === 'cancelled'
      ? 'CANCELLED — NUMBER RETAINED IN RECORD'
      : 'FINALIZED — LOCAL RECORD';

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

    ${isDraft ? '<div class="draft-watermark">DRAFT — NOT A TAX INVOICE</div>' : ''}
    <div class="warning">${escapeHtml(statusBanner)}. This document is generated from local app data and is not independently verified for statutory GST compliance.</div>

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

    <div class="warning">Local device-generated numbering is not guaranteed unique across devices or users. GST treatment, tax calculations, and statutory validity require review by a qualified tax professional. This PDF does not provide GST compliance validation, e-invoicing, IRN, or QR verification.</div>`;

  return page(INVOICE_TYPE_LABELS[invoice.documentType], body);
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

export async function previewPdfHtml(html: string): Promise<void> {
  if (Platform.OS === 'web') {
    await printHtmlOnWeb(html);
    return;
  }
  await Print.printAsync({ html });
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

export async function exportQuotationPdf(quotation: Quotation, businessProfile?: BusinessProfile | null): Promise<void> {
  await sharePdfHtml(buildQuotationPdfHtml(quotation, businessProfile), getQuotationPdfFilename(quotation));
}

export async function exportInvoicePdf(invoice: Invoice): Promise<void> {
  await sharePdfHtml(buildInvoicePdfHtml(invoice), getInvoicePdfFilename(invoice));
}
