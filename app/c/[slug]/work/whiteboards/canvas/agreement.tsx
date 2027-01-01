import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useZone } from '@/app/agent-made';
import { CardDescription } from '@/app/card-description';
import { useReads } from '@/app/settled';
import { dateFormatter } from '@/lib/activity-log.mjs';
import { directionOf } from '@/lib/bidi';
import { locale } from '@/lib/i18n.mjs';
import type { Mark } from '@/lib/whiteboards/agreement.mjs';
import { branchOf, type Thing } from '@/lib/whiteboards/doc.mjs';
import { levelOf } from '@/lib/whiteboards/levels.mjs';
import { counted, cutAt, describes, say, type Say } from '../words';
import { mark, own, ownersOf, type Said } from './agree';
import { cameSaid, standingOf } from './standing';
import { useBoardMap, useMap } from './use-map';
import type { View } from './store';
import { TryAgain } from '@/app/try-again';

// Whether a Goal, a Strategy or a Decision is agreed to, in the panel (#5241, ADR 0095): its state, why it needs a look, who said so and when, its owner
// and the day it is looked at again, what a person may answer, and every earlier time with the words as they were.
type Key = Parameters<Say>[0];
const saidBy = { agreed: 'agreedBy', kept: 'keptBy', stopped: 'stoppedBy' } as const;
/** A calendar day, which is the same one wherever it is read. */
const dayText = (day: string) => dateFormatter(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
/** A sentence with a person's name and a day in it, the name in its own direction. */
function Who({ words, name, day }: { words: Key, name: string, day: string }) { return <>{cutAt(words).map((part, at) => at % 2 ? <bdi key={at}>{part === '0' ? name : day}</bdi> : part)}</>; }

export function AgreementOf({ thing, edits, writing, change }: { thing: Thing, edits: boolean, /** Its details are being written: nobody agrees to words that are half there. */ writing: boolean, change: (from: Element) => void }) {
 const map = useBoardMap(); const zone = useZone(); const today = useMap(view => view.today); const works = useMap(view => view.works); const board = useMap(view => view.state); const { people } = board.board; const box = useRef<HTMLElement>(null);
 const [busy, setBusy] = useState(false); const [stopping, setStopping] = useState(false); const [reading, setReading] = useState(false); const [earlier, setEarlier] = useState(false);
 const now = standingOf({ state: board, works, today }, thing); if (!now) return null;
 const { state, mark: last, changed, day, back } = now; const all = thing.marks ?? [];
 const name = (id: string | undefined) => id && people?.[id]?.name || say('aPerson'); const when = (at: string) => dateFormatter(locale, { dateStyle: 'medium', timeZone: zone }).format(new Date(at));
 // What was pressed goes with the answer, so the keyboard goes to what is said now.
 const answer = async (what: Said, why?: string) => { if (busy) return; setBusy(true); const done = await mark(map, thing, what, why); setBusy(false); if (done) { setStopping(false); setReading(false); requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('[data-state]')?.focus()); } };
 return <section ref={box} className="wb-agree" aria-labelledby="wb-side-agreement"><h3 id="wb-side-agreement">{say('agreement')}</h3>
  <div className="wb-agree__now" data-state={state} tabIndex={-1}><b>{say(`state_${state}`)}</b>
   {!last && <span>{say('nobodyAgreed')}</span>}
   {last && <span>{changed ? say('agreedChanged') : null} <Who words={changed ? 'agreedBy' : saidBy[last.how]} name={name(last.by)} day={when(last.at)} /></span>}
   {back.length > 0 && <span>{cameSaid(back)}</span>}
   {day && last?.look && <span>{say('dayCame', dayText(last.look))}</span>}
   {state === 'stopped' && last?.why && <span dir={directionOf(last.why, 'ltr')}>{last.why}</span>}
  </div>
  {state === 'stopped' && <OpenWork thing={thing} />}
  {changed && last && <><button type="button" className="btn btn--secondary" aria-expanded={reading} onClick={() => setReading(!reading)}>{say(reading ? 'hideAgreed' : 'readAgreed')}</button>{reading && <WordsOf mark={last} />}</>}
  {last && last.how !== 'stopped' && <Owned key={last.id} thing={thing} mark={last} name={last.owner && people?.[last.owner]?.here ? people[last.owner].name : null} edits={edits} />}
  {edits && writing && <p className="wb-agree__work">{say('writingFirst')}</p>}
  {edits && !writing && (stopping ? <Stopping busy={busy} done={why => void answer('stop', why)} cancel={() => { setStopping(false); requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('.wb-agree__acts button:last-child')?.focus()); }} />
   : <div className="wb-agree__acts">
    {state === 'look' && <><Press words="keepIt" busy={busy} first run={() => void answer('keep')} /><Press words="changeIt" busy={busy} run={change} /></>}
    {(state === 'proposed' || state === 'stopped') && <Press words="agree" busy={busy} first={state === 'proposed'} run={() => void answer('agree')} />}
    {state !== 'stopped' && <Press words={state === 'proposed' ? 'notThis' : 'stopIt'} busy={busy} run={() => setStopping(true)} />}
   </div>)}
  {all.length > 0 && <><button type="button" className="btn btn--secondary" aria-expanded={earlier} onClick={() => setEarlier(!earlier)}>{say('earlier', all.length)}</button>
   {earlier && <ol className="wb-agree__all">{all.map(one => <li key={one.id}><p><Who words={saidBy[one.how]} name={name(one.by)} day={when(one.at)} /></p>{one.why && <p dir={directionOf(one.why, 'ltr')}>{one.why}</p>}<WordsOf mark={one} /></li>)}</ol>}</>}
 </section>;
}

