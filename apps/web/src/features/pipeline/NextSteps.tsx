import { useState } from 'react';
import { ruleNextActions, signalsFromRows, type NextAction } from '@simplecrm/shared';
import { aiCall, AiError } from '../../app/ai';
import { useStages } from '../../app/settings-context';
import { useRows } from '../../sync/store';
import { aiErrorMessage, useLocale } from '../../app/locale-context';

type Suggestion = Pick<NextAction, 'title' | 'why' | 'signal'>;
interface Result { source: 'ai' | 'rules' | 'device'; suggestions: Suggestion[]; note?: string }

/**
 * B16 · C21 in the lead view. Asks the server (AI when it can, its rules when it cannot); with no
 * connection, or if the server call fails, works it out on this device from the same rules
 * (C25), and says which it did. A suggestion is advice: nothing is changed until the rep acts.
 */
export function NextSteps({ lead }: { lead: { id: string } & Record<string, unknown> }) {
  const { t } = useLocale();
  const ws = useStages();
  const notes = useRows('notes'), messages = useRows('messages'), tasks = useRows('tasks'), stageHistory = useRows('leadStageHistory');
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);

  const onDevice = (why: string): Result => {
    const mine = <T extends { leadId?: unknown }>(rs: T[]) => rs.filter((r) => r.leadId === lead.id);
    const s = signalsFromRows(lead as never, { notes: mine(notes), messages: mine(messages), tasks: mine(tasks), stageHistory: mine(stageHistory) } as never, ws);
    return { source: 'device', suggestions: ruleNextActions(s), note: why };
  };

  const ask = async () => {
    setBusy(true);
    try {
      const r = await aiCall<{ source: 'ai' | 'rules'; fallback?: string; suggestions: Suggestion[] }>('/v1/marketing/ai/next-action', { leadId: lead.id });
      setRes({ source: r.source, suggestions: r.suggestions, note: r.fallback ? t('web.nextSteps.aiNotUsed') : undefined });
    } catch (error) {
      const note = error instanceof AiError
        ? t('web.nextSteps.workedOnDevice', { message: aiErrorMessage(error.code, t) })
        : t('web.nextSteps.workedOnDeviceShort');
      setRes(onDevice(note));
    } finally { setBusy(false); }
  };

  return (
    <div className="note" aria-live="polite">
      <b>{t('web.nextSteps.title')}</b>{' '}
      {res && <span className="chip">{res.source === 'ai' ? t('web.nextSteps.sourceAi') : res.source === 'rules' ? t('web.nextSteps.sourceRules') : t('web.nextSteps.sourceDevice')}</span>}
      {!res && <><br /><button className="btn" disabled={busy} onClick={() => void ask()}>{busy ? t('web.nextSteps.thinking') : t('web.nextSteps.suggest')}</button></>}
      {res && (res.suggestions.length
        ? <ol style={{ margin: '8px 0 0', paddingLeft: 18 }}>{res.suggestions.map((x) => <li key={x.signal + x.title}><b>{x.title}</b><br /><small>{x.why}</small></li>)}</ol>
        : <div><small>{t('web.nextSteps.nothingUrgent')}</small></div>)}
      {res?.note && <div><small>{res.note}</small></div>}
      {res && <div><button className="btn ghost" disabled={busy} onClick={() => void ask()}>{t('web.nextSteps.askAgain')}</button></div>}
    </div>
  );
}
