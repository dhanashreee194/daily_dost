import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { initializeDeepLinkHandling } from './app/deep-links';
import { isTauriRuntime } from './app/tauri-runtime';
import { LocaleProvider } from './app/locale-context';
import './ui/styles.css';

const root = createRoot(document.getElementById('root')!);
if (isTauriRuntime()) {
  void initializeDeepLinkHandling().catch((error: unknown) => {
    console.error('Could not initialize desktop deep-link handling', error);
  });
}
root.render(<React.StrictMode><LocaleProvider><App /></LocaleProvider></React.StrictMode>);
