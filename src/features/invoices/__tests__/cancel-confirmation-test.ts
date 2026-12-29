import {
  beginInvoiceCancelConfirmation,
  cancelInvoiceCancelConfirmation,
  executeInvoiceCancellation,
  failInvoiceCancelConfirmation,
  INITIAL_INVOICE_CANCEL_CONFIRMATION_STATE,
  openInvoiceCancelConfirmation,
  replaceInvoiceInList,
  resolveCancelledInvoiceAfterRefresh,
  succeedInvoiceCancelConfirmation,
} from '../cancel-confirmation';
import type { Invoice } from '../types';

const invoice = (overrides: Partial<Invoice> = {}): Invoice =>
  ({
    id: 'inv-1',
    invoiceNumber: 'INV-2026-27-0001',
    financialYear: '2026-27',
    status: 'cancelled',
    documentType: 'tax_invoice',
    supplierSnapshot: { name: 'Biz', businessName: null, gstin: null, address: null, stateCode: '27' },
    clientId: null,
    clientSnapshot: null,
    placeOfSupply: '27',
    isInterState: false,
    items: [],
    taxSummary: { taxableTotal: 0, totalCgst: 0, totalSgst: 0, totalIgst: 0, totalTax: 0, grandTotal: 0 },
    notes: null,
    terms: null,
    sourceQuotationId: null,
    version: 2,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    finalizedAt: '2026-01-01T00:00:00.000Z',
    cancelledAt: '2026-01-02T00:00:00.000Z',
    ...overrides,
  }) as Invoice;

describe('invoice cancel confirmation state', () => {
  test('opens and cancels without calling backend', () => {
    const opened = openInvoiceCancelConfirmation();
    expect(opened.visible).toBe(true);
    expect(cancelInvoiceCancelConfirmation(opened)).toEqual(
      INITIAL_INVOICE_CANCEL_CONFIRMATION_STATE
    );
  });

  test('submitting state blocks duplicate cancel', () => {
    const submitting = { visible: true, submitting: true, error: null };
    expect(cancelInvoiceCancelConfirmation(submitting)).toBe(submitting);
    expect(beginInvoiceCancelConfirmation(submitting)).toBeNull();
  });

  test('execute cancels invoice once and returns cancelled record', async () => {
    const cancel = jest.fn(async () => invoice());
    const result = await executeInvoiceCancellation(
      openInvoiceCancelConfirmation(),
      'inv-1',
      cancel
    );
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(result.started).toBe(true);
    expect(result.invoice?.status).toBe('cancelled');
    expect(result.state).toEqual(INITIAL_INVOICE_CANCEL_CONFIRMATION_STATE);
  });

  test('failure keeps dialog open with error and no success result', async () => {
    const result = await executeInvoiceCancellation(
      openInvoiceCancelConfirmation(),
      'inv-1',
      async () => {
        throw new Error('Network down');
      }
    );
    expect(result.started).toBe(true);
    expect(result.invoice).toBeNull();
    expect(result.state).toEqual({
      visible: true,
      submitting: false,
      error: 'Network down',
    });
  });

  test('mismatched or non-cancelled response is rejected', async () => {
    const wrongId = await executeInvoiceCancellation(
      openInvoiceCancelConfirmation(),
      'inv-1',
      async () => invoice({ id: 'other' })
    );
    expect(wrongId.invoice).toBeNull();
    expect(wrongId.state.error).toMatch(/did not match/);

    const notCancelled = await executeInvoiceCancellation(
      openInvoiceCancelConfirmation(),
      'inv-1',
      async () => invoice({ status: 'finalized' as any, cancelledAt: null })
    );
    expect(notCancelled.invoice).toBeNull();
    expect(notCancelled.state.error).toMatch(/did not confirm/);
  });

  test('replaceInvoiceInList updates only the cancelled invoice', () => {
    const items = [invoice({ id: 'inv-1', status: 'finalized' as any }), invoice({ id: 'inv-2', invoiceNumber: 'INV-2026-27-0002' })];
    const updated = replaceInvoiceInList(items, invoice({ id: 'inv-1' }));
    expect(updated[0].status).toBe('cancelled');
    expect(updated[1].id).toBe('inv-2');
  });

  test('succeed/fail helpers produce expected states', () => {
    expect(succeedInvoiceCancelConfirmation()).toEqual(INITIAL_INVOICE_CANCEL_CONFIRMATION_STATE);
    expect(
      failInvoiceCancelConfirmation(openInvoiceCancelConfirmation(), 'x')
    ).toEqual({ visible: true, submitting: false, error: 'x' });
  });
});


describe('resolveCancelledInvoiceAfterRefresh', () => {
  test('confirms cancellation only when fresh server state is cancelled', () => {
    const response = invoice({ id: 'inv-1', status: 'cancelled' as any });
    const refetched = invoice({ id: 'inv-1', status: 'cancelled' as any, version: 3 });
    const out = resolveCancelledInvoiceAfterRefresh('inv-1', response, [refetched], refetched);
    expect(out.confirmed?.status).toBe('cancelled');
    expect(out.error).toBeNull();
  });

  test('rejects success when cancel response looked cancelled but fresh GET/list shows finalized', () => {
    const response = invoice({ id: 'inv-1', status: 'cancelled' as any, version: 3 });
    const staleServer = invoice({ id: 'inv-1', status: 'finalized' as any, version: 2, cancelledAt: null });
    const out = resolveCancelledInvoiceAfterRefresh('inv-1', response, [staleServer], staleServer);
    expect(out.confirmed).toBeNull();
    expect(out.serverInvoice.status).toBe('finalized');
    expect(out.error).toMatch(/not confirmed/);
  });

  test('uses refreshed list record when available', () => {
    const response = invoice({ id: 'inv-1', status: 'cancelled' as any });
    const listRecord = invoice({ id: 'inv-1', status: 'cancelled' as any, version: 9 });
    const refetched = invoice({ id: 'inv-1', status: 'finalized' as any, version: 2, cancelledAt: null });
    const out = resolveCancelledInvoiceAfterRefresh('inv-1', response, [listRecord], refetched);
    expect(out.confirmed?.version).toBe(9);
  });
});
