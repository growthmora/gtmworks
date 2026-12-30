import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { CardDescription } from '@/app/card-description';
import { toast } from '@/app/toast';
import { directionOf } from '@/lib/bidi';
import { lineDirection } from '@/lib/card-description.mjs';
import type { Thing } from '@/lib/whiteboards/doc.mjs';
import { levelOf, summaryOf } from '@/lib/whiteboards/levels.mjs';
import { nearest, pageOf, partWritten, titlesOf, walkOf, type Page, type Told } from '@/lib/whiteboards/walk.mjs';
import { counted, describes, say, type Say } from '../words';
import { Icon } from './line-icon';
import { titleOf } from './node-panel';
import { cameSaid, standingOf } from './standing';
import { useBoardMap, useMap } from './use-map';
import { statusOf, workSaid } from './work-mark';

// The board walked through (#5244): a page for the Goal and one for each Strategy, for a person who did not build it. Which pages there are and
// what is on each is lib/whiteboards/walk.mjs's; it reads what the page holds already, so opening it asks the server for nothing, and what
// changes on the board while it is open changes here. Nothing is written from it. Its look is ./walk.css's.
type Key = Parameters<Say>[0];
/** The interface's own words, in their own direction on a page that is read from right to left. */
function Words({ children }: { children: ReactNode }) { return <bdi dir="ltr">{children}</bdi>; }
const quoted = (title: string) => `\u2068${title}\u2069`;
const pageTitle = (page: Page, root: string) => 'thing' in page ? titleOf(page.thing, root) : say(page.is === 'stopped' ? 'walkStopped' : 'walkElsewhere');
/** A page as it is read out, its level before its title. */
const pageSaid = (page: Page, root: string) => 'thing' in page ? say('levelTitle', say(`level_${page.is as 'goal' | 'strategy'}`), quoted(pageTitle(page, root))) : pageTitle(page, root);

export function Walk() { const walking = useMap(view => view.walking); return walking ? <Open /> : null; }

