import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { useKeptText } from '@/app/kept-text';
import { useReads } from '@/app/settled';
import { useI18n } from '@/lib/i18n-client';
import { saveKey } from '@/lib/save-key';
import '@/app/new-card.css';
import { say } from '../words';
import { TryAgain } from '@/app/try-again';

type Place = { id: string, name: string, lists: { id: string, name: string }[] };
/** A new Plan card made of a node (#5053): its board and list, its name and its description. The Plan board makes a card by its
 * name alone, in place, so this is the one form that fills in more. One request key, kept before it is sent and
 * until an answer says the card was made, so it is made once whatever becomes of the answer, the window or the page (addons/plan-board/store/whiteboards.mjs). */
export function NewPlanCard({ slug, person, start, close, made }: { slug: string, person: string, start: { title: string, description: string, place: string }, close: () => void, made: (id: string) => void }) {
 const { t } = useI18n(); const box = useRef<HTMLDialogElement>(null); const field = useRef<HTMLInputElement>(null); const id = useId(); const api = `/c/${slug}/plan/addon/api/whiteboards`;
 const lost = useKeptText(person, `new-plan-card:${start.place}:key`); const [own] = useState(() => crypto.randomUUID()); const last = useKeptText(person, `new-plan-card:${slug}:list`);
 const [reads] = useReads(); const [places, setPlaces] = useState<Place[] | 'failed' | null>(null); const [tries, setTries] = useState(0); const [board, setBoard] = useState(''); const [list, setList] = useState('');
 const [name, setName] = useState(start.title); const [description, setDescription] = useState(start.description); const [failed, setFailed] = useState(''); const [missing, setMissing] = useState(false); const [saving, setSaving] = useState(false);
 useLayoutEffect(() => { const dialog = box.current; if (dialog && !dialog.open) dialog.showModal(); field.current?.focus(); }, []);
 useEffect(() => reads.ask(signal => fetch(`${api}/places`, { cache: 'no-store', signal }).then(async response => response.ok ? (await response.json() as { boards: Place[] }).boards : null), setPlaces, { failed: () => setPlaces('failed') }), [api, reads, tries]);
 // Where the last card went, or the first board and its first list.
 const all = Array.isArray(places) ? places : []; const on = all.find(one => one.id === board) ?? all.find(one => one.lists.some(each => each.id === last.text)) ?? all[0]; const into = on?.lists.find(one => one.id === list) ?? on?.lists.find(one => one.id === last.text) ?? on?.lists[0];
 const save = async () => {
  if (saving || !into) return; if (!name.trim()) { setMissing(true); field.current?.focus(); return; }
  const request = lost.text || own; lost.write(request); setSaving(true); setFailed('');
  const answer = await fetch(`${api}/cards`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ request, list: into.id, name: name.trim(), description }) }).catch(() => null);
  const sent = await answer?.json().catch(() => null) as { id?: string } | null | undefined;
  if (answer?.ok && sent?.id) { lost.clear(); last.write(into.id); made(sent.id); box.current?.close(); return; }
  setSaving(false); setFailed(say('cardNotMade'));
 };
 return <dialog ref={box} className="gw modal modal--sm modal--fit nc-dlg" aria-labelledby={`${id}-title`} onClose={close}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id={`${id}-title`}>{say('newCardTitle')}</h2></div><button type="button" className="circle-btn" aria-label={t('close')} title={t('close')} onClick={() => box.current?.close()}><ShellIcon name="x" /></button></header>
   <div className="modal__body"><div className="nc-form">
    <div className="nc-field"><label className="nc-label" htmlFor={`${id}-name`}>{say('cardName')}</label><input ref={field} type="text" className="set-input nc-title" id={`${id}-name`} dir="auto" autoComplete="off" aria-required="true" aria-invalid={missing || undefined} maxLength={16384} value={name} onChange={event => { setName(event.target.value); setMissing(false); }} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void save(); } }} /></div>
    <div className="nc-field"><label className="nc-label" htmlFor={`${id}-text`}>{say('cardDescription')}</label><textarea className="set-input set-textarea nc-desc" data-pasted="markdown" id={`${id}-text`} dir="auto" rows={5} maxLength={16384} value={description} onChange={event => setDescription(event.target.value)} onKeyDown={event => saveKey(event, () => { if (!saving && into) void save(); })} /></div>
    {on && <><div className="nc-field"><label className="nc-label" htmlFor={`${id}-board`}>{say('cardBoard')}</label><select className="set-input" id={`${id}-board`} value={on.id} onChange={event => { setBoard(event.target.value); setList(''); }}>{all.map(one => <option key={one.id} value={one.id}>{one.name}</option>)}</select></div>
     <div className="nc-field"><label className="nc-label" htmlFor={`${id}-list`}>{say('cardList')}</label><select className="set-input" id={`${id}-list`} value={into?.id ?? ''} disabled={!on.lists.length} onChange={event => setList(event.target.value)}>{on.lists.map(one => <option key={one.id} value={one.id}>{one.name}</option>)}</select></div></>}
    {places === 'failed' && <p className="set-err" role="alert"><span>{say('cardBoardsFailed')}</span> <TryAgain words={say('tryAgain')} again={() => setTries(count => count + 1)} /></p>}{Array.isArray(places) && !on && <p className="set-err">{say('cardNoBoard')}</p>}{on && !into && <p className="set-err">{say('cardNoList')}</p>}
    {failed && <p className="set-err" role="alert">{failed}</p>}
   </div></div>
   <footer className="modal__foot modal__foot--end"><button type="button" className="btn btn--secondary" onClick={() => box.current?.close()}>{say('cancel')}</button><button type="button" className="btn btn--primary" disabled={saving || !into} onClick={() => void save()}>{say(saving ? 'creating' : 'create')}</button></footer>
  </div>
 </dialog>;
}
