import { useMemo, useState } from 'react';
import { guessImportMapping, LEAD_IMPORT_FIELDS, previewCsv, type LeadImportField, type TranslationKey } from '@simplecrm/shared';
import { api } from '../../app/session';
import { engine } from '../../sync/store';
import { Modal } from '../../ui/Modal';
import { useLocale } from '../../app/locale-context';

interface ReportRow { row: number; action: 'create' | 'skip' | 'error'; reason?: string; duplicateOf?: string; name?: string }
interface Report { dryRun: boolean; total: number; created: number; skipped: number; errors: number; rows: ReportRow[] }

const MAX_BYTES = 5_000_000; // the API's limit (docs/openapi.yaml, /v1/leads/import)
const FIELD_LABEL: Record<LeadImportField, TranslationKey> = {
  name: 'web.leadForm.name', company: 'web.leadForm.company', phone: 'web.leadForm.phone', email: 'web.leadForm.email', interest: 'web.leadForm.interest', source: 'web.leadForm.source',
  stage: 'web.leadForm.stage', temp: 'web.leadForm.temperature', valueMinor: 'web.leadList.value', note: 'web.leadForm.note',
};

/**
 * M4b · B10 · Import wizard over A15's endpoint: choose a file, say which column is which (with a
 * first guess from the headers), see what *would* happen — a dry run, row by row — and only then
 * write. Nothing is created until the last step, and the server's report names every row it
 * would skip or refuse and why, so a messy 5,000-row file is fixed before anything lands.
 */
