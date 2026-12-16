import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }));

const sessionUser = {
  id: 'user-1',
  name: 'Test User',
  email: 'user@example.test',
  role: 'sales_rep',
  tenantId: 'tenant-1',
};

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

async function setup(desktop: boolean) {
  const values = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  const windowStub = Object.assign(new EventTarget(), { location: { hash: '' } });
  if (desktop) Object.defineProperty(windowStub, '__TAURI_INTERNALS__', { value: {}, configurable: true });

  vi.stubGlobal('window', windowStub);
  vi.stubGlobal('localStorage', localStorage);
  values.set('simplecrm.device', 'test-device');
  await vi.resetModules();
  const auth = await import('./session');
  return { auth, values, windowStub };
}

function loginBody(expiresIn = 3600) {
  return {
    accessToken: 'access-secret',
    refreshToken: 'refresh-secret',
    expiresIn,
    offlineSessionDays: 14,
    user: sessionUser,
  };
}

describe('authentication storage', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    invokeMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('moves an older desktop localStorage session into the keychain and leaves token-free metadata', async () => {
    invokeMock.mockImplementation(async (command: string, args?: { token?: string }) => {
      if (command === 'get_refresh_token') return null;
      if (command === 'set_refresh_token') {
        expect(args?.token).toBe('refresh-secret');
        return undefined;
      }
      throw new Error(`Unexpected keychain command: ${command}`);
    });
    const { auth, values } = await setup(true);
    values.set('simplecrm.session', JSON.stringify({
      ...loginBody(),
      offlineUntil: Date.now() + 86_400_000,
      offlineDays: 14,
      deviceId: 'test-device',
    }));

    expect(auth.loadSession()).toBeNull();
    await auth.initializeAuthStorage();

    expect(auth.loadSession()?.refreshToken).toBe('refresh-secret');
    expect(values.has('simplecrm.session')).toBe(false);
    const metadata = values.get('simplecrm.desktop.session') ?? '';
    expect(metadata).not.toContain('refresh-secret');
    expect(metadata).not.toContain('access-secret');
    expect(invokeMock).toHaveBeenCalledWith('set_refresh_token', { token: 'refresh-secret' });
  });

  it('keeps desktop access tokens in memory and refresh tokens out of localStorage', async () => {
    let storedRefreshToken: string | null = null;
    invokeMock.mockImplementation(async (command: string, args?: { token?: string }) => {
      if (command === 'get_refresh_token') return storedRefreshToken;
      if (command === 'set_refresh_token') {
        storedRefreshToken = args?.token ?? null;
        return undefined;
      }
      if (command === 'delete_refresh_token') {
        storedRefreshToken = null;
        return undefined;
      }
      throw new Error(`Unexpected keychain command: ${command}`);
    });
    vi.stubGlobal('fetch', vi.fn(async () => response(loginBody())));
    const { auth, values } = await setup(true);

    await auth.initializeAuthStorage();
    await auth.login('demo', 'user@example.test', 'password');

    expect(await auth.getToken()).toBe('access-secret');
    expect(storedRefreshToken).toBe('refresh-secret');
    expect([...values.values()].join('\n')).not.toContain('refresh-secret');
    expect([...values.values()].join('\n')).not.toContain('access-secret');

    await auth.logout();
    expect(storedRefreshToken).toBeNull();
    expect(auth.loadSession()).toBeNull();
  });

  it('continues startup without falling back to localStorage when keychain initialization fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    invokeMock.mockRejectedValue(new Error('keychain unavailable'));
    const { auth, values } = await setup(true);
    values.set('simplecrm.session', JSON.stringify({
      ...loginBody(),
      offlineUntil: Date.now() + 86_400_000,
      offlineDays: 14,
      deviceId: 'test-device',
    }));

    await expect(auth.initializeAuthStorage()).resolves.toBeUndefined();

    expect(auth.loadSession()).toBeNull();
    expect(values.has('simplecrm.session')).toBe(true);
    expect(auth.getAuthStorageError()).toMatch(/Secure token storage is unavailable/);
  });

  it('keeps the legacy localStorage session when migrating its token to the keychain fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    invokeMock.mockImplementation(async (command: string) => {
      if (command === 'get_refresh_token') return null;
      if (command === 'set_refresh_token') throw new Error('keychain denied access');
      throw new Error(`Unexpected keychain command: ${command}`);
    });
    const { auth, values } = await setup(true);
    const legacy = {
      ...loginBody(),
      offlineUntil: Date.now() + 86_400_000,
      offlineDays: 14,
      deviceId: 'test-device',
    };
    values.set('simplecrm.session', JSON.stringify(legacy));

    await expect(auth.initializeAuthStorage()).resolves.toBeUndefined();

    expect(auth.loadSession()).toBeNull();
    expect(JSON.parse(values.get('simplecrm.session') ?? 'null')).toMatchObject({
      refreshToken: 'refresh-secret',
    });
    expect(values.has('simplecrm.desktop.session')).toBe(false);
    expect(auth.getAuthStorageError()).toMatch(/Secure token storage is unavailable/);
  });

  it('removes tokens found in desktop metadata instead of accepting them', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    invokeMock.mockResolvedValue(null);
    const { auth, values } = await setup(true);
    values.set('simplecrm.desktop.session', JSON.stringify({
      refreshToken: 'stale-refresh-secret',
      accessToken: 'stale-access-secret',
      offlineUntil: Date.now() + 86_400_000,
      offlineDays: 14,
      deviceId: 'test-device',
      user: sessionUser,
    }));

    await auth.initializeAuthStorage();

    expect(auth.loadSession()).toBeNull();
    expect(values.has('simplecrm.desktop.session')).toBe(false);
    expect([...values.values()].join('\n')).not.toContain('stale-refresh-secret');
    expect([...values.values()].join('\n')).not.toContain('stale-access-secret');
  });

  it('does not save a desktop session if keychain writes fail', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    invokeMock.mockImplementation(async (command: string) => {
      if (command === 'get_refresh_token') return null;
      if (command === 'set_refresh_token') throw new Error('keychain denied access');
      if (command === 'delete_refresh_token') return undefined;
      throw new Error(`Unexpected keychain command: ${command}`);
    });
    vi.stubGlobal('fetch', vi.fn(async () => response(loginBody())));
    const { auth, values } = await setup(true);

    await auth.initializeAuthStorage();
    await expect(auth.login('demo', 'user@example.test', 'password')).rejects.toThrow(
      'Could not securely store the desktop refresh token.',
    );

    expect(auth.loadSession()).toBeNull();
    expect(values.has('simplecrm.session')).toBe(false);
    expect(values.has('simplecrm.desktop.session')).toBe(false);
  });

  it('preserves web token storage and offline refresh behavior', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(loginBody(1)))
      .mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    const { auth, values } = await setup(false);

    await auth.initializeAuthStorage();
    await auth.login('demo', 'user@example.test', 'password');

    expect(values.get('simplecrm.session')).toContain('refresh-secret');
    expect(await auth.getToken()).toBe('access-secret');
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it('preserves the web remote-wipe signal when refresh is rejected', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(loginBody(1)))
      .mockResolvedValueOnce(response({ wipe: true }, 401));
    vi.stubGlobal('fetch', fetchMock);
    const { auth, values, windowStub } = await setup(false);
    const wipe = vi.fn();
    windowStub.addEventListener(auth.WIPE_EVENT, wipe);

    await auth.login('demo', 'user@example.test', 'password');
    await expect(auth.getToken()).rejects.toMatchObject({ code: 'AUTH' });

    expect(values.has('simplecrm.session')).toBe(false);
    expect(wipe).toHaveBeenCalledOnce();
  });
});
