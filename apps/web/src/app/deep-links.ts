import { isTauriRuntime } from './tauri-runtime';
import { ROUTES } from './routes';

const APP_ROUTES = new Set(ROUTES.map(({ path }) => path));

export function resolveDeepLinkRoute(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'simplecrm:' || url.username || url.password || url.port || url.search || url.hash) {
      return null;
    }

    const route = url.host === 'app'
      ? url.pathname || '/'
      : url.hostname
        ? `/${url.hostname}${url.pathname === '/' ? '' : url.pathname}`
        : url.pathname || '/';
    return APP_ROUTES.has(route) ? route : null;
  } catch {
    return null;
  }
}

function openRoute(value: string): void {
  const route = resolveDeepLinkRoute(value);
  if (route) window.location.hash = route;
}

export async function initializeDeepLinkHandling(): Promise<() => void> {
  if (!isTauriRuntime()) return () => undefined;

  const { getCurrent, onOpenUrl } = await import('@tauri-apps/plugin-deep-link');
  const unlisten = await onOpenUrl((urls) => urls.forEach(openRoute));
  try {
    (await getCurrent())?.forEach(openRoute);
  } catch (error) {
    unlisten();
    throw error;
  }
  return unlisten;
}