export function ImportWizard({ onClose }: { onClose: () => void }) {
  const { t, tPlural, formatNumber } = useLocale();
  const [step, setStep] = useState<'file' | 'map' | 'review' | 'done'>('file');
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [mapping, setMapping] = useState<Record<string, LeadImportField | ''>>({});
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const preview = useMemo(() => (csv ? previewCsv(csv, 6) : []), [csv]);
  const headers = preview[0] ?? [];
  const nameMapped = Object.values(mapping).includes('name');
  const dupField = LEAD_IMPORT_FIELDS.find((f) => Object.values(mapping).filter((v) => v === f).length > 1);

  const run = async (dryRun: boolean) => {
    setBusy(true); setError('');
    try {
      const r = await api<Report>('/v1/leads/import', { method: 'POST', body: JSON.stringify({ csv, mapping, dryRun }) });
      setReport(r);
      setStep(dryRun ? 'review' : 'done');
      if (!dryRun) void engine?.sync().catch(() => undefined); // bring the new leads down now
    } catch (e) {
      setError(navigator.onLine ? t('web.import.serverRefused', { message: (e as Error).message }) : t('web.import.importConnection'));
    } finally { setBusy(false); }
  };

  return (
    <Modal title={t('web.import.title')} onClose={onClose}>
      <ol className="steps" aria-label={t('web.import.steps')}>
        {(['file', 'map', 'review', 'done'] as const).map((s, i) => (
          <li key={s} aria-current={step === s ? 'step' : undefined} className={step === s ? 'on' : ''}>{i + 1}. {t((['web.import.fileStep', 'web.import.columnsStep', 'web.import.checkStep', 'web.import.doneStep'] as const)[i])}</li>))}
      </ol>

      {step === 'file' && (
        <div className="form">
          <label htmlFor="imp-file">{t('web.import.csvLabel')}</label>
          <input id="imp-file" type="file" accept=".csv,text/csv" onChange={async (e) => {
            const f = e.target.files?.[0];
            setError('');
            if (!f) return;
            if (/\.xlsx?$/i.test(f.name)) { setError(t('web.import.excelError')); return; }
            if (f.size > MAX_BYTES) { setError(t('web.import.fileTooLarge', { size: formatNumber(f.size / 1e6, { maximumFractionDigits: 1 }) })); return; }
            const text = await f.text();
            const rows = previewCsv(text, 2);
            if (rows.length < 2) { setError(t('web.import.fileNeedsRows')); return; }
            setCsv(text); setFileName(f.name); setMapping(guessImportMapping(rows[0])); setStep('map');
          }} />
          <small>{t('web.import.fileLimit')}</small>
        </div>)}

      {step === 'map' && (
        <div className="form">
          <div><b>{fileName}</b> — {t('web.import.mappingIntro')}</div>
          <div className="map-table" role="table" aria-label={t('web.import.columnMapping')}>
            {headers.map((h, ci) => (
              <div key={h + ci} role="row" className="map-row">
                <div role="cell"><b>{h || `(column ${ci + 1})`}</b><small>{preview.slice(1, 4).map((r) => r[ci]).filter(Boolean).join(' · ') || '—'}</small></div>
                <div role="cell">
                  <select aria-label={t('web.import.fieldForColumn', { column: h })} value={mapping[h] ?? ''} onChange={(e) => setMapping({ ...mapping, [h]: e.target.value as LeadImportField | '' })}>
                    <option value="">{t('web.import.skip')}</option>
                    {LEAD_IMPORT_FIELDS.map((f) => <option key={f} value={f}>{t(FIELD_LABEL[f])}</option>)}
                  </select>
                </div>
              </div>))}
          </div>
          {!nameMapped && <div className="err" role="alert">{t('web.import.oneNameColumn')}</div>}
          {dupField && <div className="err" role="alert">{t('web.import.duplicateColumns', { field: t(FIELD_LABEL[dupField]) })}</div>}
          <div className="actions">
            <button type="button" className="btn" onClick={() => setStep('file')}>{t('web.import.back')}</button>
            <button type="button" className="btn primary" disabled={!nameMapped || !!dupField || busy} onClick={() => void run(true)}>
              {busy ? t('web.import.checking') : t('web.import.checkFile')}</button>
          </div>
        </div>)}

      {step === 'review' && report && (
        <div className="form">
          <div className="note">
            <b>{t('web.import.nothingImported')}</b> {t('web.import.reviewSummary', { total: formatNumber(report.total), created: formatNumber(report.created), skipped: formatNumber(report.skipped), errors: formatNumber(report.errors) })}
          </div>
          {(report.errors > 0 || report.skipped > 0) && (
            <details open={report.errors > 0}>
              <summary>{t('web.import.rowsNotImported', { count: formatNumber(report.errors + report.skipped) })}</summary>
              <ul className="report">
                {report.rows.filter((r) => r.action !== 'create').slice(0, 200).map((r) => (
                  <li key={r.row}><span className={`pill ${r.action === 'error' ? 'hot' : ''}`}>{t('web.import.line', { number: formatNumber(r.row) })}</span> {r.name ? <b>{r.name}</b> : null} {r.reason}</li>))}
              </ul>
              {report.errors + report.skipped > 200 && <small>{t('web.import.showingFirst')}</small>}
            </details>)}
          <div className="actions">
            <button type="button" className="btn" onClick={() => setStep('map')}>{t('web.import.changeColumns')}</button>
            <button type="button" className="btn primary" disabled={!report.created || busy} onClick={() => void run(false)}>
              {busy ? t('web.import.importing') : tPlural('web.import.importLeads', report.created)}</button>
          </div>
        </div>)}

      {step === 'done' && report && (
        <div className="form">
          <div className="note" role="status"><b>{tPlural('web.import.importedLeads', report.created)}</b> {t('web.import.syncNotice')}</div>
          <div className="actions"><button type="button" className="btn primary" onClick={onClose}>{t('web.import.doneStep')}</button></div>
        </div>)}

      {error && <div className="err" role="alert">{error}</div>}
    </Modal>
  );
}

/** M4b · B10 · Export what you can see, as the server writes it (scoped and audited, A15). */
export async function exportLeads(): Promise<void> {
  const r = await api<{ csv: string; filename: string; rows: number }>('/v1/leads/export');
  const url = URL.createObjectURL(new Blob([r.csv], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: r.filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
