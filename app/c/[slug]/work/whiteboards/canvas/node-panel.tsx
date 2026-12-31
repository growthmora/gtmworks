import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { markHolder } from '@/app/holder-mark';
import { CardDescription } from '@/app/card-description';
import { useKeptText } from '@/app/kept-text';
import { toast } from '@/app/toast';
import { directionOf } from '@/lib/bidi';
import { readDraft } from '@/lib/unsent-draft';
import { tickTodo } from '@/lib/card-description.mjs';
import { write } from '@/lib/whiteboards/acts.mjs';
import { linkOf } from '@/lib/whiteboards/clean.mjs';
import type { Thing } from '@/lib/whiteboards/doc.mjs';
import { joinRead } from '@/lib/whiteboards/joins.mjs';
import { longestNote, noteOver } from '@/lib/whiteboards/kinds/topic.mjs';
import { levelOf, levels, missingOf, underPart, type Level } from '@/lib/whiteboards/levels.mjs';
import { counted, describes as words, say } from '../words';
import { AddedBy } from './actions/about';
import { AgreementOf } from './agreement';
import { CameOf, CameUnder } from './came-back';
import { LevelIcon } from './level-mark';
import { Icon } from './line-icon';
import { useBoard, useBoardMap, useMap } from './use-map';
import { workSaid } from './work-mark';

// A node opened beside the map (#5207): where it is, its level and what of it is still missing (#5239), whether it is agreed to (#5241), what came back to it (#5243), its details in Markdown, its link, the work it is joined to, what is under it
// and the Agent that added it. It follows the node chosen on the map and reads what the page holds already: opening one asks
// the server for nothing. Its place and its look are ./node-panel.css's.
export const titleOf = (thing: Thing, root: string) => String(thing.data.title ?? '') || say(thing.id === root ? 'centralTopic' : 'untitledNode');

/** Where a person's unsaved words for a node are kept in their browser. */
const placeOf = (board: string, node: string, field: 'details' | 'link') => `whiteboard:${board}:${node}:${field}`;

export function NodePanel() {
 const map = useBoardMap(); const { person } = useBoard(); const thing = useMap(view => view.opened ? view.state.things.get(view.opened) ?? null : null); const last = useRef<Thing | null>(null);
 useEffect(() => {
  const was = last.current; last.current = thing; if (!was || thing) return;
  const { state } = map.get(); if (!state.things.has(was.id)) toast(say((['details', 'link'] as const).some(field => readDraft(person, placeOf(state.board.id, was.id, field))) ? 'nodeGoneWriting' : 'nodeGone', titleOf(was, state.board.root)), { icon: 'x', inTurn: true });
  // The keyboard was in it: it goes back to the map, and from anywhere else it is not taken.
  if (!document.activeElement || document.activeElement === document.body) map.focus();
 }, [map, person, thing]);
 return <><p className="wb-told" role="status">{thing && <Told key={thing.id} thing={thing} />}</p>{thing && <Panel thing={thing} />}</>;
}
/** Which node is open, said once as it opens and not at every letter of its title. */
function Told({ thing }: { thing: Thing }) { const map = useBoardMap(); const [said] = useState(() => say('nodeOpen', titleOf(thing, map.get().state.board.root))); return said; }

