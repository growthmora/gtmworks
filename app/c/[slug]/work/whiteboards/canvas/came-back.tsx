import { useEffect, useRef, useState } from 'react';
import { useZone } from '@/app/agent-made';
import { CardDescription } from '@/app/card-description';
import { dateFormatter } from '@/lib/activity-log.mjs';
import { directionOf } from '@/lib/bidi';
import { locale } from '@/lib/i18n.mjs';
import { unreadUnder, workUnder } from '@/lib/whiteboards/came-back.mjs';
import { inOrder, type Thing } from '@/lib/whiteboards/doc.mjs';
import { cutAt, describes, say } from '../words';
import { cameSaid, standingOf, type Back } from './standing';
import type { View } from './store';
import { loose0, type Work } from './store-loose';
import { useBoardMap, useMap } from './use-map';
import { workSaid } from './work-mark';

// What came back when work was done (#5243, ADR 0096): on the node that is joined to it, and on the Decision it stands under, which then needs
// a look. It is what the page read of the work a moment ago (./use-works.ts) and is kept nowhere.
/** How many of each a Decision shows before the rest is asked for. */
const few = 5;
function useWhen() { const zone = useZone(); return (at: number) => dateFormatter(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: zone }).format(new Date(at)); }
/** The first lines of what came back, which say what it is; the rest is on its own node. */
function firstLines(words: string) { const lines = words.split('\n').filter(line => line.trim()); const some = [...lines.slice(0, 3).join('\n')]; return some.length > 240 || lines.length > 3 ? `${some.slice(0, 240).join('').trimEnd()}…` : some.join(''); }
function Again() { const map = useBoardMap(); return <button type="button" className="btn btn--secondary" onClick={() => map.askWorks()}>{say('tryAgain')}</button>; }

/** On the node of a finished Task or Plan card: who completed it and when, and what came of the Task. */
export function CameOf({ join, work }: { join: string, work: Extract<Work, { state: 'found' }> }) {
 const when = useWhen(); const { at, by, came } = work;
 return <div className="wb-came__of">
  {at !== undefined && <p>{by ? cutAt('completedBy').map((part, index) => index % 2 ? <bdi key={index}>{part === '0' ? by.name : when(at)}</bdi> : part) : say('completedOn', when(at))}</p>}
  {join.startsWith('task:') && <><h4>{say('cameBack')}</h4>
   {!came ? <><p>{say('cameUnread')}</p><Again /></> : came.words ? <div className="wb-side__details"><CardDescription body={came.more ? `${came.words}…` : came.words} c={describes} /></div> : <p>{say('cameNothing')}</p>}
   {came?.more && <a className="btn btn--secondary" href={work.href} target="_blank" rel="noreferrer">{say('cameRest')}</a>}</>}
 </div>;
}

