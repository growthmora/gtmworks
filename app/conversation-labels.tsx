'use client';
import { readOrder } from '@/lib/read-order';
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { read as readRoute } from '@/lib/together.mjs';
import { useI18n } from '@/lib/i18n-client';
import { noChange, readStore } from '@/lib/hydrated';
import { lookChoices } from '@/lib/agent-look-words.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { markStyle } from './projects';
import { focusBack, useFocusNext, whileSaving } from './while-saving';
import { useBack } from './use-back';
import './conversation-labels.css';
import { onReach } from '@/lib/install-reach';

// A person's own coloured labels on their Conversations (#3908): kept for them alone, per Company, on the server
// (public.conversation_labels and public.conversation_label_marks, app/api/conversation-labels), so their laptop and
// phone show the same. Every label and every mark is the signed-in person's; an Administrator's labels on another
// person's Conversation are the Administrator's. The sidebar's rows, view menu and label dialog read this provider.

export type ConversationLabel = { id: string; name: string; color: string };
type LabelsRead = { labels: ConversationLabel[]; marks: Record<string, string[]> };
// Where the read stands (#4231): a list that could not be read is never told as one with no labels.
type Held = LabelsRead & { state: 'reading' | 'read' | 'failed' };
type ActAnswer = { ok: true } | { ok: false; error: string };
type Place = Held & { act: (body: Record<string, unknown>) => Promise<ActAnswer>; again: () => void };

async function readLabels(company: string, person: string, signal?: AbortSignal): Promise<LabelsRead | null> {
 const answer = await readRoute(`/api/conversation-labels?${new URLSearchParams({ company, person })}`, { signal });
 const data = await answer.json().catch(() => null) as LabelsRead | null;
 return answer.ok && data && Array.isArray(data.labels) ? { labels: data.labels, marks: data.marks && typeof data.marks === 'object' ? data.marks : {} } : null;
}
const empty: Held = { labels: [], marks: {}, state: 'reading' };
const failed = async (): Promise<ActAnswer> => ({ ok: false, error: 'conversationLabelsFailed' });
// What the provider hands down changes only with the Company and person: the read reaches each reader through a store it
// subscribes to, never through a new context value (#3966). The provider sits above every page of a Company, and a context
// value that changes reaches every Suspense boundary under it; one whose content the server still holds in a segment
// waiting for React's reveal (Settings → Your account's note) is then drawn again in the browser beside the server's copy,
// every id of it twice, as projects.tsx and agent-abouts.tsx found before (#3535, #2564).
type LabelsStore = { subscribe: (listener: () => void) => () => void; get: () => Held; act: Place['act']; again: () => void };
const LabelsContext = createContext<LabelsStore | null>(null);
const unread = () => empty;
/** The person's labels and marks for the Company, read through the provider; outside a Shell there are none. */
export function useConversationLabels(): Place {
 const held = useContext(LabelsContext);
 const read = useSyncExternalStore(held?.subscribe ?? noChange, held?.get ?? unread, unread);
 const act = held?.act ?? failed; const again = held?.again ?? nothing;
 return useMemo(() => ({ ...read, act, again }), [read, act, again]);
}
const nothing = () => {};
const colourWord = (colour: string) => `lookColour${colour[0].toUpperCase()}${colour.slice(1)}`;

// Whether the labels, as read after an act whose own answer said nothing, hold what it asked for. A label made is a new one of its name.
function holds(body: Record<string, unknown>, before: LabelsRead, now: LabelsRead) {
 const label = now.labels.find(one => one.id === body.id);
 if (body.act === 'make') return now.labels.some(one => one.name === body.name && one.color === body.color && !before.labels.some(was => was.id === one.id));
 if (body.act === 'rename') return label?.name === body.name;
 if (body.act === 'delete') return !label;
 return !!label && (now.marks[String(body.conversation)] ?? []).includes(label.id) === body.marked;
}

