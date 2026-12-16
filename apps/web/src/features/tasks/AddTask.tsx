import { useState } from 'react';
import { engine } from '../../sync/store';
import { Modal } from '../../ui/Modal';
import { useLocale } from '../../app/locale-context';

/** M5 · Quick task capture from the shell. */
export function AddTask({ assignee, onClose }: { assignee: string; onClose: () => void }) {
  const { t } = useLocale();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState(() => new Date(Date.now() + 3600_000).toISOString().slice(0, 16));
  return (
    <Modal title={t('web.tasks.addTitle')} onClose={onClose}>
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        await engine!.create('tasks', {
          title: title.trim(), dueAt: new Date(due).toISOString(), priority: 'normal',
          status: 'open', assigneeId: assignee, leadId: null,
        });
        onClose();
      }}>
        <div><label htmlFor="tt">{t('web.tasks.whatToDo')}</label><input id="tt" required value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div><label htmlFor="td">{t('web.tasks.when')}</label><input id="td" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} /></div>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>{t('web.tasks.cancel')}</button>
          <button className="btn primary">{t('web.tasks.saveTask')}</button>
        </div>
      </form>
    </Modal>
  );
}