/** On a Decision: the finished work anywhere under it, the latest first, then what is still going with its status. */
export function CameUnder({ thing }: { thing: Thing }) {
 const map = useBoardMap(); const state = useMap(view => view.state); const kids = useMap(view => view.kids); const works = useMap(view => view.works); const today = useMap(view => view.today); const [all, setAll] = useState(false); const box = useRef<HTMLElement>(null);
 const { back, going } = workUnder(state, kids, thing.id, works); if (!back.length && !going.length) return null;
 const fresh = new Set(standingOf({ state, works, today }, thing)?.back.map(one => one.join)); const more = back.length > few || going.length > few; const unread = [...back, ...going].some(one => one.work?.state === 'unread');
 const go = (node: string, title: string) => node === thing.id ? <b dir={directionOf(title, 'ltr')}>{title}</b> : <button type="button" className="wb-side__go" title={title} dir={directionOf(title, 'ltr')} onClick={() => map.open(node)}><span>{title}</span></button>;
 const named = (node: string, work: Work | undefined) => work?.state === 'found' && work.title || String(state.things.get(node)?.data.title ?? '') || say('untitledNode');
 return <section ref={box} className="wb-came" aria-labelledby="wb-side-came"><h3 id="wb-side-came" tabIndex={-1}>{say('cameBack')}</h3>
  {back.length ? <ul>{back.slice(0, all ? undefined : few).map(one => <li key={one.join}>{go(one.node, named(one.node, one.work))}<Came one={one} fresh={fresh.has(one.join)} /></li>)}</ul> : <p>{say('cameNone')}</p>}
  {going.length > 0 && <><h4>{say('stillGoing')}</h4><ul>{going.slice(0, all ? undefined : few).map(({ node, join, work }) => <li key={join}>{go(node, named(node, work))}<p>{workSaid(join, work)}</p></li>)}</ul></>}
  {more && !all && <button type="button" className="btn btn--secondary" onClick={() => { setAll(true); box.current?.querySelector('h3')?.focus({ preventScroll: true }); }}>{say('cameAll', back.length + going.length)}</button>}
  {unread && <Again />}
 </section>;
}
/** Who did it and when, whether it came back since the Decision was last agreed to, and its first lines. */
function Came({ one: { work, at, kind }, fresh }: { one: Back, fresh: boolean }) {
 const when = useWhen(); const by = work.state === 'found' ? work.by ?? work.who[0] : undefined; const came = work.state === 'found' ? work.came : undefined;
 return <><p>{fresh && <b className="wb-came__new">{say('cameNew')}</b>}{by && <bdi>{by.name}</bdi>}{at !== null && <time dateTime={new Date(at).toISOString()}>{when(at)}</time>}</p>
  {work.state === 'closed' ? <p>{say('cameClosed')}</p> : work.state === 'unread' || kind === 'task' && !came ? <p>{say('cameUnread')}</p> : came && (came.words ? <div className="wb-came__words"><CardDescription body={firstLines(came.words)} c={describes} /></div> : <p>{say('cameNothing')}</p>)}</>;
}

/** The board says so when work under one of its Decisions could not be read, for then what came back is not known. */
export function CameUnread() {
 const unread = useMap(view => unreadUnder(view.state, view.works).size > 0);
 return <div className="wb-bar wb-unread" role="status" hidden={!unread}>{unread && <><span>{say('cameUnread')}</span><Again /></>}</div>;
}

/** What needs a look now, and the work that came back to it. */
function looksOf(view: View) {
 return inOrder(view.kids, view.state.board.root).flatMap(id => { const thing = view.state.things.get(id); const now = thing && standingOf(view, thing); if (!thing || now?.state !== 'look' || !now.mark) return [];
  return [{ id, joins: now.back.map(one => one.join), title: String(thing.data.title ?? '') || say('untitledNode'), why: now.back.length ? cameSaid(now.back) : say('cameDay') }]; });
}
/** What begins to need a look while the page is open is said once (#5243): not what did when it was opened, nor what is only known now because its work could not be read before. */
export function NowLooks() {
 const map = useBoardMap(); const [words, setWords] = useState('');
 useEffect(() => {
  let last: { state: View['state'], works: View['works'], today: string } | null = null; let before: { looks: Set<string>, works: View['works'] } | null = null;
  const look = () => {
   const view = map.get(); const { state, works, today } = view; if (last?.state === state && last.works === works && last.today === today) return; last = { state, works, today };
   // Nothing was read yet: what stands now is not known.
   if (!today || works === loose0.works && [...state.things.values()].some(thing => thing.data.join)) return;
   const was = before; const looks = looksOf(view); before = { looks: new Set(looks.map(one => one.id)), works }; if (!was) return;
   const begun = looks.filter(({ id, joins }) => !was.looks.has(id) && !(joins.length && joins.every(join => was.works.get(join)?.state === 'unread')));
   // Said again when it begins again, so the words go when it stopped needing one.
   if (begun.length) setWords(begun.map(({ title, why }) => say('cameNow', `\u2068${title}\u2069`, why)).join(' ')); else if ([...was.looks].some(id => !before?.looks.has(id))) setWords('');
  };
  look(); return map.subscribe(look);
 }, [map]);
 return <p className="wb-told" role="status">{words}</p>;
}
