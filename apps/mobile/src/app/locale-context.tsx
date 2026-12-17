import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as SecureStore from 'expo-secure-store';
import { ActivityIndicator, View } from 'react-native';
import { createTranslator, type Locale } from '@simplecrm/shared';
import { persistLocale, restoreLocale } from './locale-preference';

type LocaleContextValue = { locale: Locale; setLocale: (locale: Locale) => Promise<void>; t: ReturnType<typeof createTranslator>['t']; tPlural: ReturnType<typeof createTranslator>['tPlural'] };
const Context = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setCurrent] = useState<Locale>('en');
  const [ready, setReady] = useState(false);
  useEffect(() => { void restoreLocale(SecureStore).then(setCurrent).catch(() => setCurrent('en')).finally(() => setReady(true)); }, []);
  const value = useMemo(() => {
    const translator = createTranslator(locale);
    return { setLocale: async (next: Locale) => { setCurrent(next); await persistLocale(SecureStore, next); }, ...translator };
  }, [locale]);
  return <Context.Provider value={value}>{ready ? children : <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator /></View>}</Context.Provider>;
}

export function useLocale() {
  const value = useContext(Context);
  if (!value) throw new Error('useLocale must be used inside LocaleProvider');
  return value;
}
