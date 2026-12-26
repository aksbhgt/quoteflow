import { Platform } from 'react-native';

import {
  buildInvoicePdfHtml,
  buildQuotationPdfHtml,
  getInvoicePdfFilename,
  getQuotationPdfFilename,
  previewPdfHtml,
  saveDocumentPdf,
  savePdfHtml,
  shareDocumentPdf,
  sharePdfHtml,
} from '../pdf-export';
import { buildInvoicePdfBytes, buildQuotationPdfBytes } from '../pdf-builder';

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
  getInfoAsync: jest.fn(async () => ({ exists: false })),
  deleteAsync: jest.fn(async () => {}),
  copyAsync: jest.fn(async () => {}),
  readAsStringAsync: jest.fn(async () => 'YmFzZTY0'),
  writeAsStringAsync: jest.fn(async () => {}),
  StorageAccessFramework: {
    requestDirectoryPermissionsAsync: jest.fn(async () => ({ granted: true, directoryUri: 'content://dir' })),
    createFileAsync: jest.fn(async () => 'content://dir/file.pdf'),
  },
}));

const Print = jest.requireMock('expo-print');
const Sharing = jest.requireMock('expo-sharing');
const FileSystem = jest.requireMock('expo-file-system/legacy');

const baseQuotation: any = {
  id: 'q1',
  quotationNumber: 'QTN-2026-0001',
  status: 'draft',
  clientId: 'c1',
  clientSnapshot: { name: 'Client A', businessName: 'Client Biz', phone: '9999999999', email: 'c@example.com', billingAddress: 'Addr', gstin: '27AABCU9603R1ZM' },
  items: [{ id: 'i1', description: 'Design work', quantity: 2, unitRate: 100, discountPercent: 0, total: 200 }],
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
  supplierSnapshot: { name: 'Owner', businessName: 'My Biz', gstin: '27AABCU9603R1ZM', address: 'Mumbai', stateCode: '27' },
  clientId: 'c1',
  clientSnapshot: { name: 'Client A', businessName: 'Client Biz', phone: '9999999999', email: null, billingAddress: 'Addr', gstin: null },
  placeOfSupply: '27',
  isInterState: false,
  items: [{ id: '1', description: 'Service', hsnSac: '9983', quantity: 1, unitRate: 100, discountPercent: 0, supplyTreatment: 'taxable', gstRatePercent: 18, taxableValue: 100, taxAmount: 18, cgst: 9, sgst: 9, igst: 0, lineTotal: 118 }],
  taxSummary: { taxableTotal: 100, totalCgst: 9, totalSgst: 9, totalIgst: 0, totalTax: 18, grandTotal: 118 },
  notes: null,
  terms: null,
  sourceQuotationId: null,
  version: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  finalizedAt: null,
  cancelledAt: null,
};