function Panel({ thing }: { thing: Thing }) {
 const map = useBoardMap(); const box = useRef<HTMLElement>(null); const opens = useMap(view => view.opens); const root = useMap(view => view.state.board.root); const edits = useMap(view => view.state.board.edits);
 const kids = useMap(view => view.kids).get(thing.id) ?? []; const things = useMap(view => view.state.things);
 // A phone's head rows give way to the panel while it is open (node-panel.css).
 useLayoutEffect(() => markHolder(box.current, '.app-layout', 'data-covered'), []);
 // The keyboard comes here when a person opens a node, and stays on the map when they go from node to node there.
 useEffect(() => { box.current?.focus({ preventScroll: true }); }, [opens]);
 const over: Thing[] = []; for (let up = thing.parent ? things.get(thing.parent) : undefined; up && !over.includes(up); up = up.parent ? things.get(up.parent) : undefined) over.unshift(up);
 const keys = (event: KeyboardEvent) => { if (event.key !== 'Escape' || event.nativeEvent.isComposing) return; event.stopPropagation(); event.preventDefault(); map.shut(); };
 const title = titleOf(thing, root);
 return <aside ref={box} className="wb-side" tabIndex={-1} aria-labelledby="wb-side-title" onKeyDown={keys}>
  <div className="wb-side__head">
   {over.length > 0 ? <nav aria-label={say('wherePlaced')}><ol>{over.map(one => <li key={one.id}><Go thing={one} root={root} /></li>)}</ol></nav> : <span />}
   <button type="button" className="wb-side__x" aria-label={say('closeNode')} title={say('closeNode')} onClick={() => map.shut()}><Icon><path d="M7 7l10 10M17 7L7 17" /></Icon></button>
  </div>
  <div key={thing.id} className="wb-side__body">
   <h2 id="wb-side-title" className="wb-side__title" dir={directionOf(title, 'ltr')} data-empty={!thing.data.title || undefined}>{title}</h2>
   <LevelOf thing={thing} edits={edits} />
   <Written thing={thing} edits={edits} />
   {thing.parent && <WorkOf thing={thing} edits={edits} />}
   {kids.length > 0 && <section><h3>{counted('underOne', 'underMany', kids.length)}</h3><ul className="wb-side__kids">{kids.map(kid => <li key={kid.id}><Go thing={kid} root={root} /></li>)}</ul></section>}
   {thing.agent && <AddedBy agent={thing.agent} />}
  </div>
 </aside>;
}
/** A way to another node, opened here in place of this one. */
function Go({ thing, root }: { thing: Thing, root: string }) { const map = useBoardMap(); const title = titleOf(thing, root); return <button type="button" className="wb-side__go" title={title} dir={directionOf(title, 'ltr')} onClick={() => map.open(thing.id)}><span>{title}</span></button>; }

/** What the node is for (#5239). Several chosen on the map with it take a level together, and it is said how many they are. */
function LevelOf({ thing, edits }: { thing: Thing, edits: boolean }) {
 const map = useBoardMap(); const own = levelOf(thing.data.level); const picked = useMap(view => view.picked); const things = useMap(view => view.state.things);
 if (!edits) return own && <p className="wb-side__level"><LevelIcon level={own} />{say(`level_${own}`)}</p>;
 const all = picked.has(thing.id) ? [...picked].filter(id => things.get(id)?.kind === 'topic') : [thing.id]; const set = (level: Level | null) => map.level(level, all);
 return <section aria-labelledby="wb-side-level"><h3 id="wb-side-level">{say('level')}</h3>
  <div className="wb-side__levels" role="group" aria-labelledby="wb-side-level">{levels.map(level => <button key={level} type="button" className="btn btn--secondary" aria-pressed={own === level} title={say(`levelFor_${level}`)} onClick={() => set(level)}><LevelIcon level={level} />{say(`level_${level}`)}</button>)}
   <button type="button" className="btn btn--secondary" aria-pressed={!own} onClick={() => set(null)}>{say('levelNone')}</button></div>
  {all.length > 1 && <p className="wb-hint">{say('levelMany', all.length)}</p>}
 </section>;
}

/** What a person is writing over a word of the node: kept in their browser until they are done, so a reload, a lost connection or
 * another node chosen by accident takes nothing. `behind`: somebody else changed it since they began. `busy`: they are at it now,
 * and not only reading over a field that came back with the words kept. */
function useWriting(node: string, field: 'details' | 'link', now: string) {
 const map = useBoardMap(); const { person } = useBoard(); const [place] = useState(() => placeOf(map.get().state.board.id, node, field)); const kept = useKeptText(person, place);
 const [writing, setWriting] = useState(() => kept.restored ? { from: kept.from ?? '', text: kept.text } : null);
 const [busy, setBusy] = useState(false);
 // Not touched yet, the field follows what the node says.
 if (writing && writing.text === writing.from && writing.from !== now) setWriting({ from: now, text: now });
 return {
  text: writing?.text ?? null, busy: Boolean(writing) && busy, at: () => setBusy(true), behind: Boolean(writing && writing.from !== now && writing.text !== now),
  start: () => { setBusy(true); setWriting({ from: now, text: now }); },
  change: (text: string) => { const from = writing?.from ?? now; setWriting({ from, text }); kept.write(text, from); },
  end: () => { setBusy(false); setWriting(null); kept.clear(); },
 };
}

