import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import type { BusinessProfile } from '@/features/business-profile/types';
import type { Invoice } from '@/features/invoices/types';
import { formatINR } from '@/features/quotations/formatting';
import type { Quotation } from '@/features/quotations/types';
import { buildInvoicePdfBytes, buildQuotationPdfBytes } from './pdf-builder';

export class PdfExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdfExportError';
  }
}

let platformOSForTesting: string | null = null;

/** Test hook mirroring the approach used by firebase-client.ts. */
export function setPdfPlatformOSForTesting(os: string | null): void {
  platformOSForTesting = os;
}

function currentPlatformOS(): string {
  return platformOSForTesting ?? Platform.OS;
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

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function pdfBytesToBase64(bytes: Uint8Array): string {
  let result = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const hasSecond = index + 1 < bytes.length;
    const second = hasSecond ? bytes[index + 1] : 0;
    const hasThird = index + 2 < bytes.length;
    const third = hasThird ? bytes[index + 2] : 0;
    const triplet = (first << 16) | (second << 8) | third;

    result += BASE64_ALPHABET[(triplet >> 18) & 63];
    result += BASE64_ALPHABET[(triplet >> 12) & 63];
    result += hasSecond ? BASE64_ALPHABET[(triplet >> 6) & 63] : '=';
    result += hasThird ? BASE64_ALPHABET[triplet & 63] : '=';
  }
  return result;
}

function sanitizePdfFilename(filename: string): string {
  return `${sanitizeFilename(filename.replace(/\.pdf$/i, ''))}.pdf`;
}

async function writePdfToCache(pdfBytes: Uint8Array, filename: string): Promise<string> {
  const cacheDirectory = FileSystem.cacheDirectory;
  if (!cacheDirectory) {
    throw new PdfExportError('Temporary storage is not available on this device.');
  }
  const uri = `${cacheDirectory}${sanitizePdfFilename(filename)}`;
  await FileSystem.writeAsStringAsync(uri, pdfBytesToBase64(pdfBytes), {
    encoding: FileSystem.EncodingType.Base64,
  });
  return uri;
}

export function createPdfObjectUrl(pdfBytes: Uint8Array): string {
  if (
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    throw new PdfExportError('PDF preview is not supported in this environment.');
  }
  return URL.createObjectURL(new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' }));
}

export function revokePdfObjectUrl(objectUrl: string | null | undefined): void {
  if (
    !objectUrl ||
    typeof URL === 'undefined' ||
    typeof URL.revokeObjectURL !== 'function'
  ) {
    return;
  }
  URL.revokeObjectURL(objectUrl);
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

const INVOICE_TYPE_LABELS: Record<Invoice['documentType'], string> = {
  tax_invoice: 'Tax Invoice',
  bill_of_supply: 'Bill of Supply',
  non_gst_invoice: 'Non-GST Invoice',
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

export async function previewPdfBytes(
  pdfBytes: Uint8Array,
  filename = 'QuoteFlow-Preview.pdf'
): Promise<void> {
  if (currentPlatformOS() === 'web') {
    const url = createPdfObjectUrl(pdfBytes);
    if (typeof window === 'undefined' || typeof window.open !== 'function') {
      revokePdfObjectUrl(url);
      throw new PdfExportError('PDF preview is not supported in this environment.');
    }
    const popup = window.open(url, '_blank', 'noopener,noreferrer');
    if (!popup) {
      revokePdfObjectUrl(url);
      throw new PdfExportError('Unable to open PDF preview. Allow pop-ups and try again.');
    }
    globalThis.setTimeout(() => revokePdfObjectUrl(url), 60_000);
    return;
  }

  const uri = await writePdfToCache(pdfBytes, filename);
  await Print.printAsync({ uri });
}

export async function shareDocumentPdf(params: {
  filename: string;
  title: string;
  text: string;
  pdfBytes: Uint8Array;
}): Promise<DocumentShareResult> {
  const safe = sanitizePdfFilename(params.filename);

  if (currentPlatformOS() === 'web') {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    if (nav && typeof nav.share === 'function') {
      try {
        if (typeof File !== 'undefined') {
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

  const uri = await writePdfToCache(params.pdfBytes, safe);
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

export async function saveDocumentPdf(params: {
  filename: string;
  pdfBytes: Uint8Array;
}): Promise<DocumentSaveResult> {
  const safe = sanitizePdfFilename(params.filename);

  if (currentPlatformOS() === 'web') {
    triggerWebPdfDownload(params.pdfBytes, safe);
    return { uriOrFilename: safe, verified: true, locationLabel: 'Downloads folder' };
  }

  if (currentPlatformOS() === 'android') {
    const permissions = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
    if (!permissions.granted) {
      throw new PdfExportError('Save cancelled.');
    }
    const base64 = pdfBytesToBase64(params.pdfBytes);
    const createdUri = await FileSystem.StorageAccessFramework.createFileAsync(
      permissions.directoryUri,
      safe,
      'application/pdf'
    );
    await FileSystem.writeAsStringAsync(createdUri, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return { uriOrFilename: createdUri, verified: true, locationLabel: 'selected folder' };
  }

  // iOS/other: share sheet allows "Save to Files"
  const tempUri = await writePdfToCache(params.pdfBytes, safe);
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new PdfExportError('Saving/sharing is not available on this device.');
  }
  await Sharing.shareAsync(tempUri, {
    mimeType: 'application/pdf',
    dialogTitle: `Save ${safe}`,
    UTI: '.pdf',
  });
  return { uriOrFilename: tempUri, verified: false, locationLabel: 'Files' };
}

export async function exportQuotationPdf(
  quotation: Quotation,
  businessProfile?: BusinessProfile | null
): Promise<DocumentShareResult> {
  const { title, text } = buildQuotationShareSummary(quotation);
  const pdfBytes = buildQuotationPdfBytes(quotation, businessProfile, { includeWatermark: true });
  return shareDocumentPdf({
    filename: getQuotationPdfFilename(quotation),
    title,
    text,
    pdfBytes,
  });
}

export async function exportInvoicePdf(invoice: Invoice): Promise<DocumentShareResult> {
  const { title, text } = buildInvoiceShareSummary(invoice);
  const pdfBytes = buildInvoicePdfBytes(invoice, { includeWatermark: true });
  return shareDocumentPdf({
    filename: getInvoicePdfFilename(invoice),
    title,
    text,
    pdfBytes,
  });
}
