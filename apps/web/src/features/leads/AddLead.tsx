import { useState } from 'react';
import { engine } from '../../sync/store';
import { Modal } from '../../ui/Modal';

const FIELDS = ['name', 'company', 'phone', 'interest', 'value'] as const;
const label = (k: (typeof FIELDS)[number]) => (k === 'value' ? 'Potential value (₹)' : k[0].toUpperCase() + k.slice(1));

/** M4b · Lead capture. B28 adds the duplicate warning once A13 exposes the check. */
export function AddLead({ owner, onClose }: { owner: string; onClose: () => void }) {
  const [f, setF] = useState<Record<string, string>>({ name: '', company: '', phone: '', interest: '', value: '' });
  return (
    <Modal title="Add a lead" onClose={onClose}>
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        await engine!.create('leads', {
          name: f.name.trim(), company: f.company || null, phone: f.phone || null, interest: f.interest || null,
          stage: 'New', temp: 'Warm', valueMinor: Math.round(Number(f.value || 0) * 100), currency: 'INR',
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
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary">Save lead</button>
        </div>
      </form>
    </Modal>
  );
}
