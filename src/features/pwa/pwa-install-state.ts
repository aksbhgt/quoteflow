export type PwaInstallUiState =
  | 'hidden'
  | 'installed'
  | 'native-prompt'
  | 'ios-instructions'
  | 'manual';

export function getPwaInstallUiState(input: {
  isSupportedPlatform: boolean;
  installed: boolean;
  canPrompt: boolean;
  showIosInstructions: boolean;
}): PwaInstallUiState {
  if (!input.isSupportedPlatform) return 'hidden';
  if (input.installed) return 'installed';
  if (input.canPrompt) return 'native-prompt';
  if (input.showIosInstructions) return 'ios-instructions';
  // Web platform but no native prompt available (desktop/unsupported browser):
  // show manual install instructions instead of hiding the action.
  return 'manual';
}
