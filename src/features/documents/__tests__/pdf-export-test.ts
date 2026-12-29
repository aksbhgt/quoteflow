import { Children, isValidElement } from 'react';
import type { ReactNode } from 'react';
import { Colors } from '@/constants/theme';
import {
  buildInvoiceShareSummary,
  buildQuotationShareSummary,
  createPdfObjectUrl,
  exportInvoicePdf,
  exportQuotationPdf,
  getInvoicePdfFilename,
  getQuotationPdfFilename,
  pdfBytesToBase64,
  previewPdfBytes,
  revokePdfObjectUrl,
  saveDocumentPdf,
  setPdfPlatformOSForTesting,
  shareDocumentPdf,
} from '../pdf-export';
import { buildInvoicePdfBytes, buildQuotationPdfBytes } from '../pdf-builder';
import { PdfPreviewModal } from '../pdf-preview-modal';

jest.mock('@/global.css', () => ({}));

jest.mock('expo-print', () => ({
  printAsync: jest.fn(async () => {}),
  printToFileAsync: jest.fn(async () => ({ uri: 'file:///tmp/print.pdf' })),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => {}),
}));

jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  EncodingType: { Base64: 'base64' },
  writeAsStringAsync: jest.fn(async () => {}),
  StorageAccessFramework: {
    requestDirectoryPermissionsAsync: jest.fn(async () => ({ granted: true, directoryUri: 'content://dir' })),
    createFileAsync: jest.fn(async () => 'content://dir/file.pdf'),
  },
}));

const Print = jest.requireMock('expo-print');
const Sharing = jest.requireMock('expo-sharing');
const FileSystem = jest.requireMock('expo-file-system/legacy');

const baseBusinessProfile = {
  ownerName: 'Owner',
  businessName: 'Acme Studio',
  registrationStatus: 'regular',
  gstin: '27AABCU9603R1ZM',
  address: 'Mumbai, Maharashtra',
  stateCode: '27',
} as any;

const baseQuotation: any = {
  id: 'q1',
  quotationNumber: 'QTN-2026-0001',
  status: 'draft',
  clientId: 'c1',
  clientSnapshot: {
    name: 'Client A',
    businessName: 'Client Biz',
    phone: '9999999999',
    email: 'c@example.com',
    billingAddress: 'Addr',
    gstin: '27AABCU9603R1ZM',
  },
  items: [
    {
      id: 'i1',
      description: 'Design work',
      quantity: 2,
      unitRate: 100,
      discountPercent: 0,
      total: 200,
    },
  ],
  notes: 'Thank you',
  subtotal: 200,
  discountPercent: 0,
  discountAmount: 0,
  grandTotal: 200,
  version: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const baseInvoice: any = {
  id: 'inv1',
  invoiceNumber: null,
  financialYear: null,
  status: 'draft',
  documentType: 'tax_invoice',
  supplierSnapshot: {
    name: 'Owner',
    businessName: 'My Biz',
    gstin: '27AABCU9603R1ZM',
    address: 'Mumbai',
    stateCode: '27',
  },
  clientId: 'c1',
  clientSnapshot: {
    name: 'Client A',
    businessName: 'Client Biz',
    phone: '9999999999',
    email: null,
    billingAddress: 'Addr',
    gstin: null,
  },
  placeOfSupply: '27',
  isInterState: false,
  items: [
    {
      id: '1',
      description: 'Service',
      hsnSac: '9983',
      quantity: 1,
      unitRate: 100,
      discountPercent: 0,
      supplyTreatment: 'taxable',
      gstRatePercent: 18,
      taxableValue: 100,
      taxAmount: 18,
      cgst: 9,
      sgst: 9,
      igst: 0,
      lineTotal: 118,
    },
  ],
  taxSummary: {
    taxableTotal: 100,
    totalCgst: 9,
    totalSgst: 9,
    totalIgst: 0,
    totalTax: 18,
    grandTotal: 118,
  },
  notes: null,
  terms: null,
  sourceQuotationId: null,
  version: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  finalizedAt: null,
  cancelledAt: null,
};

function latin1(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes);
}