/** Reads the signed-in person's labels and marks once the Shell shows, until they are read, and offers the one act route for every change. */
export function ConversationLabelsProvider({ company, person, children }: { company: string; person: string; children: ReactNode }) {
 const [store] = useState(() => readStore<Held>(empty));
 // The order of the reads and of the changes, whose answer is the labels themselves (lib/read-order.ts).
 const [reads] = useState(readOrder);
 const settle = useCallback((data: LabelsRead) => { store.set({ labels: data.labels, marks: data.marks && typeof data.marks === 'object' ? data.marks : {}, state: 'read' }); }, [store]);
 const again = useRef(nothing);
 const read = useCallback(() => reads.take(signal => readLabels(company, person, signal)), [company, person, reads]);
 useEffect(() => {
  let stopped = false; let timer: ReturnType<typeof setTimeout> | undefined; let failures = 0;
  // Another Company's or person's labels are never shown while this one's are read.
  reads.fence(); store.set(empty);
  // A read that failed is asked again, slower each time, and at once when the install answers again or the person asks.
  const ask = async () => {
   clearTimeout(timer);
   const taken = await read();
   if (stopped || !taken || store.get().state === 'read') return;
   if (taken.answer) { settle(taken.answer); return; }
   store.set({ ...store.get(), state: 'failed' });
   timer = setTimeout(() => void ask(), Math.min(2000 * 2 ** failures++, 60000));
  };
  const now = () => { if (store.get().state === 'read') return; failures = 0; void ask(); };
  again.current = now; const off = onReach(now);
  void ask();
  return () => { stopped = true; reads.fence(); clearTimeout(timer); again.current = nothing; off(); };
 }, [store, read, settle, reads]);
 // A person back at this window sees what they did to their labels on another device: a label made there, or one deleted
 // that would otherwise stay here to be pressed. An act of this window's since the read was asked is the newer word.
 useBack(async () => {
  if (store.get().state !== 'read') return;
  const now = (await read())?.answer;
  if (now) settle(now);
 }, 30_000);
 const act = useCallback(async (body: Record<string, unknown>): Promise<ActAnswer> => {
  const before = store.get();
  const told: { answer: Response | null; data: (LabelsRead & { error?: string }) | null } = { answer: null, data: null };
  // The labels read now, drawn; a newer answer already drawn stands for them.
  const fresh = async () => { const taken = await read(); if (taken?.answer) settle(taken.answer); return taken ? taken.answer : store.get(); };
  const drawn = await reads.change(async () => {
   told.answer = await fetch('/api/conversation-labels', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company, person, ...body }),
   }).catch(() => null);
   told.data = await told.answer?.json().catch(() => null) as typeof told.data;
   if (!told.answer?.ok || !Array.isArray(told.data?.labels)) throw new Error('no labels');
   return told.data;
  }, settle).catch(() => null);
  if (drawn === false) await fresh();
  if (drawn !== null) return { ok: true };
  const { answer, data } = told;
  // An answer lost on the way, or a change saved whose read back failed: the labels say whether it was done, so pressing
  // again never makes a second label of the name.
  if (!answer || answer.ok || answer.status >= 500) {
   const now = await fresh();
   if (!now) { store.set({ ...store.get(), state: 'failed' }); again.current(); return { ok: false, error: 'conversationLabelsUnsure' }; }
   if (before.state === 'read' && holds(body, before, now)) return { ok: true };
  }
  // Refused for a label another device deleted: it goes from this list too, and one asked to be deleted is.
  if (answer?.status === 404) {
   const now = await fresh();
   if (now && body.act === 'delete' && holds(body, before, now)) return { ok: true };
  }
  return { ok: false, error: typeof data?.error === 'string' ? data.error : 'conversationLabelsFailed' };
 }, [company, person, settle, store, read, reads]);
 const value = useMemo<LabelsStore>(() => ({ subscribe: store.subscribe, get: store.get, act, again: () => again.current() }), [store, act]);
 return <LabelsContext.Provider value={value}>{children}</LabelsContext.Provider>;
}

