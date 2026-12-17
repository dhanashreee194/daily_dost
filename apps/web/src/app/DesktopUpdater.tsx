import { useCallback, useEffect, useRef, useState } from 'react';
import type { DownloadEvent, Update } from '@tauri-apps/plugin-updater';
import { isTauriRuntime } from './tauri-runtime';

type UpdateStatus = 'checking' | 'current' | 'available' | 'installing' | 'check-error' | 'install-error' | 'restart-error';

const updaterEnabled = isTauriRuntime() && import.meta.env.VITE_DESKTOP_UPDATER_ENABLED === 'true';

/** Checks signed desktop releases and lets the user install them without changing browser behavior. */
export function DesktopUpdater() {
  const updateRef = useRef<Update | null>(null);
  const [status, setStatus] = useState<UpdateStatus>('checking');
  const [version, setVersion] = useState('');
  const [progress, setProgress] = useState<number | null>(null);

  const checkForUpdates = useCallback(async () => {
    setStatus('checking');
    setProgress(null);
    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      const found = await check({ timeout: 15_000 });
      await updateRef.current?.close().catch(() => undefined);
      updateRef.current = found;
      if (found) {
        setVersion(found.version);
        setStatus('available');
      } else {
        setVersion('');
        setStatus('current');
      }
    } catch {
      await updateRef.current?.close().catch(() => undefined);
      updateRef.current = null;
      setStatus('check-error');
    }
  }, []);

  useEffect(() => {
    if (!updaterEnabled) return;
    void checkForUpdates();
    return () => { void updateRef.current?.close().catch(() => undefined); };
  }, [checkForUpdates]);

  const installUpdate = async () => {
    const update = updateRef.current;
    if (!update) {
      await checkForUpdates();
      return;
    }

    setStatus('installing');
    setProgress(0);
    let downloadedBytes = 0;
    let totalBytes: number | undefined;
    try {
      await update.downloadAndInstall((event: DownloadEvent) => {
        if (event.event === 'Started') totalBytes = event.data.contentLength;
        if (event.event === 'Progress') downloadedBytes += event.data.chunkLength;
        if (event.event === 'Finished' && totalBytes) downloadedBytes = totalBytes;
        setProgress(totalBytes ? Math.min(100, Math.floor((downloadedBytes / totalBytes) * 100)) : null);
      });
    } catch {
      await update.close().catch(() => undefined);
      updateRef.current = null;
      setProgress(null);
      setStatus('install-error');
      return;
    }

    await update.close().catch(() => undefined);
    updateRef.current = null;
    try {
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    } catch {
      setStatus('restart-error');
    }
  };

  if (!updaterEnabled) return null;

  return (
    <section className="desktop-updater" aria-label="Desktop application updates" aria-live="polite">
      <button className="btn" type="button" onClick={() => void checkForUpdates()} disabled={status === 'checking' || status === 'installing'}>
        {status === 'checking' ? 'Checking for updates…' : 'Check for updates'}
      </button>
      {status === 'available' && (
        <>
          <span className="desktop-updater__status">Version {version} is ready.</span>
          <button className="btn primary" type="button" onClick={() => void installUpdate()}>Install update</button>
        </>
      )}
      {status === 'installing' && (
        <>
          <span className="desktop-updater__status">Downloading and verifying update…</span>
          {progress !== null && <progress className="desktop-updater__progress" max={100} value={progress} aria-label={`Update download ${progress}%`} />}
        </>
      )}
      {status === 'current' && <span className="desktop-updater__status">SimpleCRM is up to date.</span>}
      {status === 'check-error' && <span className="err" role="status">Could not check for updates. Check your connection and try again.</span>}
      {status === 'install-error' && <span className="err" role="alert">The update could not be verified or installed. Your current app is unchanged; check your connection and retry.</span>}
      {status === 'restart-error' && <span className="err" role="status">The update was installed. Close and reopen SimpleCRM to finish.</span>}
    </section>
  );
}