function base64ToLatin1(base64: string): string {
  return atob(base64);
}

function pageCount(pdfText: string): number {
  const match = pdfText.match(/\/Type \/Pages[\s\S]*?\/Count (\d+)/);
  return match ? Number(match[1]) : 0;
}

function contentStreams(pdfText: string): string[] {
  const streams: string[] = [];
  const pattern = /stream\n([\s\S]*?)\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(pdfText)) !== null) {
    streams.push(match[1]);
  }
  return streams;
}

function strippedStreams(pdfText: string): string[] {
  return contentStreams(pdfText).map((stream) =>
    stream.replace(/^q\n\/GS1 gs\n[\s\S]*?\nQ\n/, '')
  );
}

function collectText(node: ReactNode): string[] {
  const texts: string[] = [];
  Children.forEach(node, (child) => {
    if (typeof child === 'string' || typeof child === 'number') {
      texts.push(String(child));
      return;
    }
    if (!isValidElement<{ children?: ReactNode }>(child)) return;
    texts.push(...collectText(child.props.children));
  });
  return texts;
}

describe('pdf-builder', () => {
  it('builds a valid quotation PDF with business, client, item and total data', () => {
    const bytes = buildQuotationPdfBytes(baseQuotation, baseBusinessProfile);
    const text = latin1(bytes);

    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.endsWith('%%EOF\n')).toBe(true);
    expect(text).toContain('(QUOTATION) Tj');
    expect(text).toContain('(QTN-2026-0001) Tj');
    expect(text).toContain('(Acme Studio) Tj');
    expect(text).toContain('(Client A) Tj');
    expect(text).toContain('(Design work) Tj');
    expect(text).toContain('(INR 200.00) Tj');
    expect(text).toContain('(Grand total) Tj');
    expect(text).toContain('(Thank you) Tj');
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('[object Object]');
  });

  it('handles missing optional quotation fields and long descriptions', () => {
    const bytes = buildQuotationPdfBytes(
      {
        ...baseQuotation,
        clientSnapshot: {
          name: 'Client A',
          businessName: null,
          phone: '9999999999',
          email: null,
          billingAddress: null,
          gstin: null,
        },
        notes: null,
        items: [
          {
            ...baseQuotation.items[0],
            description: `Long description ${'L'.repeat(500)}`,
            discountPercent: 5,
          },
        ],
      },
      null
    );
    const text = latin1(bytes);

    expect(text).toContain('(Client A) Tj');
    expect(text).toContain('Long description');
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('[object Object]');
    expect(pageCount(text)).toBeGreaterThanOrEqual(1);
  });

  it('builds draft invoice output with banner, warning, tax breakdown, notes and terms', () => {
    const bytes = buildInvoicePdfBytes({
      ...baseInvoice,
      notes: 'Thank you for your business',
      terms: 'Due within 15 days',
    });
    const text = latin1(bytes);

    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('(TAX INVOICE) Tj');
    expect(text).toContain('(DRAFT - NOT A TAX INVOICE) Tj');
    expect(text).toContain('Finalize to assign a sequential invoice number');
    expect(text).toContain('(My Biz) Tj');
    expect(text).toContain('(Client A) Tj');
    expect(text).toContain('(Service) Tj');
    expect(text).toContain('(HSN/SAC: 9983) Tj');
    expect(text).toContain('(taxable) Tj');
    expect(text).toContain('(CGST) Tj');
    expect(text).toContain('(SGST) Tj');
    expect(text).toContain('(Grand total) Tj');
    expect(text).toContain('(INR 118.00) Tj');
    expect(text).toContain('(Thank you for your business) Tj');
    expect(text).toContain('(Due within 15 days) Tj');
    expect(text).toContain('GST treatment, tax calculations, and statutory validity');
    expect(text).not.toContain('[object Object]');
  });

  it('builds finalized inter-state and cancelled invoice states', () => {
    const finalizedText = latin1(
      buildInvoicePdfBytes({
        ...baseInvoice,
        status: 'finalized',
        invoiceNumber: 'INV-2026-27-0001',
        financialYear: '2026-27',
        finalizedAt: '2026-04-03T00:00:00.000Z',
        isInterState: true,
        taxSummary: {
          taxableTotal: 100,
          totalCgst: 0,
          totalSgst: 0,
          totalIgst: 18,
          totalTax: 18,
          grandTotal: 118,
        },
      })
    );
    expect(finalizedText).toContain('(INV-2026-27-0001) Tj');
    expect(finalizedText).toContain('(FINALIZED) Tj');
    expect(finalizedText).toContain('(2026-27) Tj');
    expect(finalizedText).toContain('(IGST) Tj');
    expect(finalizedText).not.toContain('(CGST) Tj');
    expect(finalizedText).not.toContain('(SGST) Tj');

    const cancelledText = latin1(
      buildInvoicePdfBytes({
        ...baseInvoice,
        status: 'cancelled',
        invoiceNumber: 'INV-2026-27-0001',
        cancelledAt: '2026-04-04T00:00:00.000Z',
      })
    );
    expect(cancelledText).toContain('(CANCELLED - NUMBER RETAINED IN RECORD) Tj');
  });

  it('omits watermark from preview output and applies it only when requested', () => {
    const quotationPreview = latin1(buildQuotationPdfBytes(baseQuotation, baseBusinessProfile));
    expect(quotationPreview).not.toContain('/GS1 gs');
    expect(quotationPreview).not.toContain('/F2 62 Tf');

    const quotationDownload = latin1(
      buildQuotationPdfBytes(baseQuotation, baseBusinessProfile, { includeWatermark: true })
    );
    expect(quotationDownload.match(/\/GS1 gs/g)).toHaveLength(1);
    expect(quotationDownload).toContain('/ca 0.07 /CA 0.07');

    const invoicePreview = latin1(buildInvoicePdfBytes(baseInvoice));
    expect(invoicePreview).not.toContain('/GS1 gs');

    const invoiceDownload = latin1(
      buildInvoicePdfBytes(baseInvoice, { includeWatermark: true })
    );
    const invoicePages = pageCount(invoiceDownload);
    expect(invoicePages).toBeGreaterThanOrEqual(1);
    expect(invoiceDownload.match(/\/GS1 gs/g)).toHaveLength(invoicePages);
  });

  it('keeps preview and download layouts identical apart from watermark on multi-page documents', () => {
    const items = Array.from({ length: 45 }, (_, index) => ({
      ...baseInvoice.items[0],
      id: String(index + 1),
      description: `Item ${index + 1} - professional consulting service with detailed deliverable scope and milestone notes`,
      unitRate: 5000,
      taxableValue: 1000,
      lineTotal: 1180,
    }));
    const longInvoice = {
      ...baseInvoice,
      status: 'finalized',
      invoiceNumber: 'INV-2026-27-0001',
      financialYear: '2026-27',
      finalizedAt: '2026-04-03T00:00:00.000Z',
      supplierSnapshot: {
        ...baseInvoice.supplierSnapshot,
        businessName:
          'Sharma Studio and Associates Private Limited With An Extremely Long Registered Business Name',
        address:
          'Plot 123, Sector 45, Near Metro Station, Gurugram, Haryana 122003, India',
      },
      clientSnapshot: {
        ...baseInvoice.clientSnapshot,
        name: 'Riya Patel With A Very Long Name That Wraps',
        businessName: 'Patel Traders and Global Distribution Private Limited',
        billingAddress:
          '45 FC Road, Shivajinagar, Near Deccan Gymkhana, Pune, Maharashtra 411001, India',
      },
      items,
      taxSummary: {
        taxableTotal: 45000,
        totalCgst: 4050,
        totalSgst: 4050,
        totalIgst: 0,
        totalTax: 8100,
        grandTotal: 53100,
      },
    };

    const previewText = latin1(buildInvoicePdfBytes(longInvoice));
    const downloadText = latin1(
      buildInvoicePdfBytes(longInvoice, { includeWatermark: true })
    );
    const pages = pageCount(previewText);

    expect(pages).toBeGreaterThan(1);
    expect(pageCount(downloadText)).toBe(pages);
    expect(previewText).not.toContain('/GS1 gs');
    expect(downloadText.match(/\/GS1 gs/g)).toHaveLength(pages);
    expect(downloadText.match(/\/F2 62 Tf/g)).toHaveLength(pages);
    expect(strippedStreams(downloadText)).toEqual(strippedStreams(previewText));
    expect(downloadText).toContain('(Sharma Studio and Associates Private Limited With An) Tj');
    expect(downloadText).toContain('(Patel Traders and Global Distribution Private Limited) Tj');
    expect(downloadText).toContain('(INR 53,100.00) Tj');
    expect(downloadText).not.toContain('undefined');
  });

  it('keeps multi-page quotation preview and download in sync and watermarks every page', () => {
    const items = Array.from({ length: 35 }, (_, index) => ({
      id: `q-${index}`,
      description: `Quotation line ${index + 1} with a detailed scope that wraps over multiple lines in the table`,
      quantity: 1,
      unitRate: 1000,
      discountPercent: 0,
      total: 1000,
    }));
    const quote = {
      ...baseQuotation,
      items,
      subtotal: 35000,
      grandTotal: 35000,
    };
    const previewText = latin1(buildQuotationPdfBytes(quote, baseBusinessProfile));
    const downloadText = latin1(
      buildQuotationPdfBytes(quote, baseBusinessProfile, { includeWatermark: true })
    );
    const pages = pageCount(previewText);

    expect(pages).toBeGreaterThan(1);
    expect(previewText).not.toContain('/GS1 gs');
    expect(downloadText.match(/\/GS1 gs/g)).toHaveLength(pages);
    expect(strippedStreams(downloadText)).toEqual(strippedStreams(previewText));
    expect(downloadText).toContain('(INR 35,000.00) Tj');
  });
});

