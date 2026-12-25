import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';

export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function getNavigator(): Navigator | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return navigator;
}

function getWindow(): (Window & typeof globalThis) | undefined {
  if (typeof window === 'undefined') return undefined;
  return window;
}

export function isIosSafari(userAgent: string, platform = '', maxTouchPoints = 0): boolean {
  const ua = userAgent || '';
  const isIOSDevice = /iPad|iPhone|iPod/.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1);
  if (!isIOSDevice) return false;
  // iOS browsers use WebKit; exclude obvious non-Safari wrappers where A2HS prompt UX differs.
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA/.test(ua);
  return isSafari;
}

export function isAndroidMobile(userAgent: string): boolean {
  return /Android/i.test(userAgent || '');
}

export function isStandaloneMode(win?: Window): boolean {
  if (!win) return false;
  const nav = win.navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  if (typeof win.matchMedia !== 'function') return false;
  return win.matchMedia('(display-mode: standalone)').matches;
}

export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const win = getWindow();
    if (!win) return;

    const updateInstalled = () => setInstalled(isStandaloneMode(win));
    updateInstalled();

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
      setDismissed(false);
    };

    const onInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
      setDismissed(false);
    };

    const displayModeQuery = typeof win.matchMedia === 'function'
      ? win.matchMedia('(display-mode: standalone)')
      : null;
    const onDisplayModeChange = () => updateInstalled();

    win.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    win.addEventListener('appinstalled', onInstalled);
    displayModeQuery?.addEventListener?.('change', onDisplayModeChange);

    return () => {
      win.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      win.removeEventListener('appinstalled', onInstalled);
      displayModeQuery?.removeEventListener?.('change', onDisplayModeChange);
    };
  }, []);

  const nav = getNavigator();
  const userAgent = nav?.userAgent || '';
  const iosSafari = useMemo(() => {
    if (Platform.OS !== 'web' || !nav) return false;
    return isIosSafari(userAgent, (nav as Navigator & { platform?: string }).platform || '', nav.maxTouchPoints || 0);
  }, [nav, userAgent]);

  const androidMobile = useMemo(() => {
    if (Platform.OS !== 'web') return false;
    return isAndroidMobile(userAgent);
  }, [userAgent]);

  const canPrompt = !!deferredPrompt && !installed && !dismissed;
  const showIosInstructions = iosSafari && !installed;
  // Android Chrome may not always fire beforeinstallprompt (e.g. criteria not met yet).
  // Show a helpful manual fallback instead of a nonfunctional button.
  const showAndroidFallback = androidMobile && !installed && !canPrompt && !iosSafari;

  const promptInstall = useCallback(async (): Promise<InstallOutcome> => {
    if (!deferredPrompt) return 'unavailable';
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
        return 'accepted';
      }
      setDismissed(true);
      setDeferredPrompt(null);
      return 'dismissed';
    } catch {
      return 'unavailable';
    } finally {
      setInstalling(false);
    }
  }, [deferredPrompt]);

  return {
    isSupportedPlatform: Platform.OS === 'web',
    installed,
    canPrompt,
    showIosInstructions,
    showAndroidFallback,
    installing,
    promptInstall,
  };
}
