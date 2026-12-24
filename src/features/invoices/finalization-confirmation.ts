export type FinalizationConfirmationState = {
  visible: boolean;
  submitting: boolean;
  error: string | null;
};

export const INITIAL_FINALIZATION_CONFIRMATION_STATE: FinalizationConfirmationState =
  {
    visible: false,
    submitting: false,
    error: null,
  };

export function openFinalizationConfirmation(): FinalizationConfirmationState {
  return {
    visible: true,
    submitting: false,
    error: null,
  };
}

export function cancelFinalizationConfirmation(
  state: FinalizationConfirmationState
): FinalizationConfirmationState {
  if (state.submitting) return state;
  return INITIAL_FINALIZATION_CONFIRMATION_STATE;
}

export function beginFinalizationConfirmation(
  state: FinalizationConfirmationState
): FinalizationConfirmationState | null {
  if (!state.visible || state.submitting) return null;
  return {
    ...state,
    submitting: true,
    error: null,
  };
}

export function failFinalizationConfirmation(
  state: FinalizationConfirmationState,
  message: string
): FinalizationConfirmationState {
  return {
    visible: true,
    submitting: false,
    error: message,
  };
}

export function succeedFinalizationConfirmation(): FinalizationConfirmationState {
  return INITIAL_FINALIZATION_CONFIRMATION_STATE;
}

export type FinalizationConfirmationExecution<T> = {
  started: boolean;
  state: FinalizationConfirmationState;
  value: T | null;
};

export async function executeFinalizationConfirmation<T>(
  state: FinalizationConfirmationState,
  finalize: () => Promise<T>,
  onStarted?: (started: FinalizationConfirmationState) => void,
  formatError?: (error: unknown) => string
): Promise<FinalizationConfirmationExecution<T>> {
  const started = beginFinalizationConfirmation(state);
  if (!started) {
    return {
      started: false,
      state,
      value: null,
    };
  }

  onStarted?.(started);
  try {
    const value = await finalize();
    return {
      started: true,
      state: succeedFinalizationConfirmation(),
      value,
    };
  } catch (error) {
    const message = formatError
      ? formatError(error)
      : error instanceof Error
        ? error.message
        : 'Please try again.';
    return {
      started: true,
      state: failFinalizationConfirmation(started, message),
      value: null,
    };
  }
}

export type SuccessfulFinalizationResult<T> = {
  invoice: T;
  state: FinalizationConfirmationState;
  refreshFailed: boolean;
};

export async function completeSuccessfulFinalization<T>(
  invoice: T,
  refresh: () => Promise<boolean>
): Promise<SuccessfulFinalizationResult<T>> {
  let refreshFailed = false;
  try {
    refreshFailed = !(await refresh());
  } catch {
    refreshFailed = true;
  }

  return {
    invoice,
    state: succeedFinalizationConfirmation(),
    refreshFailed,
  };
}
