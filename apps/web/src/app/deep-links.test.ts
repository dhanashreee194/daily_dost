import { afterEach, describe, expect, it, vi } from 'vitest';
import { initializeDeepLinkHandling, resolveDeepLinkRoute } from './deep-links';

describe('desktop deep links', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('maps only registered application routes', () => {
    expect(resolveDeepLinkRoute('simplecrm://leads')).toBe('/leads');
    expect(resolveDeepLinkRoute('simplecrm:///pipeline')).toBe('/pipeline');
    expect(resolveDeepLinkRoute('simplecrm://app/tasks')).toBe('/tasks');
    expect(resolveDeepLinkRoute('https://example.com/leads')).toBeNull();
    expect(resolveDeepLinkRoute('simplecrm://leads?token=secret')).toBeNull();
    expect(resolveDeepLinkRoute('simplecrm://unknown')).toBeNull();
  });

  it('handles the launch URL and links opened while the app is running', async () => {
    let openUrls: ((urls: string[]) => void) | undefined;
    const currentUrls = ['simplecrm://leads'];
    const tauriWindow = Object.assign(new EventTarget(), { location: { hash: '' } });
    Object.defineProperty(tauriWindow, '__TAURI_INTERNALS__', { value: {}, configurable: true });
    vi.stubGlobal('window', tauriWindow);
    vi.doMock('@tauri-apps/plugin-deep-link', () => ({
      getCurrent: async () => currentUrls,
      onOpenUrl: async (handler: (urls: string[]) => void) => {
        openUrls = handler;
        return () => { openUrls = undefined; };
      },
    }));

    const stop = await initializeDeepLinkHandling();
    expect(tauriWindow.location.hash).toBe('/leads');

    openUrls?.(['simplecrm://tasks', 'https://example.com']);
    expect(tauriWindow.location.hash).toBe('/tasks');
    stop();
    expect(openUrls).toBeUndefined();
  });
});