function Press({ words, busy, first = false, run }: { words: Key, busy: boolean, first?: boolean, run: (at: Element) => void }) {
 return <button type="button" className={`btn btn--${first ? 'primary' : 'secondary'}`} aria-disabled={busy || undefined} onClick={event => { if (!busy) run(event.currentTarget); }}>{say(words)}</button>;
}

/** The words as they were when somebody agreed to them, drawn as the node's own are. */
function WordsOf({ mark: { title, note, level } }: { mark: Mark }) {
 const of = levelOf(level); return <div className="wb-side__now wb-agree__words"><p dir={directionOf(title, 'ltr')}>{of && <span>{say(`level_${of}`)}</span>} <b><bdi>{title || say('untitledNode')}</bdi></b></p>{note && <CardDescription body={note} c={describes} />}</div>;
}

/** Whether a node's work is still open; null when what it is joined to could not be read, or not by this person. */
const isOpen = (thing: Thing, works: View['works']) => { const join = thing.data.join as string | undefined; if (!join) return true; const work = works.get(join); return work?.state === 'found' ? !work.done : work?.state === 'gone' ? false : null; };
/** The work under what was stopped, which goes on: how much of it is still open. */
function OpenWork({ thing }: { thing: Thing }) {
 const kids = useMap(view => view.kids); const things = useMap(view => view.state.things); const works = useMap(view => view.works);
 const work = branchOf(kids, thing.id).slice(1).flatMap(id => { const one = things.get(id); return one && (one.data.level === 'work' || one.data.join) ? [one] : []; }); const states = work.map(one => isOpen(one, works)); const open = states.filter(Boolean).length;
 return work.length > 0 && <p className="wb-agree__work">{states.includes(null) ? counted('openWorkUnknownOne', 'openWorkUnknownMany', work.length) : open ? counted('openWorkOne', 'openWorkMany', open) : say('openWorkNone')}</p>;
}

/** One line of why, which may be left empty. */
function Stopping({ busy, done, cancel }: { busy: boolean, done: (why: string) => void, cancel: () => void }) {
 const id = useId(); const field = useRef<HTMLInputElement>(null); const [why, setWhy] = useState(''); useEffect(() => { field.current?.focus(); }, []);
 const keys = (event: KeyboardEvent) => { if (event.nativeEvent.isComposing) return; if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); cancel(); } else if (event.key === 'Enter') { event.preventDefault(); done(why); } };
 return <div className="wb-side__write"><label htmlFor={id}>{say('whyStop')}</label>
  <input ref={field} id={id} dir="auto" autoComplete="off" maxLength={500} value={why} onChange={event => setWhy(event.target.value)} onKeyDown={keys} />
  <div className="wb-side__acts"><button type="button" className="btn btn--secondary" onClick={cancel}>{say('cancel')}</button><button type="button" className="btn btn--primary" aria-disabled={busy || undefined} onClick={() => { if (!busy) done(why); }}>{say('stopIt')}</button></div>
 </div>;
}

