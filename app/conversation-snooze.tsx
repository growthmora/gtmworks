'use client';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { snoozePresets } from '@/lib/sidebar.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { whileSaving } from './while-saving';
import './conversation-snooze.css';

// A Conversation's snooze dialog (#3909; design-reference-conversation/7-conversations-list.html's row menu): Later
// today (in 3 hours), Tomorrow at 9:00, Next week's first day at 9:00, or a date and time picked. It leaves the list's
// groups for the Snoozed group, where its row and its menu offer Unsnooze. The time is kept on the Conversation's
// own row (public.conversations.snoozed_until, app/api/conversation-snooze).
export function ConversationSnoozeDialog({ chat, close, snooze }: { chat: { id: string; title: string }; close: () => void; snooze: (until: string) => Promise<boolean> }) {
 const { t } = useI18n();
 const id = useId();
 const box = useRef<HTMLDialogElement>(null);
 const [now] = useState(() => new Date());
 const [pick, setPick] = useState('');
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 useLayoutEffect(() => { const dialog = box.current; if (dialog && !dialog.open) dialog.showModal(); }, []);
 const presets = snoozePresets(now);
 const presetWords = {
  laterToday: { label: 'conversationSnoozeLaterToday', note: 'conversationSnoozeLaterTodayNote' },
  tomorrow: { label: 'conversationSnoozeTomorrow' },
  nextWeek: { label: 'conversationSnoozeNextWeek', note: 'conversationSnoozeNextWeekNote' },
 } as const;
 const localInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
 const go = async (value: string) => {
  if (busy) return;
  const at = new Date(value);
  if (!Number.isFinite(at.getTime()) || at.getTime() <= now.getTime()) { setError('conversationSnoozeInvalid'); return; }
  setBusy(true); setError('');
  const saved = await snooze(at.toISOString());
  setBusy(false);
  if (saved) box.current?.close();
  else setError('conversationSnoozeFailed');
 };
 const closeDialog = () => box.current?.close();
 return <dialog ref={box} className="gw modal modal--sm cf-dlg sn-dlg" aria-labelledby={`${id}-title`} aria-describedby={`${id}-sub`} onClose={close}>
  <div className="modal__inner">
   <header className="modal__head">
    <div className="modal__titles"><h2 className="modal__title" id={`${id}-title`}>{t('conversationSnoozeTitle')}</h2><p className="modal__sub sn-chat" id={`${id}-sub`} dir="auto">{t('conversationSnoozeSub')}</p></div>
    <button type="button" className="ibtn" aria-label={t('close')} onClick={closeDialog}><ShellIcon name="x"/></button>
   </header>
   <div className="modal__body sn-body">
    <p className="sn-chat-title" dir="auto">{chat.title}</p>
    <div className="sn-presets">
     {presets.map(preset => {
      const words = presetWords[preset.key];
      return <button key={preset.key} type="button" className="sn-preset" {...whileSaving(busy)} onClick={() => void go(preset.at)}>
       <span className="sn-preset__t">{t(words.label)}</span>
       {'note' in words && <span className="sn-preset__note">{t(words.note)}</span>}
      </button>;
     })}
    </div>
    <div className="sn-pick">
     <label className="sn-label" htmlFor={`${id}-at`}>{t('conversationSnoozePick')}</label>
     <div className="sn-pick__row">
      <input id={`${id}-at`} className="set-input sn-input" type="datetime-local" aria-label={t('conversationSnoozeDateTime')}
       min={localInput(now)} value={pick} readOnly={busy} {...whileSaving(busy)}
       onChange={event => { setPick(event.target.value); setError(''); }}
       onKeyDown={event => { if (event.key === 'Enter' && pick) { event.preventDefault(); void go(pick); } }}/>
      <button type="button" className="btn btn--primary" disabled={!pick} {...whileSaving(busy)} onClick={() => void go(pick)}>{t('conversationSnoozeGo')}</button>
     </div>
    </div>
    {error && <p className="set-err" role="alert">{t(error)}</p>}
   </div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" onClick={closeDialog}>{t('conversationSnoozeCancel')}</button>
   </footer>
  </div>
 </dialog>;
}
