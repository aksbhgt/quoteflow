import type { Quotation } from './types';

export type QuotationDeleteConfirmationState = {
  visible: boolean;
  submitting: boolean;
  error: string | null;
};

export const INITIAL_QUOTATION_DELETE_CONFIRMATION_STATE: QuotationDeleteConfirmationState =
  {
    visible: false,
    submitting: false,
    error: null,
  };

export function openQuotationDeleteConfirmation(): QuotationDeleteConfirmationState {
  return {
    visible: true,
    submitting: false,
    error: null,
  };
}

export function cancelQuotationDeleteConfirmation(
  state: QuotationDeleteConfirmationState
): QuotationDeleteConfirmationState {
  if (state.submitting) return state;
  return INITIAL_QUOTATION_DELETE_CONFIRMATION_STATE;
}

export function beginQuotationDeleteConfirmation(
  state: QuotationDeleteConfirmationState
): QuotationDeleteConfirmationState | null {
  if (!state.visible || state.submitting) return null;
  return {
    ...state,
    submitting: true,
    error: null,
  };
}

export function failQuotationDeleteConfirmation(
  _state: QuotationDeleteConfirmationState,
  message: string
): QuotationDeleteConfirmationState {
  return {
    visible: true,
    submitting: false,
    error: message,
  };
}

export function succeedQuotationDeleteConfirmation(): QuotationDeleteConfirmationState {
  return INITIAL_QUOTATION_DELETE_CONFIRMATION_STATE;
}

export function removeQuotationFromList(
  quotations: Quotation[],
  quotationId: string
): Quotation[] {
  return quotations.filter((quotation) => quotation.id !== quotationId);
}

export type QuotationDeletionResult = {
  started: boolean;
  state: QuotationDeleteConfirmationState;
  deletedQuotationId: string | null;
};

export async function executeQuotationDeletion(
  state: QuotationDeleteConfirmationState,
  quotationId: string,
  deleteQuotation: () => Promise<void>,
  formatError?: (error: unknown) => string,
  onStarted?: (started: QuotationDeleteConfirmationState) => void
): Promise<QuotationDeletionResult> {
  const started = beginQuotationDeleteConfirmation(state);
  if (!started) {
    return {
      started: false,
      state,
      deletedQuotationId: null,
    };
  }

  onStarted?.(started);
  try {
    await deleteQuotation();
    return {
      started: true,
      state: succeedQuotationDeleteConfirmation(),
      deletedQuotationId: quotationId,
    };
  } catch (error) {
    const message = formatError
      ? formatError(error)
      : error instanceof Error && error.message
        ? error.message
        : 'Could not delete this quotation. Please try again.';
    return {
      started: true,
      state: failQuotationDeleteConfirmation(started, message),
      deletedQuotationId: null,
    };
  }
}