describe('pdf-export', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setPdfPlatformOSForTesting('android');
  });

  afterEach(() => {
    setPdfPlatformOSForTesting(null);
  });

  it('generates meaningful filenames', () => {
    expect(getQuotationPdfFilename({ quotationNumber: 'QTN-2026-001' } as any)).toBe('QTN-2026-001.pdf');
    expect(getInvoicePdfFilename({ status: 'draft', invoiceNumber: null } as any)).toBe('Invoice-Draft.pdf');
    expect(getInvoicePdfFilename({ status: 'finalized', invoiceNumber: 'INV-2026-27-0001' } as any)).toBe(
      'INV-2026-27-0001.pdf'
    );
  });

  it('builds share summaries with totals and client details', () => {
    const quoteSummary = buildQuotationShareSummary(baseQuotation);
    expect(quoteSummary.title).toBe('Quotation QTN-2026-0001');
    expect(quoteSummary.text).toContain('Client Biz');
    expect(quoteSummary.text).toContain('₹200.00');

    const invoiceSummary = buildInvoiceShareSummary(baseInvoice);
    expect(invoiceSummary.title).toBe('Tax Invoice Draft Invoice');
    expect(invoiceSummary.text).toContain('My Biz');
    expect(invoiceSummary.text).toContain('Client Biz');
    expect(invoiceSummary.text).toContain('₹118.00');
  });

  it('encodes PDF bytes as base64 for native preview and file operations', () => {
    const bytes = new Uint8Array([37, 80, 68, 70, 45]);
    const base64 = pdfBytesToBase64(bytes);
    expect(base64).toBe('JVBERi0=');
    expect(base64ToLatin1(base64)).toBe('%PDF-');
  });

  it('previews clean PDF bytes on native via a local PDF file', async () => {
    const cleanBytes = buildQuotationPdfBytes(baseQuotation, baseBusinessProfile);
    await previewPdfBytes(cleanBytes, 'QTN-2026-0001.pdf');

    expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
      'file:///cache/QTN-2026-0001.pdf',
      pdfBytesToBase64(cleanBytes),
      { encoding: 'base64' }
    );
    const writtenText = base64ToLatin1(FileSystem.writeAsStringAsync.mock.calls[0][1]);
    expect(writtenText).not.toContain('/GS1 gs');
    expect(Print.printAsync).toHaveBeenCalledWith({ uri: 'file:///cache/QTN-2026-0001.pdf' });
    expect(Print.printToFileAsync).not.toHaveBeenCalled();
  });

  it('shares the exact generated PDF bytes on native', async () => {
    const downloadBytes = buildQuotationPdfBytes(baseQuotation, baseBusinessProfile, {
      includeWatermark: true,
    });
    const result = await shareDocumentPdf({
      filename: 'Quotation-QTN-2026-001.pdf',
      title: 'Quotation QTN-2026-001',
      text: 'Summary',
      pdfBytes: downloadBytes,
    });

    expect(result.method).toBe('native');
    expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
      'file:///cache/Quotation-QTN-2026-001.pdf',
      pdfBytesToBase64(downloadBytes),
      { encoding: 'base64' }
    );
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      'file:///cache/Quotation-QTN-2026-001.pdf',
      expect.objectContaining({ mimeType: 'application/pdf' })
    );
    expect(Print.printToFileAsync).not.toHaveBeenCalled();
    const writtenText = base64ToLatin1(FileSystem.writeAsStringAsync.mock.calls[0][1]);
    expect(writtenText).toContain('/GS1 gs');
  });

  it('throws when sharing is unavailable on native', async () => {
    Sharing.isAvailableAsync.mockResolvedValueOnce(false);
    await expect(
      shareDocumentPdf({
        filename: 'x.pdf',
        title: 'X',
        text: 'Summary',
        pdfBytes: buildInvoicePdfBytes(baseInvoice),
      })
    ).rejects.toThrow(/not available/i);
  });

  it('saves watermarked PDF bytes on Android via SAF', async () => {
    const bytes = buildInvoicePdfBytes(baseInvoice, { includeWatermark: true });
    const saved = await saveDocumentPdf({ filename: 'Invoice-Draft.pdf', pdfBytes: bytes });

    expect(FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync).toHaveBeenCalled();
    expect(FileSystem.StorageAccessFramework.createFileAsync).toHaveBeenCalledWith(
      'content://dir',
      'Invoice-Draft.pdf',
      'application/pdf'
    );
    expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
      'content://dir/file.pdf',
      pdfBytesToBase64(bytes),
      { encoding: 'base64' }
    );
    expect(saved).toEqual({
      uriOrFilename: 'content://dir/file.pdf',
      verified: true,
      locationLabel: 'selected folder',
    });
    expect(Print.printToFileAsync).not.toHaveBeenCalled();
  });

  it('throws when save is cancelled on Android', async () => {
    FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync.mockResolvedValueOnce({
      granted: false,
    });
    await expect(
      saveDocumentPdf({
        filename: 'Invoice-Draft.pdf',
        pdfBytes: buildInvoicePdfBytes(baseInvoice),
      })
    ).rejects.toThrow(/cancelled/i);
  });

  it('exports quotation and invoice PDFs with watermark by default', async () => {
    const quoteResult = await exportQuotationPdf(baseQuotation, baseBusinessProfile);
    expect(quoteResult.method).toBe('native');
    expect(quoteResult.filename).toBe('QTN-2026-0001.pdf');
    expect(base64ToLatin1(FileSystem.writeAsStringAsync.mock.calls[0][1])).toContain('/GS1 gs');

    FileSystem.writeAsStringAsync.mockClear();
    Sharing.shareAsync.mockClear();
    const invoiceResult = await exportInvoicePdf({
      ...baseInvoice,
      status: 'finalized',
      invoiceNumber: 'INV-2026-27-0001',
    });
    expect(invoiceResult.method).toBe('native');
    expect(invoiceResult.filename).toBe('INV-2026-27-0001.pdf');
    expect(base64ToLatin1(FileSystem.writeAsStringAsync.mock.calls[0][1])).toContain('/GS1 gs');
  });

  describe('web', () => {
    const originalSetTimeout = globalThis.setTimeout;
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;

    beforeEach(() => {
      setPdfPlatformOSForTesting('web');
    });

    afterEach(() => {
      (globalThis as any).setTimeout = originalSetTimeout;
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
      setPdfPlatformOSForTesting(null);
    });

    it('creates and revokes object URLs for clean PDF previews', () => {
      const createObjectURL = jest.fn((..._args: any[]) => 'blob:clean-preview');
      const revokeObjectURL = jest.fn();
      URL.createObjectURL = createObjectURL as any;
      URL.revokeObjectURL = revokeObjectURL as any;

      const cleanBytes = buildInvoicePdfBytes(baseInvoice);
      const url = createPdfObjectUrl(cleanBytes);
      expect(url).toBe('blob:clean-preview');
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      const blob = createObjectURL.mock.calls[0][0] as Blob;
      expect(blob.type).toBe('application/pdf');

      revokePdfObjectUrl(url);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:clean-preview');
    });

    it('falls back to opening a clean PDF object URL when previewPdfBytes is used on web', async () => {
      const open = jest.fn(() => ({}));
      const originalWindow = (globalThis as any).window;
      (globalThis as any).window = { open };
      URL.createObjectURL = jest.fn(() => 'blob:clean-preview');
      URL.revokeObjectURL = jest.fn();
      (globalThis as any).setTimeout = (fn: any) => {
        fn();
        return 1 as any;
      };

      try {
        await previewPdfBytes(buildQuotationPdfBytes(baseQuotation, baseBusinessProfile), 'QTN.pdf');
        expect(open).toHaveBeenCalledWith('blob:clean-preview', '_blank', 'noopener,noreferrer');
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:clean-preview');
      } finally {
        if (originalWindow === undefined) {
          delete (globalThis as any).window;
        } else {
          (globalThis as any).window = originalWindow;
        }
      }
    });

    it('triggers a real browser download with watermarked bytes for saveDocumentPdf', async () => {
      const click = jest.fn();
      const anchor: any = { style: {}, click, parentNode: { removeChild: jest.fn() } };
      const originalDocument = (globalThis as any).document;
      (globalThis as any).document = {
        createElement: jest.fn(() => anchor),
        body: { appendChild: jest.fn() },
      };
      URL.createObjectURL = jest.fn(() => 'blob:download');
      URL.revokeObjectURL = jest.fn();
      (globalThis as any).setTimeout = (fn: any) => {
        fn();
        return 1 as any;
      };

      try {
        const bytes = buildInvoicePdfBytes(baseInvoice, { includeWatermark: true });
        const result = await saveDocumentPdf({
          filename: 'INV-2026-27-0001.pdf',
          pdfBytes: bytes,
        });
        expect(result).toEqual({
          uriOrFilename: 'INV-2026-27-0001.pdf',
          verified: true,
          locationLabel: 'Downloads folder',
        });
        expect(anchor.download).toBe('INV-2026-27-0001.pdf');
        expect(click).toHaveBeenCalledTimes(1);
        const blob = (URL.createObjectURL as jest.Mock).mock.calls[0][0] as Blob;
        expect(blob.type).toBe('application/pdf');
      } finally {
        (globalThis as any).document = originalDocument;
      }
    });

    it('shares via Web Share API with a PDF file when supported, or returns fallback', async () => {
      const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
      const share = jest.fn(async (..._args: any[]) => {});
      const canShare = jest.fn(() => true);
      Object.defineProperty(globalThis, 'navigator', {
        value: { share, canShare },
        configurable: true,
      });

      try {
        const bytes = buildInvoicePdfBytes(baseInvoice, { includeWatermark: true });
        const fileRes = await shareDocumentPdf({
          filename: 'Invoice-Draft.pdf',
          title: 'Tax Invoice',
          text: 'Summary',
          pdfBytes: bytes,
        });
        expect(fileRes.method).toBe('web-share-file');
        expect(share).toHaveBeenCalledWith(
          expect.objectContaining({
            title: 'Tax Invoice',
            text: 'Summary',
            files: expect.any(Array),
          })
        );
        const file = share.mock.calls[0][0].files[0] as File;
        expect(file.name).toBe('Invoice-Draft.pdf');
        expect(file.type).toBe('application/pdf');

        Object.defineProperty(globalThis, 'navigator', {
          value: {},
          configurable: true,
        });
        const fallbackRes = await shareDocumentPdf({
          filename: 'Invoice-Draft.pdf',
          title: 'Tax Invoice',
          text: 'Summary',
          pdfBytes: bytes,
        });
        expect(fallbackRes.method).toBe('fallback');
        expect(fallbackRes.pdfBytes).toBe(bytes);
      } finally {
        if (originalNavigator) {
          Object.defineProperty(globalThis, 'navigator', originalNavigator);
        }
      }
    });
  });
});