/** Ten years on: as far as the database keeps a day. */
const farthest = (today: string) => new Date(Date.parse(`${today || new Date().toISOString().slice(0, 10)}T00:00:00Z`) + 3650 * 86400000).toISOString().slice(0, 10);
/** Who owns what was agreed to, and the day it is looked at again: read, and changed together. */
function Owned({ thing, mark: { owner = '', look = '' }, name, edits }: { thing: Thing, mark: Mark, name: string | null, edits: boolean }) {
 const map = useBoardMap(); const id = useId(); const box = useRef<HTMLDivElement>(null); const today = useMap(view => view.today);
 const [to, setTo] = useState<{ owner: string, look: string, /** As they were when the form opened, so what another changed since is not changed back. */ was: { owner: string, look: string } } | null>(null); const dayField = useRef<HTMLInputElement>(null); const [people, setPeople] = useState<{ id: string, name: string }[] | null>(null); const [failed, setFailed] = useState(false); const [reads] = useReads(); const [busy, setBusy] = useState(false);
 // The keyboard goes into the form as it opens and back to its button once it has closed, which a save does when its answer lands.
 const writes = to !== null; const wrote = useRef(false); useEffect(() => { if (wrote.current === writes) return; wrote.current = writes; box.current?.querySelector<HTMLElement>(writes ? 'select' : 'button')?.focus(); }, [writes]);
 const leave = () => setTo(null);
 // Read again on a press of "Try again", the line standing until the answer.
 const readOwners = () => { reads.ask(() => ownersOf(map), found => { setPeople(found); setFailed(false); }, { failed: () => setFailed(true) }); };
 const begin = () => { const was = { owner: name === null ? '' : owner, look }; setTo({ ...was, was }); setFailed(false); readOwners(); };
 const save = async () => {
  if (busy || !to || !dayField.current?.reportValidity()) return; const next = { ...to.owner !== to.was.owner ? { owner: to.owner } : {}, ...to.look !== to.was.look ? { look: to.look } : {} };
  if (!Object.keys(next).length) { leave(); return; }
  setBusy(true); const done = await own(map, thing, next); setBusy(false); if (done) leave();
 };
 if (!to) return <div ref={box} className="wb-agree__owned"><dl><div><dt>{say('owner')}</dt><dd>{name === null ? say('noOwner') : <bdi>{name}</bdi>}</dd></div>{look && <div><dt>{say('lookAgain')}</dt><dd><time dateTime={look}>{dayText(look)}</time></dd></div>}</dl>
  {edits && <button type="button" className="btn btn--secondary" onClick={begin}>{say('changeOwned')}</button>}</div>;
 const known = people ?? (name === null ? [] : [{ id: owner, name }]);
 return <div ref={box} className="wb-side__write" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); leave(); } }}>
  <label htmlFor={`${id}o`}>{say('owner')}</label><select id={`${id}o`} value={to.owner} aria-busy={!people && !failed} onChange={event => setTo({ ...to, owner: event.target.value })}>{!to.owner && <option value="">{say('noOwner')}</option>}{known.map(one => <option key={one.id} value={one.id}>{one.name}</option>)}</select>
  {failed && <p className="wb-wrong" role="alert"><span>{say('ownersFailed')}</span> <TryAgain words={say('tryAgain')} again={readOwners} /></p>}
  <label htmlFor={`${id}d`}>{say('lookAgain')}</label><input id={`${id}d`} ref={dayField} type="date" required min={to.was.look < today ? to.was.look : today} max={farthest(today)} value={to.look} onChange={event => setTo({ ...to, look: event.target.value })} />
  <div className="wb-side__acts"><button type="button" className="btn btn--secondary" onClick={leave}>{say('cancel')}</button><button type="button" className="btn btn--primary" aria-disabled={busy || undefined} onClick={() => void save()}>{say('done')}</button></div>
 </div>;
}
