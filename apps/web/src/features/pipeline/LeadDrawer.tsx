import { useMemo, useState } from 'react';
import { TEMPERATURES, buildTimeline, can, leadScore, planStageMove, type Role } from '@simplecrm/shared';
import { useStages } from '../../app/settings-context';
import type { Lead, Message, Note, Task } from '../../app/types';
import { engine, useChildRows, useRows } from '../../sync/store';
import { LostReasonDialog } from './LostReasonDialog';
import { aiCall, AiError } from '../../app/ai';
import { NextSteps } from './NextSteps';
import { aiErrorMessage, useLocale } from '../../app/locale-context';

const CSW_MS = 24 * 3600 * 1000;
const toLocalInput = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

type Lead360 = Lead & { lostReason?: string | null; nextActionAt?: string | null };

/**
 * M4c · B8 · Lead 360. Everything about one lead on one screen: who they are, what to do next,
 * one-tap actions, and a single timeline of notes, calls, WhatsApp, stage changes and tasks.
 *
 * The timeline is built on the device from its own copy (`buildTimeline`), so it is complete
 * offline, and it is ordered by when each thing happened, not when it reached this device: a
 * call logged offline on Monday stays on Monday after Wednesday's sync.
 */
export function LeadDrawer({ id, role, userId, onClose }: { id: string; role: Role; userId: string; onClose: () => void }) {
  const { t, tPlural, formatCurrency, formatNumber, formatDateTime } = useLocale();
  const lead = useRows<Lead360>('leads').find((l) => l.id === id);
  const notes = useChildRows<Note>('notes', id);
  const msgs = useChildRows<Message>('messages', id);
  const history = useChildRows<Record<string, unknown> & { id: string; _clocks: Record<string, string> }>('leadStageHistory', id);
  const tasks = useChildRows<Task>('tasks', id);
  const { stages, lostStage, wonStage } = useStages();
  const [losing, setLosing] = useState(false);
  const [panel, setPanel] = useState<'none' | 'note' | 'call' | 'task'>('none');
  const [text, setText] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [reply, setReply] = useState('');
  const [notice, setNotice] = useState('');
  const [ideas, setIdeas] = useState<{ summary: string; replies: string[] } | null>(null);
  const [ideasMsg, setIdeasMsg] = useState('');

  const timeline = useMemo(
    () => buildTimeline({ notes: notes as never, messages: msgs as never, stageHistory: history as never, tasks: tasks as never }),
    [notes, msgs, history, tasks]);

  if (!lead) return null;

  const edit = can(role, 'lead:update');
  const set = (patch: Record<string, unknown>) => engine!.mutate('leads', id, patch).catch(() => setNotice(t('web.leadForm.saveFailed')));
  const moveTo = (to: string) => {
    const plan = planStageMove(lead, to, { stages, lostStage }, edit);
    if (plan.action === 'move') void set(plan.patch);
    else if (plan.action === 'ask_reason') setLosing(true);
    else if (plan.action === 'refuse') setNotice(t('web.pipeline.moveRefused'));
  };
  const score = leadScore({ ...lead, inboundLast7d: msgs.filter((m) => m.direction === 'in').length });
  const inWindow = !!lead.lastInboundAt && Date.now() - new Date(lead.lastInboundAt).getTime() < CSW_MS;
  const digits = (lead.phone ?? '').replace(/\D/g, '');
  const openTasks = tasks.filter((t) => t.status !== 'done');

  const submitPanel = async () => {
    const body = text.trim();
    if (!body) return;
    try {
      if (panel === 'task') {
        await engine!.create('tasks', {
          title: body, dueAt: taskDue ? new Date(taskDue).toISOString() : null, priority: 'normal', status: 'open', assigneeId: userId, leadId: id,
        });
      } else {
        await engine!.create('notes', { leadId: id, body, kind: panel === 'call' ? 'call' : 'note', authorId: userId });
      }
      setText(''); setTaskDue(''); setPanel('none'); setNotice('');
    } catch { setNotice(t('web.pipeline.actionFailed')); }
  };

  return (
    <aside className="detail open" aria-label={t('web.pipeline.leadDetails', { name: lead.name })}>
      <button className="close" onClick={onClose} aria-label={t('web.pipeline.close')}>×</button>
      <div style={{ marginTop: 35 }}>
        <div className="avatar" style={{ width: 58, height: 58, fontSize: 22 }} aria-hidden="true">{lead.name[0]}</div>
        <h2 style={{ margin: '12px 0 3px' }}>{lead.name}</h2>
        <div style={{ color: 'var(--muted)' }}>{[lead.company, lead.interest].filter(Boolean).join(' · ')}</div>

        {/* The track skips the lost stage: it is an outcome, not a step forward. */}
        <div className="stage" aria-hidden="true">{stages.filter((s) => s !== lostStage).map((s, i) =>
          <div key={s} className={i <= stages.indexOf(lead.stage) ? 'on' : ''} title={s} />)}</div>
        <div className="row-inline">
          <select disabled={!edit} value={lead.stage} aria-label={t('web.leadForm.stage')} onChange={(e) => moveTo(e.target.value)}>
            {stages.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select disabled={!edit} value={lead.temp} aria-label={t('web.pipeline.temperature')} onChange={(e) => void set({ temp: e.target.value })}>
            {TEMPERATURES.map((s) => <option key={s} value={s}>{t(({ Hot: 'web.leadList.hot', Warm: 'web.leadList.warm', Cold: 'web.leadList.cold' } as const)[s])}</option>)}
          </select>
        </div>
        {lead.stage === lostStage && <div className="note"><b>{t('web.pipeline.lost')}</b> — {lead.lostReason || t('web.pipeline.noReason')}</div>}
        {lead.stage === wonStage && <div className="note"><b>{t('web.pipeline.won')}</b> 🎉</div>}
        {notice && <div className="note" role="status">{notice}</div>}

        <div className="quick" role="group" aria-label={t('web.pipeline.quickActions')}>
          {lead.phone && <a className="btn primary" href={`tel:${lead.phone}`}>{t('web.pipeline.call')}</a>}
          {digits && <a className="btn" href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer">{t('web.pipeline.whatsapp')}</a>}
          {lead.email && <a className="btn" href={`mailto:${lead.email}`}>{t('web.pipeline.email')}</a>}
          {can(role, 'note:create') && <button className="btn" aria-pressed={panel === 'call'} onClick={() => setPanel(panel === 'call' ? 'none' : 'call')}>{t('web.pipeline.logCall')}</button>}
          {can(role, 'note:create') && <button className="btn" aria-pressed={panel === 'note'} onClick={() => setPanel(panel === 'note' ? 'none' : 'note')}>{t('web.pipeline.addNote')}</button>}
          {can(role, 'task:create') && <button className="btn" aria-pressed={panel === 'task'} onClick={() => setPanel(panel === 'task' ? 'none' : 'task')}>{t('web.pipeline.addTask')}</button>}
          {edit && lead.stage !== wonStage && <button className="btn ghost" onClick={() => moveTo(wonStage)}>{t('web.pipeline.markWon')}</button>}
          {edit && lead.stage !== lostStage && <button className="btn" onClick={() => moveTo(lostStage)}>{t('web.pipeline.markLost')}</button>}
        </div>

        {panel !== 'none' && (
          <form className="form note" onSubmit={(e) => { e.preventDefault(); void submitPanel(); }}>
            <label htmlFor="l360-text">{panel === 'call' ? t('web.pipeline.whatSaid') : panel === 'task' ? t('web.pipeline.task') : t('web.pipeline.note')}</label>
            {panel === 'task'
              ? <input id="l360-text" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={t('web.pipeline.taskPlaceholder')} maxLength={300} />
              : <textarea id="l360-text" autoFocus rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={5000} />}
            {panel === 'task' && (<><label htmlFor="l360-due">{t('web.pipeline.due')}</label>
              <input id="l360-due" type="datetime-local" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} /></>)}
            <div className="actions">
              <button type="button" className="btn" onClick={() => setPanel('none')}>{t('web.tasks.cancel')}</button>
              <button className="btn primary" disabled={!text.trim()}>{t('web.pipeline.save')}</button>
            </div>
          </form>)}

        {/* B16 · C21: suggested next steps, AI or rules or this device (C25) */}
        <NextSteps lead={lead as never} />

        <div className="note">
          <b>{t('web.pipeline.nextAction')}</b>
          {edit
            ? (
              <form key={`${lead.nextAction ?? ""}|${lead.nextActionAt ?? ""}`} className="form" style={{ marginTop: 8 }} onSubmit={(e) => e.preventDefault()}>
                <input aria-label={t('web.pipeline.nextActionLabel')} defaultValue={lead.nextAction ?? ''} placeholder={t('web.pipeline.nextActionPlaceholder')} maxLength={300}
                  onBlur={(e) => e.target.value.trim() !== (lead.nextAction ?? '') && void set({ nextAction: e.target.value.trim() || null })} />
                <input aria-label={t('web.pipeline.nextActionDate')} type="datetime-local" defaultValue={toLocalInput(lead.nextActionAt)}
                  onBlur={(e) => {
                    const iso = e.target.value ? new Date(e.target.value).toISOString() : null;
                    if (iso !== (lead.nextActionAt ?? null)) void set({ nextActionAt: iso });
                  }} />
              </form>)
            : <><br />{lead.nextAction ?? '—'}</>}
          {lead.nextAction && can(role, 'task:create') && (
            <button className="btn" style={{ marginTop: 8 }} onClick={() => void engine!.create('tasks', {
              title: lead.nextAction, dueAt: lead.nextActionAt ?? new Date(Date.now() + 3600_000).toISOString(),
              priority: 'normal', status: 'open', assigneeId: userId, leadId: id,
            })}>{t('web.pipeline.makeTask')}</button>)}
          {openTasks.length > 0 && <div style={{ marginTop: 8 }}><small>{tPlural('web.pipeline.openTasks', openTasks.length)}</small></div>}
        </div>

        <div className="note"><b>{t('web.pipeline.leadScore', { score: formatNumber(score.score) })}</b><br /><small>{score.reasons.join(' · ')}</small></div>

        {can(role, 'message:send') && (
          <div className="note"><b>{t('web.pipeline.whatsappReply')}</b>
            <form className="row-inline" onSubmit={(e) => {
              e.preventDefault(); if (!reply.trim()) return;
              engine!.create('messages', { leadId: id, body: reply.trim(), templateName: null, templateVars: null })
                .then(() => setReply('')).catch(() => setNotice(t('web.pipeline.actionFailed')));
            }}>
              <input value={reply} onChange={(e) => setReply(e.target.value)} placeholder={inWindow ? t('web.pipeline.replyPlaceholder') : t('web.pipeline.templateWindow')} disabled={!inWindow} aria-label={t('web.pipeline.whatsappReply')} />
              <button className="btn primary" disabled={!inWindow}>{t('web.pipeline.send')}</button>
            </form>
            {msgs.length > 0 && (
              <div style={{ marginTop: 8 }}>
                <button className="btn ghost" onClick={async () => {
                  setIdeasMsg(''); setIdeas(null);
                  try { setIdeas(await aiCall('/v1/marketing/ai/reply-suggestions', { leadId: id })); }
                  catch (error) { setIdeasMsg(error instanceof AiError ? aiErrorMessage(error.code, t) : t('web.marketing.requestFailed')); }
                }}>{t('web.pipeline.suggestReplies')}</button>
                {ideasMsg && <div><small>{ideasMsg}</small></div>}
                {ideas && (
                  <div aria-live="polite"><small>{ideas.summary}</small>
                    {ideas.replies.map((r) => (
                      <div key={r} className="row-inline" style={{ marginTop: 6 }}>
                        <span style={{ flex: 1 }}>{r}</span>
                        <button className="btn" disabled={!inWindow} onClick={() => setReply(r)}>{t('web.pipeline.use')}</button>
                      </div>))}
                    <small>{t('web.pipeline.ideasOnly')}</small>
                  </div>)}
              </div>)}
            {!inWindow && <small>{t('web.pipeline.freeformWindow')}</small>}
          </div>)}

        <div className="note">
          <b>{t('web.pipeline.timeline')}</b>
          {timeline.length
            ? (
              <ol className="timeline" aria-label={t('web.pipeline.timelineLabel')}>
                {timeline.map((ev) => (
                  <li key={ev.key} className={ev.kind}>
                    <time dateTime={new Date(ev.at).toISOString()}>{ev.at ? formatDateTime(ev.at) : ''}</time>
                    <b>{timelineTitle(ev.title, t)}</b>
                    {ev.detail && <div className="detail-text">{ev.kind === 'task' && ev.detail.startsWith('due ') ? `${t('web.pipeline.due')} ${formatDateTime(Date.parse(ev.detail.slice(4)))}` : ev.detail}</div>}
                  </li>))}
              </ol>)
            : <div><small>{t('web.pipeline.nothingYet')}</small></div>}
        </div>

        <div className="note">
          <b>{t('web.pipeline.details')}</b><br />
          📞 {lead.phone ?? '—'}{lead.email ? <><br />✉️ {lead.email}</> : null}
          <br />{t('web.pipeline.potential')}: {formatCurrency((lead.valueMinor ?? 0) / 100, lead.currency)}
          {lead.source && <><br />{t('web.pipeline.source')}: {lead.source}</>}
          {(lead.tags ?? []).length > 0 && <><br />{lead.tags!.map((t) => <span key={t} className="chip">#{t}</span>)}</>}
        </div>
      </div>
      {losing && <LostReasonDialog leadName={lead.name} onCancel={() => setLosing(false)}
        onConfirm={(lostReason) => { void set({ stage: lostStage, lostReason }); setLosing(false); }} />}
    </aside>
  );
}

function timelineTitle(title: string, t: ReturnType<typeof useLocale>['t']) {
  const exact: Record<string, 'web.pipeline.timelineCall' | 'web.pipeline.timelineMeeting' | 'web.pipeline.timelineNote' | 'web.pipeline.timelineWhatsAppReceived'> = {
    'Call logged': 'web.pipeline.timelineCall', Meeting: 'web.pipeline.timelineMeeting', Note: 'web.pipeline.timelineNote',
    'WhatsApp received': 'web.pipeline.timelineWhatsAppReceived',
  };
  if (exact[title]) return t(exact[title]);
  const sent = /^WhatsApp sent(?: · (.+))?$/.exec(title);
  if (sent) return t('web.pipeline.timelineWhatsAppSent') + (sent[1] ? ` · ${sent[1]}` : '');
  const started = /^Started in (.+)$/.exec(title);
  if (started) return t('web.pipeline.timelineStartedIn', { stage: started[1] });
  const task = /^Task: (.*)$/.exec(title);
  if (task) return t('web.pipeline.timelineTask', { title: task[1] });
  const done = /^Done: (.*)$/.exec(title);
  return done ? t('web.pipeline.timelineTaskDone', { title: done[1] }) : title;
}
