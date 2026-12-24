import {
  beginFinalizationConfirmation,
  cancelFinalizationConfirmation,
  completeSuccessfulFinalization,
  failFinalizationConfirmation,
  INITIAL_FINALIZATION_CONFIRMATION_STATE,
  executeFinalizationConfirmation,
  openFinalizationConfirmation,
  succeedFinalizationConfirmation,
} from '../finalization-confirmation';

describe('invoice finalization confirmation state', () => {
  test('opens and closes the confirmation dialog', () => {
    const opened = openFinalizationConfirmation();
    expect(opened.visible).toBe(true);

    expect(cancelFinalizationConfirmation(opened)).toEqual(
      INITIAL_FINALIZATION_CONFIRMATION_STATE
    );
  });

  test('cancel leaves a submitting dialog unchanged', () => {
    const submitting = {
      visible: true,
      submitting: true,
      error: null,
    };

    expect(cancelFinalizationConfirmation(submitting)).toBe(submitting);
  });

  test('cancel action does not invoke finalization', () => {
    const finalize = jest.fn(async () => ({ status: 'finalized' }));
    const opened = openFinalizationConfirmation();
    cancelFinalizationConfirmation(opened);

    expect(finalize).not.toHaveBeenCalled();
  });

  test('begin returns null for duplicate submission', () => {
    const opened = openFinalizationConfirmation();
    const first = beginFinalizationConfirmation(opened);

    expect(first).not.toBeNull();
    expect(beginFinalizationConfirmation(first!)).toBeNull();
  });

  test('failed finalization keeps the dialog open with an error', () => {
    const started = beginFinalizationConfirmation(openFinalizationConfirmation())!;
    const failed = failFinalizationConfirmation(started, 'Could not finalize.');

    expect(failed).toEqual({
      visible: true,
      submitting: false,
      error: 'Could not finalize.',
    });
  });

  test('successful finalization closes the dialog', () => {
    expect(succeedFinalizationConfirmation()).toEqual(
      INITIAL_FINALIZATION_CONFIRMATION_STATE
    );
  });

  test('confirm invokes the finalization workflow once', async () => {
    const finalize = jest.fn(async () => ({ status: 'finalized' }));
    const startedStates: unknown[] = [];

    const result = await executeFinalizationConfirmation(
      openFinalizationConfirmation(),
      finalize,
      (state) => startedStates.push(state)
    );

    expect(finalize).toHaveBeenCalledTimes(1);
    expect(startedStates).toHaveLength(1);
    expect(result.started).toBe(true);
    expect(result.value).toEqual({ status: 'finalized' });
    expect(result.state.visible).toBe(false);
  });

  test('failed finalization keeps the draft workflow result and shows an error', async () => {
    const finalize = jest.fn(async () => {
      throw new Error('Draft remains unchanged.');
    });

    const result = await executeFinalizationConfirmation(
      openFinalizationConfirmation(),
      finalize
    );

    expect(result.started).toBe(true);
    expect(result.value).toBeNull();
    expect(result.state).toEqual({
      visible: true,
      submitting: false,
      error: 'Draft remains unchanged.',
    });
  });

  test('duplicate execution receives no second workflow call', async () => {
    const finalize = jest.fn(async () => ({ status: 'finalized' }));
    const started = beginFinalizationConfirmation(openFinalizationConfirmation())!;

    const duplicate = await executeFinalizationConfirmation(started, finalize);

    expect(duplicate.started).toBe(false);
    expect(finalize).not.toHaveBeenCalled();
  });

  test('successful finalization returns the finalized invoice and closes', async () => {
    const finalized = {
      id: 'qa-invoice',
      status: 'finalized',
      invoiceNumber: 'INV-2026-27-0001',
    };

    const result = await completeSuccessfulFinalization(
      finalized,
      async () => true
    );

    expect(result.invoice).toBe(finalized);
    expect(result.refreshFailed).toBe(false);
    expect(result.state).toEqual(INITIAL_FINALIZATION_CONFIRMATION_STATE);
  });

  test('refresh failure after success does not reopen confirmation', async () => {
    const finalized = { id: 'qa-invoice', status: 'finalized' };

    const result = await completeSuccessfulFinalization(
      finalized,
      async () => false
    );

    expect(result.invoice).toBe(finalized);
    expect(result.refreshFailed).toBe(true);
    expect(result.state).toEqual(INITIAL_FINALIZATION_CONFIRMATION_STATE);
  });
});