/** The labels dialog: one Conversation's labels, with making, renaming and deleting the person's own labels. */
export function ConversationLabelsDialog({ chat, close }: { chat: { id: string; title: string }; close: () => void }) {
 const { t } = useI18n();
 const { labels, marks, state, act, again } = useConversationLabels();
 const id = useId();
 const box = useRef<HTMLDialogElement>(null);
 const [name, setName] = useState('');
 const [color, setColor] = useState<string>(lookChoices.colour[0]);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [renaming, setRenaming] = useState<string | null>(null);
 const [deleting, setDeleting] = useState<string | null>(null);
 useLayoutEffect(() => { const dialog = box.current; if (dialog && !dialog.open) dialog.showModal(); }, []);
 // A row drawn again as a question, a field or nothing takes the pressed control with it: the keyboard goes to what is drawn instead.
 const newName = useRef<HTMLInputElement>(null); const makeButton = useRef<HTMLButtonElement>(null);
 const focusNext = useFocusNext(); const drawnAt = (part: 'mark' | 'pen' | 'del', label: string) => document.getElementById(`${id}-${part}-${label}`);
 const marked = marks[chat.id] ?? [];
 const run = async (body: Record<string, unknown>) => {
  if (busy) return false;
  setBusy(true); setError('');
  const answer = await act(body);
  setBusy(false);
  if (!answer.ok) { setError(answer.error === 'conversationLabelInvalid' ? 'conversationLabelsInvalid' : answer.error === 'conversationLabelsUnsure' ? answer.error : 'conversationLabelsFailed'); return false; }
  return true;
 };
 const make = async () => {
  const clean = name.replace(/\s+/g, ' ').trim();
  if (!clean) return;
  if (!await run({ act: 'make', name: clean, color })) return;
  // Its button has nothing to make once the name is taken from the field.
  focusBack(newName.current, makeButton.current); setName('');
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
       <RenameLabel label={label} busy={busy} done={async next => { if (!next || next === label.name || await run({ act: 'rename', id: label.id, name: next })) { focusNext(() => drawnAt('pen', label.id)); setRenaming(null); return true; } return false; }}/>
      </li>;
      if (deleting === label.id) return <li key={label.id} className="lb-row lb-row--ask">
       <span className="lb-ask" dir="auto">{t('conversationLabelsDeleteAsk', label.name)}</span>
       <span className="lb-askbtns">
        <button type="button" className="btn btn--secondary" autoFocus {...whileSaving(busy)} onClick={() => { if (busy) return; focusNext(() => drawnAt('del', label.id)); setDeleting(null); }}>{t('cancel')}</button>
        <button type="button" className="btn btn--danger" {...whileSaving(busy)} onClick={() => { const at = labels.indexOf(label), other = (labels[at + 1] ?? labels[at - 1])?.id;
         void run({ act: 'delete', id: label.id }).then(done => { if (!done) return; focusNext(() => (other ? drawnAt('mark', other) : null) ?? newName.current); setDeleting(null); }); }}>{t('conversationLabelsDeleteGo')}</button>
       </span>
      </li>;
      return <li key={label.id} className="lb-row">
       <label className="lb-check">
        <input type="checkbox" id={`${id}-mark-${label.id}`} checked={on} aria-disabled={busy || undefined} onChange={event => void run({ act: 'mark', id: label.id, conversation: chat.id, marked: event.target.checked })}/>
        <span className="lb-mark" style={markStyle(label.color)} aria-hidden="true"/>
        <span className="lb-name" dir="auto">{label.name}</span>
       </label>
       <button type="button" id={`${id}-pen-${label.id}`} className="ibtn lb-act" aria-label={t('conversationLabelsRename', label.name)} title={t('conversationLabelsRename', label.name)}
        onClick={() => { setDeleting(null); setRenaming(label.id); }}><ShellIcon name="pencil"/></button>
       <button type="button" id={`${id}-del-${label.id}`} className="ibtn lb-act lb-del" aria-label={t('conversationLabelsDelete', label.name)} title={t('conversationLabelsDelete', label.name)}
        onClick={() => { setRenaming(null); setDeleting(label.id); }}><ShellIcon name="trash"/></button>
      </li>;
     })}
    </ul> : state === 'read' ? <p className="lb-none">{t('conversationLabelsNone')}</p>
     : state === 'failed' ? <p className="lb-none" role="alert">{t('conversationLabelsUnread')} <button type="button" className="link-btn" onClick={again}>{t('tryAgain')}</button></p>
     : <p className="lb-none">{t('conversationLabelsReading')}</p>}
    <div className="lb-new">
     <label className="set-label" htmlFor={`${id}-new`}>{t('conversationLabelsNew')}</label>
     <input id={`${id}-new`} className="set-input" type="text" dir="auto" maxLength={60} placeholder={t('conversationLabelsName')} value={name} ref={newName} readOnly={busy}
      onChange={event => { setName(event.target.value); setError(''); }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void make(); } }}/>
     <div className="lb-colours">
      <span className="set-label" id={`${id}-colour`}>{t('lookColour')}</span>
      <div className="swatches lb-swatches" role="radiogroup" aria-labelledby={`${id}-colour`}>
       {lookChoices.colour.map(one => <button key={one} type="button" className="swatch" role="radio" aria-checked={color === one}
        aria-label={t(colourWord(one))} title={t(colourWord(one))} style={markStyle(one)} {...whileSaving(busy)}
        onClick={() => setColor(one)}>{color === one && <ShellIcon name="check"/>}</button>)}
      </div>
     </div>
     <button type="button" ref={makeButton} className="btn btn--primary lb-make" {...whileSaving(busy)} disabled={!name.trim()} onClick={() => void make()}>{t('conversationLabelsMake')}</button>
    </div>
    {error && <p className="set-err" role="alert">{t(error)}</p>}
   </div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" onClick={closeDialog}>{t('conversationLabelsDone')}</button>
   </footer>
  </div>
 </dialog>;
}

function RenameLabel({ label, busy, done }: { label: ConversationLabel; busy: boolean; done: (name: string | null) => Promise<boolean> }) {
 const { t } = useI18n();
 const [value, setValue] = useState(label.name);
 // A name that did not save stays in its field, for Enter to save again.
 const ending = useRef(false);
 const end = async (name: string | null) => { if (ending.current) return; ending.current = true; if (!await done(name?.replace(/\s+/g, ' ').trim() || null)) ending.current = false; };
 return <input className="set-input lb-rename" autoFocus readOnly={busy} aria-label={t('conversationLabelsName')} maxLength={60} dir="auto" value={value}
  onChange={event => setValue(event.target.value)} onBlur={() => void end(value)}
  onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void end(value); } else if (event.key === 'Escape') { event.preventDefault(); void end(null); } }}/>;
}
