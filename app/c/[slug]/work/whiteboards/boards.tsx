'use client';
import '@/app/archive-confirm.css';
import './boards.css';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MoreMenu, type MoreMenuItem } from '@/app/more-menu';
import { useReads } from '@/app/settled';
import { toast } from '@/app/toast';
import { ShellIcon } from '@/components/shell-icon';
import { searchFold } from '@/lib/arabic-search.mjs';
import { named } from '@/addons/plan-board/public/meant.mjs';
import { directionOf } from '@/lib/bidi';
import { useDrawnNow, useHydrated } from '@/lib/hydrated';
import Link from '@/lib/link';
import { workDate } from '@/lib/work-date.mjs';
import { counted, say } from './words';

export type Listed = { id: string, title: string | null, topic: string | null, shared: boolean, archived: boolean, mine: boolean, maker: string | null, changed: string, nodes: number, deletes: boolean };
const nameOf = (board: Listed) => board.title ?? board.topic ?? say('untitled');
type Did = 'archive' | 'restore' | 'copy';

/** The list of whiteboards (#5050): search, New whiteboard, and what is done to one of them from its menu. */
export function Boards({ company, slug, makes, first }: { company: string, slug: string, makes: boolean, first: Listed[] | null }) {
 const router = useRouter(); const hydrated = useHydrated(); const [client] = useState(hydrated);
 const [boards, setBoards] = useState(first); const [failed, setFailed] = useState(!first); const [words, setWords] = useState(''); const [archived, setArchived] = useState(false);
 const [renaming, setRenaming] = useState<string | null>(null); const [deleting, setDeleting] = useState<Listed | null>(null); const [making, setMaking] = useState(false);
 const [reads, busy] = useReads();
 const [read] = useState(() => () => reads.ask<Listed[]>(signal => fetch(`/api/whiteboards?company=${company}`, { cache: 'no-store', signal }).then(answer => answer.ok ? answer.json() : null).then(body => body?.boards ?? null), next => { setBoards(next); setFailed(false); }, { failed: () => setFailed(true) }));
 // The list is read again when a person comes back to it: from a board, whose name or map they changed, or from another tab.
 useEffect(() => {
  if (client) read();
  const seen = () => { if (document.visibilityState === 'visible') read(); };
  document.addEventListener('visibilitychange', seen); return () => { document.removeEventListener('visibilitychange', seen); reads.fence(); };
 }, [client, read, reads]);
 const send = async (method: 'POST' | 'PATCH' | 'DELETE', board: string | null, body?: object) => {
  const answer = await fetch(`/api/whiteboards${board ? `/${board}` : ''}${body ? '' : `?company=${company}`}`, { method, ...body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company, ...body }) } : {} }).catch(() => null);
  if (!answer?.ok) { toast(say('failed'), { icon: 'x' }); read(); return null; }
  return await answer.json().catch(() => ({})) as { id?: string };
 };
 const change = (id: string, set: Partial<Listed>) => { reads.fence(); setBoards(now => now?.map(one => one.id === id ? { ...one, ...set } : one) ?? null); };
 const make = async () => { if (making) return; setMaking(true); const made = await send('POST', null, {}); if (made?.id) router.push(`/c/${slug}/work/whiteboards/${made.id}`); else setMaking(false); };
 const act = async (board: Listed, what: Did, undo = true) => {
  if (what !== 'copy') change(board.id, { archived: what === 'archive' });
  if (!await send('POST', board.id, { do: what, ...what === 'copy' ? { name: say('copyOf', nameOf(board)) } : {} })) return;
  read();
  if (what === 'archive') toast(say('nowArchived'), { icon: 'archive', ...undo ? { action: { label: say('undo'), undoes: true, run: () => void act(board, 'restore') } } : {} });
  else toast(say(what === 'copy' ? 'nowCopied' : 'nowRestored'));
 };
 const rename = async (board: Listed, name: string) => {
  setRenaming(null); const title = name.trim() || null; if (title === board.title || title === nameOf(board)) return;
  change(board.id, { title }); await send('PATCH', board.id, { acts: [{ op: 'board', set: { title } }], since: 0 }); read();
 };
 const remove = async (board: Listed) => { setDeleting(null); reads.fence(); setBoards(now => now?.filter(one => one.id !== board.id) ?? null); if (await send('DELETE', board.id)) toast(say('nowDeleted'), { icon: 'trash' }); };

 const asked = words.trim(); const inList = (boards ?? []).filter(board => board.archived === archived);
 const shown = asked ? named(inList, asked, (board, wanted) => searchFold(`${nameOf(board)} ${board.topic ?? ''}`).includes(searchFold(wanted))) : inList;
 const newBoard = makes && <button type="button" className="wbl-btn wbl-btn--main" disabled={making} onClick={() => void make()}><ShellIcon name="plus" />{say('newWhiteboard')}</button>;
 if (!boards?.length && !failed) return <main className="wbl" aria-busy={busy}><div className="wbl-empty"><ShellIcon name="branch" /><p>{say(makes ? 'emptyLine' : 'emptyRead')}</p>{newBoard}</div></main>;
 return <main className="wbl" aria-busy={busy}>
  <div className="wbl-tools">
   <label className="wbl-search"><ShellIcon name="search" /><input type="search" dir="auto" value={words} placeholder={say('search')} aria-label={say('search')} onChange={event => setWords(event.target.value)} /></label>
   <div className="wbl-lists" role="group" aria-label={say('whichList')}>{[false, true].map(old => <button key={String(old)} type="button" aria-pressed={archived === old} onClick={() => setArchived(old)}>{say(old ? 'archivedList' : 'current')}</button>)}</div>
   {newBoard}
  </div>
  {failed && <p className="wbl-note" role="alert">{say('listFailed')} <button type="button" className="wbl-btn" onClick={() => read()}>{say('tryAgain')}</button></p>}
  {!shown.length && !failed ? <p className="wbl-note" role="status">{asked ? say('noneFound', words.trim()) : say(archived ? 'noneArchived' : makes ? 'emptyLine' : 'emptyRead')}</p>
   : <ul className="wbl-list" aria-label={say('whiteboards')}>{shown.map(board => <Row key={board.id} board={board} href={`/c/${slug}/work/whiteboards/${board.id}`} hydrated={hydrated} renaming={renaming === board.id} rename={name => void rename(board, name)} leave={() => setRenaming(null)}
     items={!makes ? [] : board.archived ? [{ key: 'restore', icon: 'restore', label: say('restore'), run: () => void act(board, 'restore') }, ...board.deletes ? [{ key: 'delete', icon: 'trash', label: say('deleteForGood'), apart: true, danger: true, run: () => setDeleting(board) } as MoreMenuItem] : []]
      : [{ key: 'rename', icon: 'pencil', label: say('rename'), run: () => setRenaming(board.id) }, { key: 'copy', icon: 'copy', label: say('duplicate'), run: () => void act(board, 'copy') }, { key: 'archive', icon: 'archive', label: say('archive'), apart: true, run: () => void act(board, 'archive') }]} />)}</ul>}
  {deleting && <DeleteAsk name={nameOf(deleting)} go={() => void remove(deleting)} leave={() => setDeleting(null)} />}
 </main>;
}

