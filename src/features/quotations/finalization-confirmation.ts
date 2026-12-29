import type { Quotation } from './types';

export type QuotationFinalizationConfirmationState = {
  visible: boolean;
  submitting: boolean;
  error: string | null;
};

export const INITIAL_QUOTATION_FINALIZATION_CONFIRMATION_STATE: QuotationFinalizationConfirmationState =
  {
    visible: false,
    submitting: false,
    error: null,
  };

export function openQuotationFinalizationConfirmation(): QuotationFinalizationConfirmationState {
  return {
    visible: true,
    submitting: false,
    error: null,
  };
}

export function cancelQuotationFinalizationConfirmation(
  state: QuotationFinalizationConfirmationState
): QuotationFinalizationConfirmationState {
  if (state.submitting) return state;
  return INITIAL_QUOTATION_FINALIZATION_CONFIRMATION_STATE;
}

export function beginQuotationFinalizationConfirmation(
  state: QuotationFinalizationConfirmationState
): QuotationFinalizationConfirmationState | null {
  if (!state.visible || state.submitting) return null;
  return {
    ...state,
    submitting: true,
    error: null,
  };
}

export function failQuotationFinalizationConfirmation(
  _state: QuotationFinalizationConfirmationState,
  message: string
): QuotationFinalizationConfirmationState {
  return {
    visible: true,
    submitting: false,
    error: message,
  };
}

export function succeedQuotationFinalizationConfirmation(): QuotationFinalizationConfirmationState {
  return INITIAL_QUOTATION_FINALIZATION_CONFIRMATION_STATE;
}

export function replaceQuotationInList(
  quotations: Quotation[],
  updated: Quotation
): Quotation[] {
  return quotations.map((quotation) =>
    quotation.id === updated.id ? updated : quotation
  );
}

export type QuotationFinalizationResult = {
  started: boolean;
  state: QuotationFinalizationConfirmationState;
  quotation: Quotation | null;
};

export async function executeQuotationFinalization(
  state: QuotationFinalizationConfirmationState,
  quotationId: string,
  finalizeQuotation: () => Promise<Quotation>,
  formatError?: (error: unknown) => string,
  onStarted?: (started: QuotationFinalizationConfirmationState) => void
): Promise<QuotationFinalizationResult> {
  const started = beginQuotationFinalizationConfirmation(state);
  if (!started) {
    return {
      started: false,
      state,
      quotation: null,
    };
  }

  onStarted?.(started);
  try {
    const quotation = await finalizeQuotation();
    if (quotation.id !== quotationId) {
      return {
        started: true,
        state: failQuotationFinalizationConfirmation(
          started,
          'The finalized quotation response did not match the requested quotation.'
        ),
        quotation: null,
      };
    }
    return {
      started: true,
      state: succeedQuotationFinalizationConfirmation(),
      quotation,
    };
  } catch (error) {
    const message = formatError
      ? formatError(error)
      : error instanceof Error && error.message
        ? error.message
        : 'Could not finalize this quotation. Please try again.';
    return {
      started: true,
      state: failQuotationFinalizationConfirmation(started, message),
      quotation: null,
    };
  }
}
