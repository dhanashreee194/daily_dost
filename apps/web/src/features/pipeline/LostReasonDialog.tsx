import { useState } from 'react';
import { LOST_REASONS } from '@simplecrm/shared';
import { Modal } from '../../ui/Modal';
import { useLocale } from '../../app/locale-context';

/**
 * B9 · Asked whenever a lead is moved to the lost stage, from the board or the drawer. The
 * common reasons are one tap; anything else is typed. Nothing is saved until there is a reason,
 * and the server refuses a lost lead without one too, so no other path can skip this.
 */
export function LostReasonDialog({ leadName, onConfirm, onCancel }: { leadName: string; onConfirm: (reason: string) => void; onCancel: () => void }) {
  const { t } = useLocale();
  const [pick, setPick] = useState('');
  const [other, setOther] = useState('');
  const [tried, setTried] = useState(false);
  const reason = (pick === 'Other' ? other : pick).trim();
  return (
    <Modal title={t('web.pipeline.lostQuestion', { name: leadName })} onClose={onCancel}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); setTried(true); if (reason) onConfirm(reason); }}>
        <fieldset className="reasons">
          <legend className="sr-only">{t('web.pipeline.reason')}</legend>
          {[...LOST_REASONS, 'Other'].map((r) => (
            <label key={r} className={`fchip ${pick === r ? 'on' : ''}`}>
              <input type="radio" name="lost-reason" value={r} checked={pick === r} onChange={() => setPick(r)} /> {lostReasonLabel(r, t)}
            </label>))}
        </fieldset>
        {pick === 'Other' && (
          <div>
            <label htmlFor="lost-other">{t('web.pipeline.otherWords')}</label>
            <input id="lost-other" maxLength={300} autoFocus value={other} onChange={(e) => setOther(e.target.value)} />
          </div>)}
        {tried && !reason && <div className="err" role="alert">{t('web.pipeline.lostReasonRequired')}</div>}
        <div className="actions">
          <button type="button" className="btn" onClick={onCancel}>{t('web.pipeline.keepOpen')}</button>
          <button className="btn primary">{t('web.pipeline.markLostConfirm')}</button>
        </div>
      </form>
    </Modal>
  );
}

function lostReasonLabel(reason: string, t: ReturnType<typeof useLocale>['t']) {
  const keys = {
    'Price too high': 'web.pipeline.lostPrice',
    'Went with a competitor': 'web.pipeline.lostCompetitor',
    'No budget': 'web.pipeline.lostBudget',
    'Not the right time': 'web.pipeline.lostTiming',
    'Stopped responding': 'web.pipeline.lostNoResponse',
    'Not a real lead': 'web.pipeline.lostNotLead',
    Other: 'web.pipeline.otherReason',
  } as const;
  return reason in keys ? t(keys[reason as keyof typeof keys]) : reason;
}