function Row({ board, href, hydrated, items, renaming, rename, leave }: { board: Listed, href: string, hydrated: boolean, items: MoreMenuItem[], renaming: boolean, rename: (name: string) => void, leave: () => void }) {
 const drawnNow = useDrawnNow();
 const name = nameOf(board); const over = useRef(false);
 return <li className="wbl-row">
  <span className="wbl-mark" aria-hidden="true"><ShellIcon name="branch" /></span>
  <div className="wbl-what">
   {renaming ? <input className="wbl-name" autoFocus dir="auto" maxLength={200} defaultValue={board.title ?? board.topic ?? ''} aria-label={say('boardName')} onFocus={event => { over.current = false; event.target.select(); }} onBlur={event => { if (!over.current) rename(event.target.value); }}
     onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur(); else if (event.key === 'Escape') { over.current = true; leave(); } }} />
    : <Link className="wbl-name" href={href} dir={directionOf(name, 'ltr')} data-more-focus="">{name}</Link>}
   <p className="wbl-facts"><span>{board.shared ? board.mine || !board.maker ? say('shared') : <bdi>{say('sharedBy', board.maker)}</bdi> : say('private')}</span><span>{counted('nodesOne', 'nodesMany', board.nodes)}</span><span>{say('changedAt', workDate(board.changed, hydrated ? { month: 'short', timeZone: undefined } : { month: 'short' }, new Date(drawnNow)))}</span></p>
  </div>
  {!board.shared && <span className="wbl-lock" title={say('onlyYouNote')} aria-hidden="true"><ShellIcon name="lock" /></span>}
  {items.length > 0 && <MoreMenu items={items} label={say('moreFor', name)} area=".wbl-row" />}
 </li>;
}

/** Deleting for good asks first, naming the board; Cancel has the keyboard. */
function DeleteAsk({ name, go, leave }: { name: string, go: () => void, leave: () => void }) {
 const box = useRef<HTMLDialogElement>(null); const sure = useRef(false);
 useLayoutEffect(() => { const dialog = box.current; if (dialog && !dialog.open) dialog.showModal(); }, []);
 const [before, after] = say('deleteAsk', '\u0000').split('\u0000');
 return <dialog ref={box} className="gw modal modal--sm cf-dlg" aria-labelledby="wbl-delete" onClose={() => sure.current ? go() : leave()} onClick={event => { if (event.target === event.currentTarget) box.current?.close(); }}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="wbl-delete">{before}<bdi>{name}</bdi>{after}</h2></div></header>
   <div className="modal__body"><p>{say('deleteNote')}</p></div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" autoFocus onClick={() => box.current?.close()}>{say('cancel')}</button>
    <button type="button" className="btn btn--primary" onClick={() => { sure.current = true; box.current?.close(); }}>{say('deleteForGood')}</button>
   </footer>
  </div>
 </dialog>;
}
