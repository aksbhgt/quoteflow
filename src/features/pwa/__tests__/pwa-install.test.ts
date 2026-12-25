import { getPwaInstallUiState } from '../pwa-install-state';
import { isAndroidMobile, isIosSafari, isStandaloneMode } from '../use-pwa-install';

describe('PWA install helpers', () => {
  it('detects iOS Safari user agents', () => {
    expect(
      isIosSafari(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        'iPhone'
      )
    ).toBe(true);

    expect(
      isIosSafari(
        'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.0.0 Mobile/15E148 Safari/604.1',
        'iPad'
      )
    ).toBe(false);
  });

  it('does not treat desktop browsers as iOS Safari', () => {
    expect(
      isIosSafari(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Win32'
      )
    ).toBe(false);
  });

  it('detects Android mobile browsers for manual install fallback', () => {
    expect(
      isAndroidMobile(
        'Mozilla/5.0 (Linux; Android 16; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36'
      )
    ).toBe(true);
    expect(isAndroidMobile('Mozilla/5.0 (X11; Linux x86_64) Chrome/139.0.0.0 Safari/537.36')).toBe(false);
  });

  it('detects standalone display mode', () => {
    const win = {
      navigator: { standalone: false },
      matchMedia: (query: string) => ({ matches: query === '(display-mode: standalone)' }),
    } as unknown as Window;
    expect(isStandaloneMode(win)).toBe(true);

    const iosStandalone = {
      navigator: { standalone: true },
      matchMedia: () => ({ matches: false }),
    } as unknown as Window;
    expect(isStandaloneMode(iosStandalone)).toBe(true);

    const browser = {
      navigator: { standalone: false },
      matchMedia: () => ({ matches: false }),
    } as unknown as Window;
    expect(isStandaloneMode(browser)).toBe(false);
  });
});

describe('PWA install card visibility/state', () => {
  it('shows native prompt only when install prompt is available', () => {
    expect(
      getPwaInstallUiState({
        isSupportedPlatform: true,
        installed: false,
        canPrompt: true,
        showIosInstructions: false,
        showAndroidFallback: false,
      })
    ).toBe('native-prompt');
  });

  it('shows Android fallback instructions when native prompt is unavailable', () => {
    expect(
      getPwaInstallUiState({
        isSupportedPlatform: true,
        installed: false,
        canPrompt: false,
        showIosInstructions: false,
        showAndroidFallback: true,
      })
    ).toBe('android-fallback');
  });

  it('shows installed state and hides install actions when already installed', () => {
    expect(
      getPwaInstallUiState({
        isSupportedPlatform: true,
        installed: true,
        canPrompt: false,
        showIosInstructions: false,
        showAndroidFallback: false,
      })
    ).toBe('installed');
  });

  it('hides on unsupported platforms or when no supported install path exists', () => {
    expect(
      getPwaInstallUiState({
        isSupportedPlatform: false,
        installed: false,
        canPrompt: false,
        showIosInstructions: true,
        showAndroidFallback: true,
      })
    ).toBe('hidden');

    expect(
      getPwaInstallUiState({
        isSupportedPlatform: true,
        installed: false,
        canPrompt: false,
        showIosInstructions: false,
        showAndroidFallback: false,
      })
    ).toBe('hidden');
  });
});
