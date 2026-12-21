'use client';
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { noChange } from '@/lib/hydrated';
import { lookChoices } from '@/lib/agent-look-words.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { markStyle } from './projects';
import './conversation-labels.css';

// A person's own coloured labels on their Conversations (#3908): kept for them alone, per Company, on the server
// (public.conversation_labels and public.conversation_label_marks, app/api/conversation-labels), so their laptop and
// phone show the same. Every label and every mark is the signed-in person's; an Administrator's labels on another
// person's Conversation are the Administrator's. The sidebar's rows, view menu and label dialog read this provider.

export type ConversationLabel = { id: string; name: string; color: string };
type LabelsRead = { labels: ConversationLabel[]; marks: Record<string, string[]> };
type ActAnswer = { ok: true } | { ok: false; error: string };
type Place = { labels: ConversationLabel[]; marks: Record<string, string[]>; act: (body: Record<string, unknown>) => Promise<ActAnswer> };

const empty: LabelsRead = { labels: [], marks: {} };
const failed = async (): Promise<ActAnswer> => ({ ok: false, error: 'conversationLabelsFailed' });
// What the provider hands down changes only with the Company and person: the read reaches each reader through a store it
// subscribes to, never through a new context value (#3966). The provider sits above every page of a Company, and a context
// value that changes reaches every Suspense boundary under it; one whose content the server still holds in a segment
// waiting for React's reveal (Settings → Your account's note) is then drawn again in the browser beside the server's copy,
// every id of it twice, as projects.tsx and agent-abouts.tsx found before (#3535, #2564).
type LabelsStore = { subscribe: (listener: () => void) => () => void; get: () => LabelsRead; act: Place['act'] };
const LabelsContext = createContext<LabelsStore | null>(null);
const unread = () => empty;
/** The person's labels and marks for the Company, read through the provider; outside a Shell there are none. */
export function useConversationLabels(): Place {
 const held = useContext(LabelsContext);
 const read = useSyncExternalStore(held?.subscribe ?? noChange, held?.get ?? unread, unread);
 const act = held?.act ?? failed;
 return useMemo(() => ({ labels: read.labels, marks: read.marks, act }), [read, act]);
}
/** The labels read, held where a reader subscribes to it. */
function readStore() {
 let current = empty; const listeners = new Set<() => void>();
 return { get: () => current, set: (next: LabelsRead) => { current = next; listeners.forEach(listener => listener()); },
  subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; } };
}

const colourWord = (colour: string) => `lookColour${colour[0].toUpperCase()}${colour.slice(1)}`;

/** Reads the signed-in person's labels and marks once the Shell shows, and offers the one act route for every change. */
export function ConversationLabelsProvider({ company, person, children }: { company: string; person: string; children: ReactNode }) {
 const [store] = useState(readStore);
 const settle = useCallback((data: LabelsRead) => store.set({ labels: data.labels, marks: data.marks && typeof data.marks === 'object' ? data.marks : {} }), [store]);
 useEffect(() => {
  let stopped = false;
  // Another Company's or person's labels are never shown while this one's are read.
  store.set(empty);
  const query = new URLSearchParams({ company, person });
  void fetch(`/api/conversation-labels?${query}`, { cache: 'no-store' }).then(async answer => {
   const data = await answer.json().catch(() => null) as LabelsRead | null;
   if (stopped || !answer.ok || !data || !Array.isArray(data.labels)) return;
   settle(data);
  }).catch(() => {});
  return () => { stopped = true; };
 }, [company, person, store, settle]);
 const act = useCallback(async (body: Record<string, unknown>): Promise<ActAnswer> => {
  const answer = await fetch('/api/conversation-labels', {
   method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company, person, ...body }),
  }).catch(() => null);
  const data = await answer?.json().catch(() => null) as (LabelsRead & { error?: string }) | null;
  if (!answer?.ok || !data || !Array.isArray(data.labels)) return { ok: false, error: typeof data?.error === 'string' ? data.error : 'conversationLabelsFailed' };
  settle(data);
  return { ok: true };
 }, [company, person, settle]);
 const value = useMemo<LabelsStore>(() => ({ subscribe: store.subscribe, get: store.get, act }), [store, act]);
 return <LabelsContext.Provider value={value}>{children}</LabelsContext.Provider>;
}