describe('pdf-export', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (Platform as any).OS = 'android';
  });

  it('builds quotation HTML with business/client data and totals', () => {
    const html = buildQuotationPdfHtml(baseQuotation, {
      ownerName: 'Owner',
      businessName: 'Acme Studio',
      registrationStatus: 'regular',
      gstin: '27AABCU9603R1ZM',
      address: 'Mumbai',
      stateCode: '27',
    } as any);
    expect(html).toContain('QUOTATION');
    expect(html).toContain('QTN-2026-0001');
    expect(html).toContain('Acme Studio');
    expect(html).toContain('Client A');
    expect(html).toContain('Design work');
    expect(html).toContain('Grand total');
  });

  it('handles missing optional fields and long descriptions', () => {
    const html = buildQuotationPdfHtml({
      ...baseQuotation,
      clientSnapshot: { name: 'Client A', businessName: null, phone: '9999999999', email: null, billingAddress: null, gstin: null },
      notes: null,
      items: [{ ...baseQuotation.items[0], description: 'L'.repeat(500), discountPercent: 0 }],
    }, null);
    expect(html).toContain('Client A');
    expect(html).toContain('L'.repeat(200));
    expect(html).not.toContain('undefined');
  });

  it('builds invoice draft HTML with QuoteFlow watermark by default and omits when disabled', () => {
    const htmlWithWatermark = buildInvoicePdfHtml(baseInvoice);
    expect(htmlWithWatermark).toContain('DRAFT — NOT A TAX INVOICE');
    expect(htmlWithWatermark).toContain('Draft invoice preview');
    expect(htmlWithWatermark).toContain('My Biz');
    expect(htmlWithWatermark).toContain('Client A');
    expect(htmlWithWatermark).toContain('class="qf-watermark" aria-hidden="true">QuoteFlow</div>');

    const htmlNoWatermark = buildInvoicePdfHtml(baseInvoice, { includeWatermark: false });
    expect(htmlNoWatermark).not.toContain('class="qf-watermark"');
  });

  it('builds quotation HTML with QuoteFlow watermark by default and omits when disabled', () => {
    expect(buildQuotationPdfHtml(baseQuotation, null)).toContain('class="qf-watermark" aria-hidden="true">QuoteFlow</div>');
    expect(buildQuotationPdfHtml(baseQuotation, null, { includeWatermark: false })).not.toContain('class="qf-watermark"');
  });

  it('builds valid PDF bytes with QuoteFlow watermark by default and omits when disabled', () => {
    const bytes = buildInvoicePdfBytes(baseInvoice);
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('(QuoteFlow) Tj');
    expect(text).toContain('GRAND TOTAL');

    const noWmText = new TextDecoder('latin1').decode(buildInvoicePdfBytes(baseInvoice, { includeWatermark: false }));
    expect(noWmText).not.toContain('(QuoteFlow) Tj');

    const qText = new TextDecoder('latin1').decode(buildQuotationPdfBytes(baseQuotation, null));
    expect(qText.startsWith('%PDF-1.4')).toBe(true);
    expect(qText).toContain('(QuoteFlow) Tj');
  });

  it('supports large item lists', () => {
    const items = Array.from({ length: 60 }).map((_, i) => ({ ...baseInvoice.items[0], id: String(i), description: `Item ${i + 1}` }));
    const html = buildInvoicePdfHtml({ ...baseInvoice, items });
    expect(html).toContain('Item 1');
    expect(html).toContain('Item 60');
  });

  it('generates meaningful filenames', () => {
    expect(getQuotationPdfFilename({ quotationNumber: 'QTN-2026-001' } as any)).toBe('QTN-2026-001.pdf');
    expect(getInvoicePdfFilename({ status: 'draft', invoiceNumber: null } as any)).toBe('Invoice-Draft.pdf');
    expect(getInvoicePdfFilename({ status: 'finalized', invoiceNumber: 'INV-2026-27-0001' } as any)).toBe('INV-2026-27-0001.pdf');
  });

  it('previews using printAsync', async () => {
    await previewPdfHtml('<html></html>');
    expect(Print.printAsync).toHaveBeenCalledWith({ html: '<html></html>' });
  });

  it('shares a generated PDF file', async () => {
    await sharePdfHtml('<html></html>', 'Quotation-QTN-2026-001.pdf');
    expect(Print.printToFileAsync).toHaveBeenCalled();
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      expect.stringContaining('Quotation-QTN-2026-001.pdf'),
      expect.objectContaining({ mimeType: 'application/pdf' })
    );
  });

  it('saves on Android via SAF', async () => {
    const uri = await savePdfHtml('<html></html>', 'Invoice-Draft.pdf');
    expect(FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync).toHaveBeenCalled();
    expect(FileSystem.StorageAccessFramework.createFileAsync).toHaveBeenCalled();
    expect(uri).toBe('content://dir/file.pdf');
  });

  it('throws when save is cancelled', async () => {
    FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync.mockResolvedValueOnce({ granted: false });
    await expect(savePdfHtml('<html></html>', 'Invoice-Draft.pdf')).rejects.toThrow(/cancelled/i);
  });

  it('throws when sharing is unavailable', async () => {
    Sharing.isAvailableAsync.mockResolvedValueOnce(false);
    await expect(sharePdfHtml('<html></html>', 'x.pdf')).rejects.toThrow(/not available/i);
  });

  describe('web', () => {
    const originalDocument = (globalThis as any).document;

    afterEach(() => {
      (globalThis as any).document = originalDocument;
      if ((globalThis as any).__originalSetTimeout) {
        (globalThis as any).setTimeout = (globalThis as any).__originalSetTimeout;
        delete (globalThis as any).__originalSetTimeout;
      }
      (Platform as any).OS = 'android';
    });

    function mockWebDocument() {
      const print = jest.fn();
      const focus = jest.fn();
      const write = jest.fn();
      const open = jest.fn();
      const close = jest.fn();
      const frameWindow: any = { document: { open, write, close }, focus, print, onafterprint: undefined };
      const iframe: any = {
        style: {},
        contentWindow: frameWindow,
        parentNode: { removeChild: jest.fn() },
      };
      const doc: any = {
        createElement: jest.fn(() => iframe),
        body: { appendChild: jest.fn() },
      };
      (globalThis as any).document = doc;
      const originalSetTimeout = globalThis.setTimeout;
      (globalThis as any).setTimeout = (fn: any) => { fn(); return 1 as any; };
      (globalThis as any).__originalSetTimeout = originalSetTimeout;
      return { print, write, iframe, frameWindow };
    }

    it('previews on web by printing generated HTML in an iframe', async () => {
      (Platform as any).OS = 'web';
      const { print, write } = mockWebDocument();

      await previewPdfHtml('<html><body>QUOTE</body></html>');

      expect(write).toHaveBeenCalledWith('<html><body>QUOTE</body></html>');
      expect(print).toHaveBeenCalled();
      expect(Print.printAsync).not.toHaveBeenCalled();
    });

    it('shares on web via print preview fallback (no native share)', async () => {
      (Platform as any).OS = 'web';
      const { print } = mockWebDocument();

      await sharePdfHtml('<html>Q</html>', 'Quotation-QTN-2026-001.pdf');

      expect(print).toHaveBeenCalled();
      expect(Sharing.shareAsync).not.toHaveBeenCalled();
      expect(Print.printToFileAsync).not.toHaveBeenCalled();
    });

    it('saves on web via print preview fallback', async () => {
      (Platform as any).OS = 'web';
      const { print } = mockWebDocument();

      const result = await savePdfHtml('<html>Q</html>', 'Invoice-Draft.pdf');

      expect(result).toBe('Invoice-Draft.pdf');
      expect(print).toHaveBeenCalled();
      expect(FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync).not.toHaveBeenCalled();
    });

    it('triggers real browser download for saveDocumentPdf on web', async () => {
      (Platform as any).OS = 'web';
      const click = jest.fn();
      const anchor: any = { style: {}, click, parentNode: { removeChild: jest.fn() } };
      (globalThis as any).document = {
        createElement: jest.fn(() => anchor),
        body: { appendChild: jest.fn() },
      };
      const origCreateObjectURL = URL.createObjectURL;
      const origRevokeObjectURL = URL.revokeObjectURL;
      URL.createObjectURL = jest.fn(() => 'blob:mock-pdf');
      URL.revokeObjectURL = jest.fn();
      const originalSetTimeout = globalThis.setTimeout;
      (globalThis as any).setTimeout = (fn: any) => { fn(); return 1 as any; };

      try {
        const res = await saveDocumentPdf({
          html: '<html></html>',
          filename: 'INV-2026-27-0001.pdf',
          pdfBytes: buildInvoicePdfBytes(baseInvoice),
        });
        expect(res.verified).toBe(true);
        expect(res.locationLabel).toBe('Downloads folder');
        expect(anchor.download).toBe('INV-2026-27-0001.pdf');
        expect(click).toHaveBeenCalledTimes(1);
      } finally {
        URL.createObjectURL = origCreateObjectURL;
        URL.revokeObjectURL = origRevokeObjectURL;
        (globalThis as any).setTimeout = originalSetTimeout;
      }
    });

    it('shares via Web Share API with file when supported, or returns fallback when unavailable', async () => {
      (Platform as any).OS = 'web';
      const origNav = (globalThis as any).navigator;
      const share = jest.fn(async () => {});
      const canShare = jest.fn(() => true);
      Object.defineProperty(globalThis, 'navigator', {
        value: { share, canShare },
        configurable: true,
      });

      try {
        const fileRes = await shareDocumentPdf({
          html: '<html></html>',
          filename: 'Invoice-Draft.pdf',
          title: 'Tax Invoice',
          text: 'Summary',
          pdfBytes: buildInvoicePdfBytes(baseInvoice),
        });
        expect(fileRes.method).toBe('web-share-file');
        expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: 'Tax Invoice', files: expect.any(Array) }));

        Object.defineProperty(globalThis, 'navigator', {
          value: {},
          configurable: true,
        });
        const fallbackRes = await shareDocumentPdf({
          html: '<html></html>',
          filename: 'Invoice-Draft.pdf',
          title: 'Tax Invoice',
          text: 'Summary',
          pdfBytes: buildInvoicePdfBytes(baseInvoice),
        });
        expect(fallbackRes.method).toBe('fallback');
      } finally {
        Object.defineProperty(globalThis, 'navigator', {
          value: origNav,
          configurable: true,
        });
      }
    });
  });
});