function Open() {
 const map = useBoardMap(); const box = useRef<HTMLDialogElement>(null); const room = useRef<HTMLDivElement>(null);
 const state = useMap(view => view.state); const kids = useMap(view => view.kids); const works = useMap(view => view.works); const { root } = state.board;
 const { pages, rest } = walkOf(state, kids, works); const names = pages.map((page): [key: string, title: string] => [page.key, pageTitle(page, root)]);
 // `was`: the pages as they were a moment ago, to know where a person is when theirs has gone. `way`: which way they came to it.
 const [at, setAt] = useState(() => ({ key: pages[0]?.key ?? '', turn: 0, way: 0, moved: '', was: names }));
 // It is read the way most of its titles are written, and is not turned round while somebody reads it.
 const [rtl] = useState(() => lineDirection(titlesOf(pages).join(' ')) === 'rtl');
 if (pages.length && JSON.stringify(names) !== JSON.stringify(at.was)) {
  const { key } = pages[nearest(at.was.map(one => one[0]), pages, at.key)]; const had = quoted(at.was.find(one => one[0] === at.key)?.[1] ?? '');
  setAt(key === at.key ? { ...at, was: names } : { key, turn: at.turn + 1, way: 0, was: names, moved: say(pageOf(pages, at.key) >= 0 ? 'walkNowStopped' : state.things.has(at.key) || at.key === 'stopped' || at.key === 'elsewhere' ? 'walkGone' : 'walkDeleted', had) });
 }
 const index = Math.max(0, pageOf(pages, at.key)); const page = pages[index]; const { turn } = at;
 const go = (to: number) => { if (to !== index && pages[to]) setAt({ ...at, key: pages[to].key, turn: turn + 1, way: Math.sign(to - index), moved: '' }); };
 /** Closed, the keyboard is back on the button that opened it; `open`: the node whose details open beside the map in its place. */
 const leave = (open?: string) => { if (!map.get().walking) return; box.current?.close(); map.walk(false); if (open) map.open(open); else { const button = document.querySelector<HTMLElement>('.wb-btn[data-act="walk"]'); if (button) button.focus(); else map.focus(); } };
 const empty = !pages.length; const lastLeave = useRef(leave); useEffect(() => { lastLeave.current = leave; });
 useEffect(() => { if (empty) { lastLeave.current(); toast(say('walkOver')); } }, [empty]);
 useLayoutEffect(() => { const dialog = box.current; if (dialog && !dialog.open) dialog.showModal(); }, []);
 // A new page is read from its top. The keyboard stays on the button that turned it, and comes to the page when what held it has gone, with the page or by a change on the board.
 useLayoutEffect(() => { if (room.current) room.current.scrollTop = 0; if (!turn) room.current?.focus({ preventScroll: true }); }, [turn]);
 useLayoutEffect(() => { const held = document.activeElement; if (!held || held === document.body || held === box.current) room.current?.focus({ preventScroll: true }); });
 const keys = (event: KeyboardEvent) => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  // A wide table with the keyboard on it, or on a link in it, is moved by the arrows itself.
  for (let on = event.target as Element | null; on && on !== room.current && on !== box.current; on = on.parentElement) if (on.scrollWidth > on.clientWidth && getComputedStyle(on).overflowX === 'auto') return;
  event.preventDefault(); go(index + ((event.key === 'ArrowLeft') === rtl ? 1 : -1));
 };
 const title = state.board.title ?? (String(state.things.get(root)?.data.title ?? '') || say('untitled')); const place = say('walkPlace', index + 1, pages.length);
 const icon = (on: boolean) => <Icon><path d={on === rtl ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} /></Icon>;
 return <dialog ref={box} className="gw wb-walk" dir={rtl ? 'rtl' : 'ltr'} aria-label={say('walkOf', quoted(title))} onKeyDown={keys} onCancel={event => { event.preventDefault(); leave(); }} onClose={() => leave()}>
  <header className="wb-walk__head"><p><bdi>{title}</bdi></p><button type="button" className="wb-walk__x" aria-label={say('closeNode')} title={say('closeNode')} onClick={() => leave()}><Icon><path d="M7 7l10 10M17 7L7 17" /></Icon></button></header>
  {page && <><div ref={room} className="wb-walk__room" role="region" tabIndex={0} aria-label={`${place}. ${pageSaid(page, root)}`}>
   <article key={turn} className="wb-walk__page" style={{ '--wb-from': `${at.way * (rtl ? -1 : 1) * 48}px` } as CSSProperties}>
    {at.moved && <p className="wb-walk__moved"><Words>{at.moved}</Words></p>}
    <PageOf page={page} root={root} open={leave} to={id => go(pageOf(pages, id))} />
    {index === pages.length - 1 && rest > 0 && <p className="wb-walk__quiet"><Words>{counted('walkRestOne', 'walkRestMany', rest)}</Words></p>}
   </article>
  </div>
  <nav className="wb-walk__foot" aria-label={say('walkPages')}>
   <button type="button" className="btn btn--secondary" aria-disabled={index === 0 || undefined} onClick={() => go(index - 1)}>{icon(false)}{say('walkBack')}</button>
   <div className="wb-walk__place"><span className="wb-walk__dots" aria-hidden="true">{pages.map((one, n) => <i key={one.key} data-on={n === index || undefined} />)}</span><Words>{place}</Words></div>
   <button type="button" className="btn btn--primary" aria-disabled={index === pages.length - 1 || undefined} onClick={() => go(index + 1)}>{say('walkNext')}{icon(true)}</button>
  </nav></>}
  <p className="wb-told" role="status">{page && turn > 0 && <Said key={turn} words={[at.moved, `${place}. ${pageSaid(page, root)}`].filter(Boolean).join(' ')} />}</p>
 </dialog>;
}
/** Which page it is now, said once as it is turned to and not at every letter somebody writes in its title. */
function Said({ words }: { words: string }) { const [said] = useState(words); return said; }