/** The keyboard to what takes the place of the control pressed, in the same part of the panel. */
const focusIn = (from: Element, to: string) => { const part = from.closest('section'); requestAnimationFrame(() => part?.querySelector<HTMLElement>(to)?.focus()); };
/** A node's details and its link, read or written. */
function Written({ thing, edits }: { thing: Thing, edits: boolean }) {
 const map = useBoardMap(); const note = String(thing.data.note ?? ''); const goes = String(thing.data.link ?? '');
 const details = useWriting(thing.id, 'details', note); const link = useWriting(thing.id, 'link', goes);
 const [wrong, setWrong] = useState(false); const noting = edits && (details.busy || link.busy);
 // An Agent leaves the node alone while a person writes in it, and not while they only read it.
 useEffect(() => { if (!noting) return; map.noting(thing.id); return () => map.noting(null); }, [map, noting, thing.id]);
 const over = details.text === null ? 0 : noteOver(details.text); const field = useRef<HTMLTextAreaElement>(null); const caret = useRef<number | null>(null);
 // The parts of its level that are not there (#5239), as the words stand now. One pressed is a heading to write under, and nothing is saved before Done.
 const level = levelOf(thing.data.level); const title = String(thing.data.title ?? ''); const missing = missingOf(level, (edits ? details.text : null) ?? note, title);
 const writePart = (part: string) => { if (!level) return; const { text, at } = underPart(details.text ?? note, level, part, title); caret.current = at; details.change(text); details.at(); };
 useLayoutEffect(() => { const at = caret.current; if (at === null || !field.current) return; caret.current = null; field.current.focus(); field.current.setSelectionRange(at, at); });
 const leave = (of: typeof details) => (at: Element) => { of.end(); setWrong(false); focusIn(at, '[data-pen]'); };
 const saveNote = (at: Element) => { if (over || details.text === null) return; const text = details.text.trim() ? details.text : ''; if (text === note || map.act(write(thing.id, { note: text || null }))) leave(details)(at); };
 const saveLink = (at: Element) => { if (link.text === null) return; const to = link.text.trim() ? linkOf(link.text) : ''; if (to === null) { setWrong(true); return; } if (to === goes || map.act(write(thing.id, { link: to || null }))) leave(link)(at); };
 const keys = (save: (at: Element) => void, cancel: (at: Element) => void, enter = false) => (event: KeyboardEvent) => {
  if (event.nativeEvent.isComposing) return;
  if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); cancel(event.currentTarget); } else if (event.key === 'Enter' && (enter || event.ctrlKey || event.metaKey)) { event.preventDefault(); save(event.currentTarget); }
 };
 const tick = (index: number, text: string, done: boolean) => { const next = tickTodo(note, index, text, done); if (next === null) toast(say('todoChanged'), { icon: 'x' }); else map.act(write(thing.id, { note: next })); };
 const acts = (save: (at: Element) => void, cancel: (at: Element) => void) => <div className="wb-side__acts"><button type="button" className="btn btn--secondary" onClick={event => cancel(event.currentTarget)}>{say('cancel')}</button><button type="button" className="btn btn--primary" onClick={event => save(event.currentTarget)}>{say('done')}</button></div>;
 const changed = (now: string) => <p className="wb-side__behind" role="alert">{say(now ? 'detailsChanged' : 'detailsEmptied')}</p>;
 const pen = (label: string, start: () => void) => <button type="button" className="btn btn--secondary" data-pen onClick={event => { start(); focusIn(event.currentTarget, 'textarea, input'); }}>{label}</button>;
 const change = (from: Element) => { const body = from.closest('.wb-side'); if (details.text === null) details.start(); requestAnimationFrame(() => body?.querySelector<HTMLElement>('textarea')?.focus()); };
 return <>
  <AgreementOf thing={thing} edits={edits} writing={edits && details.text !== null} change={change} />
  {level === 'decision' && <CameUnder thing={thing} />}
  <section aria-labelledby="wb-side-details"><h3 id="wb-side-details">{say('details')}</h3>
   {edits && details.text !== null ? <div className="wb-side__write">
    <textarea ref={field} onFocus={details.at} dir="auto" rows={10} data-pasted="markdown" value={details.text} aria-labelledby="wb-side-details" aria-describedby={over ? 'wb-side-long' : 'wb-side-hint'} aria-invalid={over > 0 || undefined} onChange={event => details.change(event.target.value)} onKeyDown={keys(saveNote, leave(details))} />
    {over > 0 ? <p id="wb-side-long" className="wb-wrong" role="alert">{say(over === 1 ? 'detailsLongOne' : 'detailsLong', over.toLocaleString('en'), longestNote.toLocaleString('en'))}</p> : <p id="wb-side-hint" className="wb-hint">{say('detailsHint')}</p>}
    {details.behind && <>{changed(note)}{note && <div className="wb-side__now"><CardDescription body={note} c={words} /></div>}</>}
    {acts(saveNote, leave(details))}
   </div> : <>
    {note ? <div className="wb-side__details"><CardDescription body={note} c={words} onTick={edits ? tick : undefined} /></div> : !edits && <p className="wb-hint">{say('noDetails')}</p>}
    {edits && pen(say(note ? 'editDetails' : 'addDetails'), details.start)}
   </>}
  </section>
  {missing.length > 0 && <section aria-labelledby="wb-side-missing"><h3 id="wb-side-missing">{say('stillMissing')}</h3>
   <ul className="wb-side__missing">{missing.map(({ part, heading }) => <li key={part}>{edits ? <button type="button" className="btn btn--secondary" aria-label={say('writePart', heading)} onClick={() => writePart(part)}><bdi>{heading}</bdi></button> : <bdi>{heading}</bdi>}</li>)}</ul></section>}
  {(goes || edits) && <section aria-labelledby="wb-side-link"><h3 id="wb-side-link">{say('link')}</h3>
   {edits && link.text !== null ? <div className="wb-side__write">
    <input onFocus={link.at} dir="ltr" inputMode="url" autoComplete="off" spellCheck={false} value={link.text} placeholder={say('linkPlaceholder')} aria-labelledby="wb-side-link" aria-invalid={wrong || undefined} aria-describedby={wrong ? 'wb-side-wrong' : undefined} onChange={event => { link.change(event.target.value); setWrong(false); }} onKeyDown={keys(saveLink, leave(link), true)} />
    {wrong && <p id="wb-side-wrong" className="wb-wrong" role="alert">{say('linkWrong')}</p>}
    {link.behind && <>{changed(goes)}{goes && <p className="wb-side__now" dir="ltr">{goes}</p>}</>}
    {acts(saveLink, leave(link))}
   </div> : <div className="wb-side__link">{goes && <a href={goes} target="_blank" rel="noreferrer noopener" dir="ltr">{goes}</a>}{edits && pen(say(goes ? 'editLink' : 'addLink'), link.start)}</div>}
  </section>}
 </>;
}

