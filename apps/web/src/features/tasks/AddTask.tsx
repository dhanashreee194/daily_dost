import { useState } from 'react';
import { engine } from '../../sync/store';
import { Modal } from '../../ui/Modal';

/** M5 · Quick task capture from the shell. */
export function AddTask({ assignee, onClose }: { assignee: string; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [due, setDue] = useState(() => new Date(Date.now() + 3600_000).toISOString().slice(0, 16));
  return (
    <Modal title="Add a task" onClose={onClose}>
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        await engine!.create('tasks', {
          title: title.trim(), dueAt: new Date(due).toISOString(), priority: 'normal',
          status: 'open', assigneeId: assignee, leadId: null,
        });
        onClose();
      }}>
        <div><label htmlFor="tt">What needs to be done?</label><input id="tt" required value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div><label htmlFor="td">When?</label><input id="td" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} /></div>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary">Save task</button>
        </div>
      </form>
    </Modal>
  );
}
