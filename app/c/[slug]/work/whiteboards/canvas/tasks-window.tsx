import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { boardQuery, useBoardChoice, type BoardLine } from '@/app/board-read';
import { useBoards } from '@/app/board-kept';
import { useReads } from '@/app/settled';
import { toast } from '@/app/toast';
import { useI18n } from '@/lib/i18n-client';
import { branchTasks, firstTicks, mostTasks, type Row } from '@/lib/whiteboards/branch-tasks.mjs';
import { taskWords } from '@/lib/whiteboards/task-words.mjs';
import type en from '@/lib/messages/whiteboards.en.json';
import { backTo, counted, cutAt, say } from '../words';
import { Icon } from './line-icon';
import { makeTasks, type End, type Job, type Why } from './make-tasks';
import { useBoard, useBoardMap, useMap } from './use-map';
import { workSaid } from './work-mark';
import '@/app/new-card.css';
import '@/app/switch.css';
import './tasks-window.css';
import { TryAgain } from '@/app/try-again';

type Agent = { id: string, name: string };
/** A sentence with a person's own words in it, each kept in its own direction. */
function said(key: keyof typeof en, ...values: ReactNode[]) { return cutAt(key).map((part, at) => <Fragment key={at}>{at % 2 ? <bdi>{values[Number(part)]}</bdi> : part}</Fragment>); }
const cut = (words: string, most = 60) => { const all = [...words]; return all.length > most ? `${all.slice(0, most).join('')}…` : words; };
const ends: Record<Exclude<End, 'done'>, keyof typeof en> = { stopped: 'tasksStopped', lost: 'tasksLost', engine: 'tasksEngine', unsaved: 'tasksUnsaved', refused: 'tasksRefused' };

/** A branch of the board, or several nodes of it, made into Tasks that wait for each other (#5149): what would be made is shown first,
 * read off the board as it is now, and corrected here; one press makes them in order. Nothing is made or kept before that press, and
 * what was made is what the board says is joined, so the window can be shut, or the page reloaded, and gone on with. */
