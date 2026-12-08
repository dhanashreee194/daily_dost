import { useEffect, useRef, useState } from 'react';
import { api } from '../../app/session';
import { useSettings } from '../../app/settings-context';
import { engine } from '../../sync/store';
import { Modal } from '../../ui/Modal';

const FIELDS = ['name', 'company', 'phone', 'interest', 'value'] as const;
const label = (k: (typeof FIELDS)[number]) => (k === 'value' ? 'Potential value (₹)' : k[0].toUpperCase() + k.slice(1));

interface Candidate { id: string; name: string; company: string | null; phone: string | null; stage: string; visible: boolean }

/**
 * M4b · Lead capture.
 *
 * B28/A13 · The duplicate check runs while the rep types, and is never in the way: it cannot
 * fail the form, it is skipped when the device is offline, and the only thing it does is say
 * "this may already be here" before the rep spends ten minutes typing a second copy.
 */
export function AddLead({ owner, onClose }: { owner: string; onClose: () => void }) {
  const settings = useSettings();
  const [f, setF] = useState<Record<string, string>>({ name: '', company: '', phone: '', interest: '', value: '' });
  const [dupes, setDupes] = useState<Candidate[]>([]);
  const seq = useRef(0);

  const phone = f.phone.trim();
  const name = f.name.trim();
  const company = f.company.trim();
  useEffect(() => {
    if (phone.replace(/\D/g, '').length < 7 && !(name.length > 2 && company.length > 1)) { setDupes([]); return; }
    const mine = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const r = await api<{ candidates: Candidate[] }>('/v1/leads/dedupe-check', {
          method: 'POST', body: JSON.stringify({ phone: phone || null, name: name || null, company: company || null }),
        });
        if (mine === seq.current) setDupes(r.candidates);
      } catch { /* offline, or no permission: the check is advisory */ }
    }, 400);
    return () => clearTimeout(t);
  }, [phone, name, company]);

  return (
    <Modal title="Add a lead" onClose={onClose}>
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        await engine!.create('leads', {
          name, company: company || null, phone: phone || null, interest: f.interest || null,
          stage: settings.stages[0], temp: 'Warm',
          valueMinor: Math.round(Number(f.value || 0) * 100), currency: settings.currency,
          tags: [], waOptIn: false, ownerId: owner,
        });
        onClose();
      }}>
        {FIELDS.map((k) => (
          <div key={k}>
            <label htmlFor={k}>{label(k)}</label>
            <input id={k} required={k === 'name'} inputMode={k === 'value' ? 'numeric' : undefined}
              value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
          </div>))}
        {dupes.length > 0 && (
          <div className="note" role="status">
            <b>This may already be in the workspace</b>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {dupes.slice(0, 3).map((d) => (
                <li key={d.id}>
                  {d.visible
                    ? <>{d.name}{d.company ? ` · ${d.company}` : ''} <span className="pill">{d.stage}</span></>
                    : <>Someone else already has this contact — ask your manager before adding it again.</>}
                </li>))}
            </ul>
            <small>You can still save it; nothing is blocked.</small>
          </div>)}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary">Save lead</button>
        </div>
      </form>
    </Modal>
  );
}