type Ways = { root: string, /** Closes the walk with a node's details open. */ open: (id: string) => void };
function PageOf({ page, root, open, to }: Ways & { page: Page, to: (id: string) => void }) {
 if (page.is === 'stopped') return <><h2><Words>{pageTitle(page, root)}</Words></h2>{page.strategies.map(one => <section key={one.thing.id} className="wb-walk__stopped"><Name thing={one.thing} root={root} press={open} heading /><Because thing={one.thing} asked /><Parts told={one} root={root} open={open} bare /></section>)}</>;
 if (page.is === 'elsewhere') return <><h2><Words>{pageTitle(page, root)}</Words></h2><p className="wb-walk__quiet"><Words>{say('walkElsewhereNote')}</Words></p><Parts told={page} root={root} open={open} bare /></>;
 const { thing } = page; const title = titleOf(thing, root); const summary = summaryOf(thing.data.note);
 return <>
  <div className="wb-walk__top"><p className="wb-walk__level"><Words>{say(`level_${page.is}`)}</Words><State thing={thing} /></p>
   <h2 dir={directionOf(title, 'ltr')}>{title}</h2><Because thing={thing} />
   {summary ? <p className="wb-walk__sum" dir={directionOf(summary, 'ltr')}>{summary}</p> : <None words="walkNoSummary" />}
   <button type="button" className="btn btn--secondary" onClick={() => open(thing.id)}>{say('walkDetails')}</button></div>
  <div className="wb-walk__parts">
   {page.is === 'goal' ? <><Written thing={thing} part="numbers" heading="walkNumbers" none="walkNoNumbers" />
    <section><h3><Words>{say('walkStrategies')}</Words></h3>{page.strategies.length ? <ul>{page.strategies.map(one => <li key={one.id}><Name thing={one} root={root} press={to} goes /></li>)}</ul> : <None words="walkNoStrategies" />}</section></>
   : <><Written thing={thing} part="why" heading="walkWhy" none="walkNoWhy" /><Lists told={page} root={root} open={open} /></>}
  </div>
 </>;
}
function None({ words }: { words: Key }) { return <p className="wb-walk__quiet"><Words>{say(words)}</Words></p>; }
/** One part of its details, whole. */
function Written({ thing, part, heading, none }: { thing: Thing, part: string, heading: Key, none: Key }) {
 const words = partWritten(thing, part); return <section><h3><Words>{say(heading)}</Words></h3>{words ? <CardDescription body={words} c={describes} whole /> : <None words={none} />}</section>;
}
function Parts({ told, ...rest }: Ways & { told: Omit<Told, 'thing'>, bare?: boolean }) { const { decisions, work, closed } = told; return decisions.length || work.length || closed ? <div className="wb-walk__parts"><Lists told={told} {...rest} /></div> : null; }
/** What was decided, and who is on what. `bare`: a list with nothing in it is not there at all. */
function Lists({ told: { decisions, work, closed }, root, open, bare }: Ways & { told: Omit<Told, 'thing'>, bare?: boolean }) {
 const any = work.length > 0 || closed > 0;
 return <>
  {(!bare || decisions.length > 0) && <section><h3><Words>{say('walkDecided')}</Words></h3>{decisions.length ? <ul>{decisions.map(one => <Decision key={one.id} thing={one} root={root} open={open} />)}</ul> : <None words="walkNoDecisions" />}</section>}
  {(!bare || any) && <section><h3><Words>{say('walkWork')}</Words></h3>{work.length > 0 && <ul>{work.map(one => <Work key={one.id} thing={one} root={root} open={open} />)}</ul>}
   {closed > 0 && <p className="wb-walk__quiet"><Words>{counted('walkClosedOne', 'walkClosedMany', closed)}</Words></p>}{!any && <None words="walkNoWork" />}</section>}
 </>;
}

function useStanding(thing: Thing) { const state = useMap(view => view.state); const works = useMap(view => view.works); const today = useMap(view => view.today); return standingOf({ state, works, today }, thing); }
/** Whether it is agreed to, in words beside its name. */
function State({ thing }: { thing: Thing }) { const now = useStanding(thing); return now && <span className="wb-walk__state" data-state={now.state}><Words>{say(`state_${now.state}`)}</Words></span>; }
/** Why it was stopped, or the work that came back since it was agreed to. `asked`: that nobody wrote why is said too. */
function Because({ thing, asked }: { thing: Thing, asked?: boolean }) {
 const now = useStanding(thing); const why = now?.state === 'stopped' ? now.mark?.why : undefined; if (why) return <p className="wb-walk__because" dir={directionOf(why, 'ltr')}>{why}</p>;
 return now?.back.length ? <p className="wb-walk__because"><Words>{cameSaid(now.back)}</Words></p> : asked ? <None words="walkNoStopWhy" /> : null;
}
/** A node by its title, pressed for its details, or for its own page (`goes`), with its state beside it. */
function Name({ thing, title: said, root, press, goes, heading }: { thing: Thing, title?: string, root: string, press: (id: string) => void, goes?: boolean, heading?: boolean }) {
 const title = said || titleOf(thing, root); const button = <button type="button" className="wb-walk__go" aria-label={goes ? undefined : say('walkDetailsOf', quoted(title))} title={goes ? undefined : say('walkDetails')} onClick={() => press(thing.id)}><bdi>{title}</bdi></button>;
 return <div className="wb-walk__name">{heading ? <h3>{button}</h3> : button}{levelOf(thing.data.level) !== 'work' && <State thing={thing} />}</div>;
}
function Decision({ thing, root, open }: Ways & { thing: Thing }) { const summary = summaryOf(thing.data.note); return <li><Name thing={thing} root={root} press={open} />{summary && <p dir={directionOf(summary, 'ltr')}>{summary}</p>}<Because thing={thing} /></li>; }
/** A piece of work: how it is going, as the reader may see it, and who has it. */
function Work({ thing, root, open }: Ways & { thing: Thing }) {
 const join = thing.data.join as string | undefined; const work = useMap(view => join ? view.works.get(join) : undefined); const found = work?.state === 'found' ? work : null; const who = found && (found.who.length || !found.by ? found.who : [found.by]);
 return <li><Name thing={thing} title={found?.title} root={root} press={open} />
  <p className="wb-walk__work">{found ? <><b><bdi>{found.done ? say('workDone', found.status) : statusOf(found)}</bdi></b>{who?.length ? who.map(one => <bdi key={one.id ?? one.name}>{one.name}</bdi>) : <Words>{say('walkNobody')}</Words>}</> : <Words>{join ? workSaid(join, work) : say('walkNoTask')}</Words>}</p></li>;
}