export function BranchTasks({ chosen, close }: { chosen: readonly string[], close: () => void }) {
 const { t } = useI18n(); const map = useBoardMap(); const { company, slug } = useBoard(); const id = useId(); const box = useRef<HTMLDialogElement>(null); const all = useRef<HTMLSelectElement>(null); const list = useRef<HTMLUListElement>(null);
 const state = useMap(view => view.state); const kids = useMap(view => view.kids); const nodes = useMap(view => view.nodes); const works = useMap(view => view.works);
 const kanban = useBoardChoice(company); const known = useBoards(company)?.boards; const on = { state, kids, nodes, works, kanban };
 const [agents, setAgents] = useState<Agent[] | 'failed' | null>(null); const [tries, setTries] = useState(0); const [board, setBoard] = useState<{ lines: BoardLine[], name: string }>({ lines: [], name: '' }); const [reads, reading] = useReads(true); const [names] = useReads();
 // What the person said of the list: nothing of it is on the board.
 const [first, setFirst] = useState(() => firstTicks(on, chosen)); const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set(first)); const [order, setOrder] = useState<ReadonlyMap<string, readonly string[]>>(new Map()); const [beside, setBeside] = useState(false);
 const [titles, setTitles] = useState<ReadonlyMap<string, string>>(new Map()); const [everyone, setEveryone] = useState(''); const [own, setOwn] = useState<ReadonlyMap<string, string>>(new Map()); const [line, setLine] = useState('');
 // How the making goes: the node it is at, what was made in this window and what each was made to wait for, and what was not.
 const [at, setAt] = useState<string | null>(null); const [press, setPress] = useState<{ count: number, at: number } | null>(null); const [made, setMade] = useState<ReadonlyMap<string, readonly string[]>>(new Map()); const [not, setNot] = useState<ReadonlyMap<string, Why>>(new Map());
 const [end, setEnd] = useState<{ how: End, made: number, of: number } | null>(null); const [told, setTold] = useState(''); const [stopping, setStopping] = useState(false); const stop = useRef(false); const gone = useRef(false); const keep = useRef<{ id: string, way: 'up' | 'down' } | null>(null);

 useLayoutEffect(() => { const dialog = box.current; if (dialog && !dialog.open) dialog.showModal(); all.current?.focus(); gone.current = false; return () => { gone.current = true; stop.current = true; }; }, []);
 useEffect(() => reads.ask(signal => fetch(`/api/board/cards?company=${encodeURIComponent(company)}&${boardQuery(company, kanban)}`, { cache: 'no-store', signal }).then(async response => response.ok ? (await response.json() as { agents: Agent[] }).agents : null), setAgents, { failed: () => setAgents('failed') }), [company, kanban, reads, tries]);
 useEffect(() => names.ask(async signal => {
  const [read, boards] = await Promise.all([`/api/board?company=${encodeURIComponent(company)}&${boardQuery(company, kanban)}`, `/api/board/boards?company=${encodeURIComponent(company)}&${boardQuery(company, kanban)}`].map(address => fetch(address, { cache: 'no-store', signal }).then(response => response.ok ? response.json() : null)));
  return { lines: (read?.lines ?? []) as BoardLine[], name: String((boards?.boards as { slug: string, name: string }[] | undefined)?.find(one => one.slug === kanban)?.name ?? '') };
 }, setBoard), [company, kanban, names]);
 // The button that was pressed is held while they are made, so the keyboard goes to the list, and not to Stop, which a second Enter would press.
 const making = press !== null; useEffect(() => { if (making) list.current?.focus({ preventScroll: true }); }, [making]);
 // A row that moved keeps the keyboard on the button that moved it, or on the other one where it can go no further.
 useEffect(() => { const moved = keep.current; if (!moved) return; keep.current = null; const row = list.current?.querySelector(`[data-row="${moved.id}"]`); (row?.querySelector<HTMLElement>(`[data-way="${moved.way}"]:not(:disabled)`) ?? row?.querySelector<HTMLElement>('[data-way]:not(:disabled)'))?.focus(); });

 const plan = branchTasks(on, chosen, { ticked, order, beside, made }); const busy = making; const rows = new Map(plan.rows.map(row => [row.id, row]));
 const wordsOf = (node: string) => String(state.things.get(node)?.data.title ?? ''); const nameOf = (node: string) => cut(wordsOf(node) || say('untitledNode'));
 const titleOf = (node: string) => titles.get(node) ?? wordsOf(node); const offered = Array.isArray(agents) ? agents : [];
 const agentOf = (node: string) => { const asked = own.get(node) ?? everyone; return offered.some(one => one.id === asked) ? asked : ''; }; const into = board.lines.some(one => one.slug === line) ? line : '';
 // One can start when nothing it waits for is still to be done.
 const free = (row: Row) => row.after.every(node => { const work = works.get(String(state.things.get(node)?.data.join)); return work?.state === 'found' && work.done; });
 const wanted = plan.rows.filter(row => row.ticked && !row.stuck); const count = wanted.length; const starts = wanted.filter(row => agentOf(row.id) && free(row)).length;
 const every = wanted.map(row => agentOf(row.id)); const mixed = every.some(one => one !== every[0]); const shared = mixed ? 'mixed' : every[0] ?? everyone;
 const untitled = wanted.some(row => !titleOf(row.id).trim()); const over = count - mostTasks; const ready = count > 0 && over <= 0 && !untitled && !plan.circles.length && !busy;
 const larger = plan.rows.filter(row => row.own && !row.join).length; const again = end !== null && end.how !== 'done' || not.size > 0;

 const change = <T,>(from: ReadonlyMap<string, T>, node: string, to: T) => new Map(from).set(node, to); const flip = (from: ReadonlySet<string>, node: string) => { const next = new Set(from); if (!next.delete(node)) next.add(node); return next; };
 const move = (row: Row, by: 1 | -1) => {
  const list = plan.rows.filter(one => !one.outside && one.under === row.under).map(one => one.id); const place = list.indexOf(row.id); const other = place + by; if (place < 0 || other < 0 || other >= list.length) return;
  [list[place], list[other]] = [list[other], list[place]]; keep.current = { id: row.id, way: by < 0 ? 'up' : 'down' }; setOrder(change(order, row.under ?? '', list)); setTold(say('tasksMoved', nameOf(row.id), other + 1, list.length));
 };
 const describe = (node: string) => {
  const words = wordsOf(node);
  return taskWords(on, node, { words: titleOf(node).trim() !== words.trim() && words ? say('tasksWords', words) : '', back: backTo(slug, state.board.id), under: headings => say('tasksUnder', headings) });
 };
 const make = async () => {
  if (!ready) return; const jobs: Job[] = plan.order.map(node => ({ node, after: rows.get(node)?.after ?? [], title: titleOf(node).trim(), description: describe(node), assignee: agentOf(node) && `agent:${agentOf(node)}`, line: into || null }));
  stop.current = false; setStopping(false); setNot(new Map()); setEnd(null); setPress({ count: jobs.length, at: 1 }); let done = 0; let failed = 0; let theirs = 0;
  const how = await makeTasks(jobs, { map, company, kanban, stopped: () => stop.current, begins: node => { const now = done + failed + theirs + 1; setAt(node); setPress({ count: jobs.length, at: now }); setTold(say('tasksMaking', now, jobs.length)); }, had: () => { theirs += 1; },
   made: job => { done += 1; setMade(before => change(before, job.node, job.after)); }, not: (node, why) => { failed += 1; setNot(before => change(before, node, why)); } });
  map.askWorks(); if (gone.current) return; setAt(null); setPress(null); setStopping(false);
  if (how === 'done' && !failed) {
   const { state: now, kids: under, nodes: placed } = map.get(); // Only a branch larger than one press has more to make; a node the person left out is not one.
   const next = larger > mostTasks ? firstTicks({ ...on, state: now, kids: under, nodes: placed }, chosen).filter(node => !first.includes(node)) : [];
   if (!next.length) { toast([done > 0 && counted('tasksMadeOne', 'tasksMadeMany', done), theirs > 0 && counted('tasksHadOne', 'tasksHadMany', theirs)].filter(Boolean).join(' · ')); box.current?.close(); return; }
   setFirst([...first, ...next]); setTicked(new Set(next)); setTold(say('tasksNext', done)); return;
  }
  setEnd({ how, made: done, of: jobs.length - theirs }); setTold('');
 };
 const halt = () => { stop.current = true; setStopping(true); };

 const status = (row: Row): { words: ReactNode, bad?: boolean } | null => {
  const why = not.get(row.id); const work = row.join ? works.get(row.join) : undefined;
  if (at === row.id) return { words: say('tasksMakingThis') };
  if (row.join) return { words: <>{made.has(row.id) ? `${say('tasksMadeThis')} · ` : ''}{workSaid(row.join, work)}</> };
  if (!row.ticked) return row.stays ? { words: say('tasksStays') } : row.heading && !row.own ? { words: say('tasksHeading') } : null;
  if (row.stuck) return { words: said(row.stuck.why === 'elsewhere' ? 'tasksElsewhere' : row.stuck.why === 'closed' ? 'tasksClosed' : 'tasksBefore', nameOf(row.stuck.by)), bad: true };
  if (why) return { words: why.why === 'before' ? said('tasksBefore', nameOf(why.by)) : say(`tasksWhy_${why.why}`), bad: true };
  const three = row.after.slice(0, 3).map((node, index) => <Fragment key={node}>{index ? ', ' : ''}<bdi>{nameOf(node)}</bdi></Fragment>);
  const waits = row.after.length ? said('tasksWaitsFor', row.after.length > 3 ? said('tasksAndMore', three, row.after.length - 3) : three) : null;
  const nobody = !agentOf(row.id); return { words: <>{waits}{waits && nobody ? ' · ' : ''}{nobody ? say('tasksNoStart') : waits ? '' : free(row) ? say('tasksAtOnce') : ''}</> };
 };

 return <dialog ref={box} className="gw modal modal--sm modal--fit nc-dlg wb-tasks" aria-labelledby={`${id}-title`} aria-describedby={`${id}-count`} onClose={close} onCancel={event => { if (busy) { event.preventDefault(); halt(); } }}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id={`${id}-title`}>{say('tasksTitle')}</h2>
     <p className="wb-tasks__count" id={`${id}-count`}>{counted('tasksWillOne', 'tasksWillMany', count)}, {starts ? counted('tasksStartOne', 'tasksStartMany', starts) : say('tasksStartNone')}</p></div>
    <button type="button" className="circle-btn" aria-label={busy ? say('tasksStop') : t('close')} title={busy ? say('tasksStop') : t('close')} onClick={() => busy ? halt() : box.current?.close()}><ShellIcon name="x" /></button></header>
   <div className="modal__body" aria-busy={reading}><div className="nc-form">
    <div className="wb-tasks__all">
     <div className="nc-field"><label className="nc-label" htmlFor={`${id}-agent`}>{say('tasksAgentAll')}</label>
      <select ref={all} className="set-input" id={`${id}-agent`} value={shared} disabled={busy} onChange={event => { setEveryone(event.target.value); setOwn(new Map()); }}>{mixed && <option value="mixed" disabled>{say('tasksMixed')}</option>}<option value="">{say('tasksNoAgent')}</option>{offered.map(one => <option key={one.id} value={one.id}>{one.name}</option>)}</select></div>
     {board.lines.length > 0 && <div className="nc-field"><label className="nc-label" htmlFor={`${id}-line`}>{say('tasksLine')}</label>
      <select className="set-input" id={`${id}-line`} value={into} disabled={busy} onChange={event => setLine(event.target.value)}><option value="">{say('tasksWholeCompany')}</option>{board.lines.map(one => <option key={one.slug} value={one.slug}>{one.name}</option>)}</select></div>}
    </div>
    <div className="wb-tasks__beside"><button type="button" role="switch" className="switch" aria-checked={beside} aria-labelledby={`${id}-beside`} aria-describedby={`${id}-beside-hint`} disabled={busy} onClick={() => setBeside(!beside)} />
     <span><label id={`${id}-beside`} onClick={() => { if (!busy) setBeside(!beside); }}>{say('tasksBeside')}</label><small id={`${id}-beside-hint`}>{say('tasksBesideHint')}</small></span></div>
    <p className="wb-tasks__on">{said('tasksOn', known?.find(one => one.slug === kanban)?.name || board.name || kanban)}</p>
    {agents === 'failed' && <p className="set-err" role="alert"><span>{say('tasksReadFailed')}</span> <TryAgain words={say('tryAgain')} again={() => setTries(count => count + 1)} /></p>}
    {larger > mostTasks && <p className="wb-tasks__note">{say('tasksLarger', larger, mostTasks, mostTasks)}</p>}
    {plan.unmet.map(({ from, to }) => <p key={`${from}>${to}`} className="wb-tasks__note">{said('tasksUnmet', nameOf(from), nameOf(to))}</p>)}
    <ul ref={list} tabIndex={-1} className="wb-tasks__list" aria-label={say('tasksList')}>{plan.rows.map(row => {
     const how = status(row); const name = nameOf(row.id); const title = titleOf(row.id); const empty = row.ticked && !title.trim(); const mayTick = !row.join && row.id !== state.board.root;
     return <li key={row.id} data-row={row.id} data-ticked={row.ticked || undefined} style={{ '--depth': Math.min(row.depth, 4) } as React.CSSProperties}>
      <label className="wb-tasks__tick">{mayTick ? <input type="checkbox" aria-label={say('tasksTick', name)} checked={row.ticked} disabled={busy} onChange={() => setTicked(flip(ticked, row.id))} /> : row.join ? <ShellIcon name="check" /> : null}</label>
      <div className="wb-tasks__what">{row.ticked ? <input type="text" className="set-input" dir="auto" autoComplete="off" maxLength={500} aria-label={say('tasksName', name)} aria-invalid={empty || undefined} aria-describedby={`${id}-${row.id}`} value={title} disabled={busy} onChange={event => setTitles(change(titles, row.id, event.target.value))} />
        : <span className="wb-tasks__name" dir="auto">{wordsOf(row.id) || say('untitledNode')}</span>}
       <small id={`${id}-${row.id}`} className={how?.bad || empty ? 'is-bad' : undefined}>{row.outside && `${say('tasksOutside')} · `}{empty ? say('tasksUntitled') : how?.words}</small></div>
      {row.ticked && <select className="set-input wb-tasks__agent" aria-label={say('tasksAgent', name)} value={agentOf(row.id)} disabled={busy} onChange={event => setOwn(change(own, row.id, event.target.value))}><option value="">{say('tasksNoAgent')}</option>{offered.map(one => <option key={one.id} value={one.id}>{one.name}</option>)}</select>}
      {!row.outside && (row.up || row.down) && <span className="wb-tasks__move">{(['up', 'down'] as const).map(way => <button key={way} type="button" className="circle-btn" data-way={way} aria-label={say(way === 'up' ? 'tasksUp' : 'tasksDown', name)} title={say(way === 'up' ? 'tasksUp' : 'tasksDown', name)} disabled={busy || !row[way]} onClick={() => move(row, way === 'up' ? -1 : 1)}><Icon><path d={way === 'up' ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} /></Icon></button>)}</span>}
     </li>;
    })}</ul>
   </div></div>
   <footer className="modal__foot modal__foot--end">
    <div className="wb-tasks__says">
     {plan.circles.map(circle => <p key={circle.map(({ from, to }) => `${from}>${to}`).join()} className="set-err" role="alert">{said('tasksCircle', circle.map(({ from, to }, index) => <Fragment key={`${from}>${to}`}>{index ? ', ' : ''}{said('tasksArrow', nameOf(from), nameOf(to))}</Fragment>))}</p>)}
     {over > 0 && <p className="set-err" role="alert">{say('tasksTooMany', mostTasks, over)}</p>}{untitled && <p className="set-err">{say('tasksUntitledSome')}</p>}{!count && !busy && !end && <p>{say('tasksNone')}</p>}
     {end && <p className="set-err" role="alert">{say('tasksMadeOf', end.made, end.of)} {say(end.how === 'done' ? 'tasksSome' : ends[end.how])}</p>}
     <p role="status">{told}</p>
    </div>
    {busy ? <button type="button" className="btn btn--secondary" aria-disabled={stopping || undefined} onClick={halt}>{say(stopping ? 'tasksStopping' : 'tasksStop')}</button> : <button type="button" className="btn btn--secondary" onClick={() => box.current?.close()}>{say('cancel')}</button>}
    <button type="button" className="btn btn--primary" disabled={!ready} onClick={() => void make()}>{busy ? say('tasksMaking', press.at, press.count) : counted(again ? 'tasksGoOnOne' : 'tasksMakeOne', again ? 'tasksGoOnMany' : 'tasksMakeMany', count)}</button>
   </footer>
  </div>
 </dialog>;
}
