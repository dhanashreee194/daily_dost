type Theme = 'light' | 'dark' | 'system';
import { useLocale } from './locale-context';

function Icon({ theme }: { theme: Theme }) {
  if (theme === 'system') return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></svg>;
  if (theme === 'dark') return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.2 15.2A8.5 8.5 0 0 1 8.8 3.8 8.6 8.6 0 1 0 20.2 15.2Z"/></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>;
}

export function ThemeSelector({ value, onChange }: { value: Theme; onChange: (theme: Theme) => void }) {
  const { t } = useLocale();
  const options: { value: Theme; label: string }[] = [
    { value: 'light', label: t('web.theme.light') },
    { value: 'dark', label: t('web.theme.dark') },
    { value: 'system', label: t('web.theme.system') },
  ];
  return (
    <div className="theme-options" role="group" aria-label={t('web.shell.appearance')}>
      {options.map((option) => (
        <button key={option.value} type="button" title={option.label} aria-label={option.label}
          aria-pressed={value === option.value} onClick={() => onChange(option.value)}>
          <Icon theme={option.value} />
        </button>))}
    </div>
  );
}
