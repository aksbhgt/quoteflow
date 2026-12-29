import type { Invoice } from './types';

export type InvoiceCancelConfirmationState = {
  visible: boolean;
  submitting: boolean;
  error: string | null;
};

export const INITIAL_INVOICE_CANCEL_CONFIRMATION_STATE: InvoiceCancelConfirmationState =
  {
    visible: false,
    submitting: false,
    error: null,
  };

export function openInvoiceCancelConfirmation(): InvoiceCancelConfirmationState {
  return {
    visible: true,
    submitting: false,
    error: null,
  };
}

export function cancelInvoiceCancelConfirmation(
  state: InvoiceCancelConfirmationState
): InvoiceCancelConfirmationState {
  if (state.submitting) return state;
  return INITIAL_INVOICE_CANCEL_CONFIRMATION_STATE;
}

export function beginInvoiceCancelConfirmation(
  state: InvoiceCancelConfirmationState
): InvoiceCancelConfirmationState | null {
  if (!state.visible || state.submitting) return null;
  return {
    ...state,
    submitting: true,
    error: null,
  };
}

export function failInvoiceCancelConfirmation(
  _state: InvoiceCancelConfirmationState,
  message: string
): InvoiceCancelConfirmationState {
  return {
    visible: true,
    submitting: false,
    error: message,
  };
}

export function succeedInvoiceCancelConfirmation(): InvoiceCancelConfirmationState {
  return INITIAL_INVOICE_CANCEL_CONFIRMATION_STATE;
}

export function replaceInvoiceInList(
  invoices: Invoice[],
  updated: Invoice
): Invoice[] {
  return invoices.map((invoice) =>
    invoice.id === updated.id ? updated : invoice
  );
}

export type InvoiceCancellationResult = {
  started: boolean;
  state: InvoiceCancelConfirmationState;
  invoice: Invoice | null;
};

export async function executeInvoiceCancellation(
  state: InvoiceCancelConfirmationState,
  invoiceId: string,
  cancelInvoice: () => Promise<Invoice>,
  formatError?: (error: unknown) => string,
  onStarted?: (started: InvoiceCancelConfirmationState) => void
): Promise<InvoiceCancellationResult> {
  const started = beginInvoiceCancelConfirmation(state);
  if (!started) {
    return {
      started: false,
      state,
      invoice: null,
    };
  }

  onStarted?.(started);
  try {
    const invoice = await cancelInvoice();
    if (invoice.id !== invoiceId) {
      return {
        started: true,
        state: failInvoiceCancelConfirmation(
          started,
          'The cancelled invoice response did not match the requested invoice.'
        ),
        invoice: null,
      };
    }
    if (invoice.status !== 'cancelled') {
      return {
        started: true,
        state: failInvoiceCancelConfirmation(
          started,
          'The server did not confirm that the invoice was cancelled.'
        ),
        invoice: null,
      };
    }
    return {
      started: true,
      state: succeedInvoiceCancelConfirmation(),
      invoice,
    };
  } catch (error) {
    const message = formatError
      ? formatError(error)
      : error instanceof Error && error.message
        ? error.message
        : 'Could not cancel this invoice. Please try again.';
    return {
      started: true,
      state: failInvoiceCancelConfirmation(started, message),
      invoice: null,
    };
  }
}

export function resolveCancelledInvoiceAfterRefresh(
  targetId: string,
  cancelResponse: Invoice,
  refreshedList: Invoice[] | null | undefined,
  refetchedInvoice: Invoice
): { confirmed: Invoice | null; serverInvoice: Invoice; error: string | null } {
  const serverInvoice = refreshedList?.find((inv) => inv.id === targetId) ?? refetchedInvoice;
  if (serverInvoice.id !== targetId) {
    return {
      confirmed: null,
      serverInvoice,
      error: 'The refreshed invoice did not match the requested invoice.',
    };
  }
  if (serverInvoice.status !== 'cancelled') {
    return {
      confirmed: null,
      serverInvoice,
      error: `Cancellation was not confirmed. Invoice is still ${serverInvoice.status}.`,
    };
  }
  // serverInvoice is the source of truth; cancelResponse is not enough alone.
  void cancelResponse;
  return { confirmed: serverInvoice, serverInvoice, error: null };
}
