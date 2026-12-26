import { Children, isValidElement } from 'react';
import type { ReactNode } from 'react';

import { Colors } from '@/constants/theme';
import type { Invoice } from '../types';
import { InvoicePreviewModal } from '../invoice-preview-modal';

jest.mock('@/global.css', () => ({}));

const DRAFT_INVOICE: Invoice = {
  id: 'inv-preview-1',
  invoiceNumber: null,
  financialYear: null,
  status: 'draft',
  documentType: 'tax_invoice',
  supplierSnapshot: {
    name: 'Akash Sharma',
    businessName: 'Sharma Studio',
    gstin: '27AABCU9603R1ZM',
    address: 'Mumbai, MH',
    stateCode: '27',
  },
  clientId: 'c1',
  clientSnapshot: {
    name: 'Riya Patel',
    businessName: 'Patel Traders',
    phone: '9876543210',
    email: 'riya@example.com',
    billingAddress: 'Pune, MH',
    gstin: '27AADCP1234F1Z5',
  },
  placeOfSupply: '27',
  isInterState: false,
  items: [
    {
      id: 'item-1',
      description: 'UI Consultation',
      hsnSac: '9983',
      quantity: 2,
      unitRate: 500,
      discountPercent: 0,
      supplyTreatment: 'taxable',
      gstRatePercent: 18,
      taxableValue: 1000,
      taxAmount: 180,
      cgst: 90,
      sgst: 90,
      igst: 0,
      lineTotal: 1180,
    },
  ],
  taxSummary: {
    taxableTotal: 1000,
    totalCgst: 90,
    totalSgst: 90,
    totalIgst: 0,
    totalTax: 180,
    grandTotal: 1180,
  },
  notes: 'Thank you for your business',
  terms: 'Due within 15 days',
  sourceQuotationId: null,
  version: 1,
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-01T00:00:00.000Z',
  finalizedAt: null,
  cancelledAt: null,
};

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

describe('InvoicePreviewModal', () => {
  it('renders complete invoice details without the personal QuoteFlow watermark', () => {
    const element = InvoicePreviewModal({
      visible: true,
      invoice: DRAFT_INVOICE,
      theme: Colors.light,
      busyAction: null,
      onClose: jest.fn(),
      onShare: jest.fn(),
      onSave: jest.fn(),
    });

    const text = collectText(element).join(' ');
    expect(text).toContain('TAX INVOICE');
    expect(text).toContain('Sharma Studio');
    expect(text).toContain('Patel Traders');
    expect(text).toContain('UI Consultation');
    expect(text).toContain('Grand Total');
    expect(text).toContain('Thank you for your business');
    expect(text).toContain('Due within 15 days');
    // Must NOT display the personal QuoteFlow watermark in preview
    expect(text).not.toContain('QuoteFlow');
  });
});
