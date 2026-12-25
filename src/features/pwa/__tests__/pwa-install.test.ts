import { isIosSafari, isStandaloneMode } from '../use-pwa-install';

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
