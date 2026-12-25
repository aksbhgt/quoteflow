export type PwaInstallUiState =
  | 'hidden'
  | 'installed'
  | 'native-prompt'
  | 'ios-instructions'
  | 'android-fallback';

export function getPwaInstallUiState(input: {
  isSupportedPlatform: boolean;
  installed: boolean;
  canPrompt: boolean;
  showIosInstructions: boolean;
  showAndroidFallback: boolean;
}): PwaInstallUiState {
  if (!input.isSupportedPlatform) return 'hidden';
  if (input.installed) return 'installed';
  if (input.canPrompt) return 'native-prompt';
  if (input.showIosInstructions) return 'ios-instructions';
  if (input.showAndroidFallback) return 'android-fallback';
  return 'hidden';
}
