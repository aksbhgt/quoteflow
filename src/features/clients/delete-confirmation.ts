import type { Client } from './types';

export type ClientDeleteConfirmationState = {
  visible: boolean;
  submitting: boolean;
  error: string | null;
};

export const INITIAL_CLIENT_DELETE_CONFIRMATION_STATE: ClientDeleteConfirmationState =
  {
    visible: false,
    submitting: false,
    error: null,
  };

export function openClientDeleteConfirmation(): ClientDeleteConfirmationState {
  return {
    visible: true,
    submitting: false,
    error: null,
  };
}

export function cancelClientDeleteConfirmation(
  state: ClientDeleteConfirmationState
): ClientDeleteConfirmationState {
  if (state.submitting) return state;
  return INITIAL_CLIENT_DELETE_CONFIRMATION_STATE;
}

export function beginClientDeleteConfirmation(
  state: ClientDeleteConfirmationState
): ClientDeleteConfirmationState | null {
  if (!state.visible || state.submitting) return null;
  return {
    ...state,
    submitting: true,
    error: null,
  };
}

export function failClientDeleteConfirmation(
  _state: ClientDeleteConfirmationState,
  message: string
): ClientDeleteConfirmationState {
  return {
    visible: true,
    submitting: false,
    error: message,
  };
}

export function succeedClientDeleteConfirmation(): ClientDeleteConfirmationState {
  return INITIAL_CLIENT_DELETE_CONFIRMATION_STATE;
}

export function removeClientFromList(
  clients: Client[],
  clientId: string
): Client[] {
  return clients.filter((client) => client.id !== clientId);
}

export type ClientDeletionResult = {
  started: boolean;
  state: ClientDeleteConfirmationState;
  deletedClientId: string | null;
};

export async function executeClientDeletion(
  state: ClientDeleteConfirmationState,
  clientId: string,
  deleteClient: () => Promise<void>,
  formatError?: (error: unknown) => string,
  onStarted?: (started: ClientDeleteConfirmationState) => void
): Promise<ClientDeletionResult> {
  const started = beginClientDeleteConfirmation(state);
  if (!started) {
    return {
      started: false,
      state,
      deletedClientId: null,
    };
  }

  onStarted?.(started);
  try {
    await deleteClient();
    return {
      started: true,
      state: succeedClientDeleteConfirmation(),
      deletedClientId: clientId,
    };
  } catch (error) {
    const message = formatError
      ? formatError(error)
      : error instanceof Error && error.message
        ? error.message
        : 'Could not delete this client. Please try again.';
    return {
      started: true,
      state: failClientDeleteConfirmation(started, message),
      deletedClientId: null,
    };
  }
}