/** The labels dialog: one Conversation's labels, with making, renaming and deleting the person's own labels. */
export function ConversationLabelsDialog({ chat, close }: { chat: { id: string; title: string }; close: () => void }) {
 const { t } = useI18n();
 const { labels, marks, act } = useConversationLabels();
 const id = useId();
 const box = useRef<HTMLDialogElement>(null);
 const [name, setName] = useState('');
 const [color, setColor] = useState<string>(lookChoices.colour[0]);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [renaming, setRenaming] = useState<string | null>(null);
 const [deleting, setDeleting] = useState<string | null>(null);
 useLayoutEffect(() => { const dialog = box.current; if (dialog && !dialog.open) dialog.showModal(); }, []);
 const marked = marks[chat.id] ?? [];
 const run = async (body: Record<string, unknown>) => {
  if (busy) return false;
  setBusy(true); setError('');
  const answer = await act(body);
  setBusy(false);
  if (!answer.ok) { setError(answer.error === 'conversationLabelInvalid' ? 'conversationLabelsInvalid' : 'conversationLabelsFailed'); return false; }
  return true;
 };
 const make = async () => {
  const clean = name.replace(/\s+/g, ' ').trim();
  if (!clean) return;
  if (await run({ act: 'make', name: clean, color })) setName('');
 };
 const closeDialog = () => box.current?.close();
 return <dialog ref={box} className="gw modal modal--sm cf-dlg lb-dlg" aria-labelledby={`${id}-title`} onClose={close}>
  <div className="modal__inner">
   <header className="modal__head">
    <div className="modal__titles"><h2 className="modal__title" id={`${id}-title`}>{t('labels')}</h2><p className="modal__sub lb-chat" dir="auto">{chat.title}</p></div>
    <button type="button" className="ibtn" aria-label={t('close')} onClick={closeDialog}><ShellIcon name="x"/></button>
   </header>
   <div className="modal__body lb-body">
    {labels.length ? <ul className="lb-list" aria-label={t('labels')}>
     {labels.map(label => {
      const on = marked.includes(label.id);
      if (renaming === label.id) return <li key={label.id} className="lb-row lb-row--rename">
       <span className="lb-mark" style={markStyle(label.color)} aria-hidden="true"/>
       <RenameLabel label={label} done={async next => { setRenaming(null); if (next && next !== label.name) await run({ act: 'rename', id: label.id, name: next }); }}/>
      </li>;
      if (deleting === label.id) return <li key={label.id} className="lb-row lb-row--ask">
       <span className="lb-ask" dir="auto">{t('conversationLabelsDeleteAsk', label.name)}</span>
       <span className="lb-askbtns">
        <button type="button" className="btn btn--secondary" disabled={busy} onClick={() => setDeleting(null)}>{t('cancel')}</button>
        <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void run({ act: 'delete', id: label.id }).then(done => { if (done) setDeleting(null); })}>{t('conversationLabelsDeleteGo')}</button>
       </span>
      </li>;
      return <li key={label.id} className="lb-row">
       <label className="lb-check">
        <input type="checkbox" checked={on} disabled={busy} onChange={event => void run({ act: 'mark', id: label.id, conversation: chat.id, marked: event.target.checked })}/>
        <span className="lb-mark" style={markStyle(label.color)} aria-hidden="true"/>
        <span className="lb-name" dir="auto">{label.name}</span>
       </label>
       <button type="button" className="ibtn lb-act" aria-label={t('conversationLabelsRename', label.name)} title={t('conversationLabelsRename', label.name)}
        onClick={() => { setDeleting(null); setRenaming(label.id); }}><ShellIcon name="pencil"/></button>
       <button type="button" className="ibtn lb-act lb-del" aria-label={t('conversationLabelsDelete', label.name)} title={t('conversationLabelsDelete', label.name)}
        onClick={() => { setRenaming(null); setDeleting(label.id); }}><ShellIcon name="trash"/></button>
      </li>;
     })}
    </ul> : <p className="lb-none">{t('conversationLabelsNone')}</p>}
    <div className="lb-new">
     <label className="set-label" htmlFor={`${id}-new`}>{t('conversationLabelsNew')}</label>
     <input id={`${id}-new`} className="set-input" type="text" dir="auto" maxLength={60} placeholder={t('conversationLabelsName')} value={name} disabled={busy}
      onChange={event => { setName(event.target.value); setError(''); }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void make(); } }}/>
     <div className="lb-colours">
      <span className="set-label" id={`${id}-colour`}>{t('lookColour')}</span>
      <div className="swatches lb-swatches" role="radiogroup" aria-labelledby={`${id}-colour`}>
       {lookChoices.colour.map(one => <button key={one} type="button" className="swatch" role="radio" aria-checked={color === one}
        aria-label={t(colourWord(one))} title={t(colourWord(one))} style={markStyle(one)} disabled={busy}
        onClick={() => setColor(one)}>{color === one && <ShellIcon name="check"/>}</button>)}
      </div>
     </div>
     <button type="button" className="btn btn--primary lb-make" disabled={busy || !name.trim()} onClick={() => void make()}>{t('conversationLabelsMake')}</button>
    </div>
    {error && <p className="set-err" role="alert">{t(error)}</p>}
   </div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" onClick={closeDialog}>{t('conversationLabelsDone')}</button>
   </footer>
  </div>
 </dialog>;
}

function RenameLabel({ label, done }: { label: ConversationLabel; done: (name: string | null) => void }) {
 const { t } = useI18n();
 const [value, setValue] = useState(label.name);
 const ended = useRef(false);
 const end = (name: string | null) => { if (ended.current) return; ended.current = true; done(name?.replace(/\s+/g, ' ').trim() || null); };
 return <input className="set-input lb-rename" autoFocus aria-label={t('conversationLabelsName')} maxLength={60} dir="auto" value={value}
  onChange={event => setValue(event.target.value)} onBlur={() => end(value)}
  onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); end(value); } else if (event.key === 'Escape') { event.preventDefault(); end(null); } }}/>;
}