/** The Task or the Plan card the node is joined to, as the reader may see it, or the way to make one (#5053). */
function WorkOf({ thing, edits }: { thing: Thing, edits: boolean }) {
 const map = useBoardMap(); const join = thing.data.join as string | undefined; const work = useMap(view => join ? view.works.get(join) : undefined); const may = useMap(view => view.may);
 if (!join && !(edits && (may.task || may.card))) return null;
 const kind = say(join && joinRead(join)?.kind === 'card' ? 'planCard' : 'task'); const make = (is: 'task' | 'card') => map.make({ kind: is, node: thing.id });
 return <section><h3>{say('work')}</h3>
  {join ? <div className="wb-side__work"><p>{work?.state === 'found' && <b dir={directionOf(work.title, 'ltr')}>{work.title}</b>}<span>{workSaid(join, work)}</span></p>
   {work?.state === 'found' && <a className="btn btn--secondary" href={work.href} target="_blank" rel="noreferrer">{say('openWork', kind)}</a>}
   {work?.state === 'unread' && <button type="button" className="btn btn--secondary" onClick={() => map.askWorks()}>{say('tryAgain')}</button>}
   {work?.state === 'found' && work.done && <CameOf join={join} work={work} />}</div>
  : <div className="wb-side__make">{may.task && <button type="button" className="btn btn--secondary" onClick={() => make('task')}>{say('makeTask')}</button>}{may.card && <button type="button" className="btn btn--secondary" onClick={() => make('card')}>{say('makeCard')}</button>}</div>}
 </section>;
}
