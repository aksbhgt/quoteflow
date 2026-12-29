import {
  beginQuotationFinalizationConfirmation,
  cancelQuotationFinalizationConfirmation,
  executeQuotationFinalization,
  failQuotationFinalizationConfirmation,
  INITIAL_QUOTATION_FINALIZATION_CONFIRMATION_STATE,
  openQuotationFinalizationConfirmation,
  replaceQuotationInList,
  succeedQuotationFinalizationConfirmation,
} from '../finalization-confirmation';
import type { Quotation } from '../types';

const quotation = (overrides: Partial<Quotation> = {}): Quotation => ({
  id: 'q1',
  quotationNumber: 'QTN-2026-0001',
  status: 'sent',
  clientId: null,
  clientSnapshot: null,
  items: [],
  notes: null,
  subtotal: 0,
  discountPercent: 0,
  discountAmount: 0,
  grandTotal: 0,
  version: 2,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

describe('quotation finalization confirmation', () => {
  test('open/cancel lifecycle', () => {
    const opened = openQuotationFinalizationConfirmation();
    expect(opened.visible).toBe(true);
    expect(cancelQuotationFinalizationConfirmation(opened)).toEqual(
      INITIAL_QUOTATION_FINALIZATION_CONFIRMATION_STATE
    );
  });

  test('duplicate submit is blocked', () => {
    const submitting = { visible: true, submitting: true, error: null };
    expect(beginQuotationFinalizationConfirmation(submitting)).toBeNull();
    expect(cancelQuotationFinalizationConfirmation(submitting)).toBe(submitting);
  });

  test('execute finalizes once and returns updated quotation', async () => {
    const finalize = jest.fn(async () => quotation());
    const result = await executeQuotationFinalization(
      openQuotationFinalizationConfirmation(),
      'q1',
      finalize
    );
    expect(finalize).toHaveBeenCalledTimes(1);
    expect(result.started).toBe(true);
    expect(result.quotation?.status).toBe('sent');
    expect(result.state).toEqual(INITIAL_QUOTATION_FINALIZATION_CONFIRMATION_STATE);
  });

  test('failure keeps dialog open with message', async () => {
    const result = await executeQuotationFinalization(
      openQuotationFinalizationConfirmation(),
      'q1',
      async () => {
        throw new Error('Nope');
      }
    );
    expect(result.quotation).toBeNull();
    expect(result.state).toEqual({ visible: true, submitting: false, error: 'Nope' });
  });

  test('mismatched response is rejected', async () => {
    const result = await executeQuotationFinalization(
      openQuotationFinalizationConfirmation(),
      'q1',
      async () => quotation({ id: 'other' })
    );
    expect(result.quotation).toBeNull();
    expect(result.state.error).toMatch(/did not match/);
  });

  test('replaceQuotationInList updates matching quotation', () => {
    const items = [quotation({ id: 'q1', status: 'draft' as any, version: 1 }), quotation({ id: 'q2' })];
    const updated = replaceQuotationInList(items, quotation({ id: 'q1', status: 'sent', version: 2 }));
    expect(updated[0].status).toBe('sent');
    expect(updated[0].version).toBe(2);
    expect(updated[1].id).toBe('q2');
  });

  test('helpers expose fail/succeed states', () => {
    expect(succeedQuotationFinalizationConfirmation()).toEqual(INITIAL_QUOTATION_FINALIZATION_CONFIRMATION_STATE);
    expect(failQuotationFinalizationConfirmation(openQuotationFinalizationConfirmation(), 'err')).toEqual({
      visible: true,
      submitting: false,
      error: 'err',
    });
  });
});