describe('PdfPreviewModal', () => {
  it('renders a clean PDF preview with share/save actions and no QuoteFlow watermark text', () => {
    const element = PdfPreviewModal({
      visible: true,
      pdfUrl: 'blob:clean-preview',
      title: 'Quotation QTN-2026-0001',
      filename: 'QTN-2026-0001.pdf',
      theme: Colors.light,
      busyAction: null,
      onClose: jest.fn(),
      onShare: jest.fn(),
      onSave: jest.fn(),
    });

    const text = collectText(element).join(' ');
    expect(text).toContain('Quotation QTN-2026-0001');
    expect(text).toContain('QTN-2026-0001.pdf');
    expect(text).toContain('Share');
    expect(text).toContain('Save PDF');
    expect(text).not.toContain('QuoteFlow');
  });

  it('returns null without a preview URL', () => {
    const element = PdfPreviewModal({
      visible: true,
      pdfUrl: null,
      title: 'Quotation',
      filename: 'QTN.pdf',
      theme: Colors.light,
      busyAction: null,
      onClose: jest.fn(),
      onShare: jest.fn(),
      onSave: jest.fn(),
    });
    expect(element).toBeNull();
  });
});

test('PDF notes keep their line breaks', () => {
  const invoice = {
    status: 'draft',
    documentType: 'tax_invoice',
    invoiceNumber: null,
    financialYear: null,
    supplierSnapshot: { name: 'A', businessName: 'B', gstin: null, address: 'C', stateCode: '27' },
    clientSnapshot: null,
    placeOfSupply: '27',
    isInterState: false,
    items: [],
    taxSummary: { taxableTotal: 0, totalCgst: 0, totalSgst: 0, totalIgst: 0, totalTax: 0, grandTotal: 0 },
    notes: 'First line\nSecond line',
    terms: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    finalizedAt: null,
    cancelledAt: null,
  };
  const text = String.fromCharCode(...buildInvoicePdfBytes(invoice as unknown as Parameters<typeof buildInvoicePdfBytes>[0]));
  expect(text).toContain('(First line)');
  expect(text).toContain('(Second line)');
});
