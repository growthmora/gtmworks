'use client';
import { readOrder } from '@/lib/read-order';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { counted } from '@/lib/i18n.mjs';
import { toast } from '@/app/toast';
import { chooseBoard, useBoardChoice } from '@/app/board-read';
import Link from '@/lib/link';

// The board switcher (#2162): the Engine's boards, each by its name and how many Tasks it holds, with the one this
// browser chose marked. A choice is kept in this browser alone and sent as `board` on every Kanban call; gtmworks never
// switches the Engine's current board. An Administrator or a Manager also makes, renames, deletes, exports and imports a
// board here; every other Role reads the list alone, and the server refuses each act from them before the Engine is
// asked. Deleting asks once, and says what goes with the board.
type Board={slug:string,name:string,total:number};
type Mode='list'|'new'|'rename'|'delete'|'import';
// The dialog's one heading names the step it is on (#4457); a deletion's names its board.
const heads={list:'boardSwitcher',new:'boardNew',rename:'boardRename',delete:'boardDelete',import:'boardImport'} as const;
const slugOf=(name:string)=>name.trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,64);

// `plan`: the Plan board's address where the Company has the Add-on on; the list ends with where work for a Member goes
// (#2984, wish #3075; in the new layout the switcher's last line, #3705).
export default function BoardSwitcher({company,manage,onChanged,onSwitch,plan=null}:{company:string,manage:boolean,onChanged?:()=>void,plan?:string|null,onSwitch?:()=>void}) {
 const {t}=useI18n();
 const choice=useBoardChoice(company);
 const [open,setOpen]=useState(false); const [boards,setBoards]=useState<Board[]|null>(null); const [failed,setFailed]=useState(false);
 const [mode,setMode]=useState<Mode>('list'); const [busy,setBusy]=useState(false); const [said,setSaid]=useState('');
 const [name,setName]=useState(''); const [slug,setSlug]=useState(''); const [target,setTarget]=useState<Board|null>(null); const [file,setFile]=useState<File|null>(null);
 const [touchedSlug,setTouchedSlug]=useState(false);
 const box=useRef<HTMLDialogElement>(null); const opener=useRef<HTMLButtonElement>(null); const first=useRef<HTMLInputElement>(null);
 const titleId=useId(); const current=boards?.find(board=>board.slug===choice)??null;

 // Read as the page draws, on each choice and after each change, so two are often out at once: a list asked before a board
 // was made does not hold it, and drawn last it would send the person back to the default board (#4455).
 const [reads]=useState(readOrder);
 async function readList() {
  const taken=await reads.take(signal=>fetch(`/api/board/boards?company=${encodeURIComponent(company)}&board=${encodeURIComponent(choice)}`,{cache:'no-store',signal})
   // The answer is read whole either way, so a refused read leaves no response open behind it (as app/board-read.ts does).
   .then(async response=>{ const body=await response.json().catch(()=>null) as {boards?:Board[]}|null; return response.ok&&Array.isArray(body?.boards)?body.boards:null; }));
  if(taken) setFailed(!taken.answer);
  if(taken?.answer) setBoards(taken.answer);
 }
 // The list is read as the page draws, so the tool row names the chosen board before the dialog is ever opened, and the
 // fallback below can put a board deleted elsewhere back to the default board on the load itself. It is read again when
 // the chosen board changes and when the dialog opens.
 useEffect(()=>{
  const timer=setTimeout(()=>void readList(),0);
  const dialog=box.current;
  if(open&&dialog&&!dialog.open) dialog.showModal();
  return ()=>clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the list is read on the page's draw, when the chosen board changes and when the dialog opens
 },[open,company,choice]);
 // A chosen board the Engine no longer has (deleted elsewhere, or a stale address) falls back to the default board.
 useEffect(()=>{
  if(!boards||!boards.length) return;
  if(boards.some(board=>board.slug===choice)) return;
  chooseBoard(company,boards.find(board=>board.slug==='default')?.slug??boards[0].slug);
 },[boards,choice,company]);
 // The person went to another board: a Task open beside the board they left closes, as it is not on this one (#3821).
 const choose=(slug:string)=>{ if(slug!==choice) onSwitch?.(); chooseBoard(company,slug); };
 useLayoutEffect(()=>{ if(open&&mode!=='list') first.current?.focus(); },[open,mode]);
 const close=()=>{ setOpen(false); setMode('list'); setSaid(''); setName(''); setSlug(''); setTarget(null); setFile(null); setTouchedSlug(false); opener.current?.focus(); };
 const again=async()=>{ reads.fence(); await readList(); onChanged?.(); };
 // A list that could not be read again still keeps the board just made, so the fallback above does not put the old board back.
 const keep=(made:Board)=>setBoards(now=>now?.some(board=>board.slug===made.slug)?now:[...(now??[]),made]);
 const reset=()=>{ setMode('list'); setSaid(''); setTarget(null); setFile(null); };
 async function call(method:'POST'|'PATCH'|'DELETE',path:string,body:object) {
  setBusy(true); setSaid('');
  const answer=await fetch(`/api/board/boards${path}?company=${encodeURIComponent(company)}&board=${encodeURIComponent(choice)}`,
   {method,headers:{'Content-Type':'application/json'},body:JSON.stringify({company,...body})}).catch(()=>null);
  const result=await answer?.json().catch(()=>null) as {board?:Board,error?:string}|null;
  setBusy(false);
  if(!answer?.ok) { setSaid(t(result?.error==='boardSlugTaken'?'boardSlugTaken':'boardActFailed')); return null; }
  return result;
 }
 async function make(event:FormEvent) {
  event.preventDefault();
  const made=await call('POST','',{slug,name});
  if(!made?.board) return;
  await again(); keep(made.board);
  reset(); choose(made.board.slug);
  toast(t('boardMade',made.board.name),{icon:'board'});
 }
 async function rename(event:FormEvent) {
  event.preventDefault();
  if(!target) return;
  const renamed=await call('PATCH','',{board:target.slug,name,was:target.name});
  if(!renamed?.board) return;
  await again(); reset();
  toast(t('boardRenamed',renamed.board.name),{icon:'pencil'});
 }
 async function remove() {
  if(!target) return;
  const gone=await call('DELETE','',{board:target.slug,name:target.name});
  if(!gone) return;
  await again(); reset();
  if(target.slug===choice) choose('default');
  toast(t('boardDeleted',target.name),{icon:'trash'});
 }
 async function exportBoard(board:Board) {
  setBusy(true); setSaid('');
  const answer=await fetch(`/api/board/boards/export?company=${encodeURIComponent(company)}&board=${encodeURIComponent(board.slug)}`,
   {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company})}).catch(()=>null);
  setBusy(false);
  if(!answer?.ok) { const refused=await answer?.json().catch(()=>null) as {error?:string}|null; setSaid(t(refused?.error==='boardExportUnseen'?'boardExportUnseen':'boardActFailed')); return; }
  const blob=await answer.blob();
  const address=URL.createObjectURL(blob);
  const link=document.createElement('a'); link.href=address; link.download=`${board.slug}.tar.gz`; document.body.append(link); link.click(); link.remove();
  setTimeout(()=>URL.revokeObjectURL(address),0);
  await again();
  toast(t('boardExported',board.name),{icon:'download'});
 }
 async function importBoard(event:FormEvent) {
  event.preventDefault();
  if(!file) return;
  setBusy(true); setSaid('');
  const form=new FormData(); form.append('file',file);
  const answer=await fetch(`/api/board/boards/import?company=${encodeURIComponent(company)}`,{method:'POST',body:form}).catch(()=>null);
  const result=await answer?.json().catch(()=>null) as {board?:Board,error?:string}|null;
  setBusy(false);
  if(!answer?.ok||!result?.board) { setSaid(t(result?.error==='boardFileTooLarge'?'boardFileTooLarge':'boardActFailed')); return; }
  await again(); keep(result.board);
  reset(); choose(result.board.slug);
  toast(t('boardImported',result.board.name),{icon:'send'});
 }
 const tasks=(board:Board)=>t(...counted('boardTasks',board.total));
 const row=(board:Board)=><li key={board.slug} className={`bsw__row${board.slug===choice?' is-current':''}`}>
  <button type="button" className="bsw__pick" aria-current={board.slug===choice?'true':undefined} onClick={()=>{ choose(board.slug); close(); }}>
   <span className="bsw__mark">{board.slug===choice?<ShellIcon name="check"/>:<ShellIcon name="board"/>}</span>
   <span className="bsw__name">{board.name}</span><span className="bsw__n num" title={tasks(board)}><span aria-hidden="true">{board.total}</span><span className="sr-only">{tasks(board)}</span></span>
  </button>
  {manage&&<span className="bsw__acts">
   <button type="button" className="ib ib--sm" aria-label={t('boardRenameAsk',board.name)} title={t('boardRename')} onClick={()=>{ setTarget(board); setName(board.name); setMode('rename'); }}><ShellIcon name="pencil"/></button>
   <button type="button" className="ib ib--sm" aria-label={t('boardExportAsk',board.name)} title={t('boardExport')} onClick={()=>void exportBoard(board)}><ShellIcon name="download"/></button>
   {board.slug!=='default'&&<button type="button" className="ib ib--sm" aria-label={t('boardDeleteAsk',board.name)} title={t('boardDelete')} onClick={()=>{ setTarget(board); setMode('delete'); }}><ShellIcon name="trash"/></button>}
  </span>}
 </li>;
 return <>
  <button ref={opener} type="button" className="chip chip--plain bsw__button" aria-label={current?t('boardSwitcherNamed',current.name):t('boardSwitcher')} aria-haspopup="dialog" aria-expanded={open} onClick={()=>{ setMode('list'); setSaid(''); setOpen(true); }}>
   <ShellIcon name="board"/><span className="bsw__label">{current?.name??t('boardSwitcher')}</span>{current&&<span className="bsw__n num">{current.total}</span>}<ShellIcon name="chevronDown"/>
  </button>
  {open&&<dialog ref={box} className="gw modal modal--sm cf-dlg bsw" aria-labelledby={titleId} onClose={close} onClick={event=>{ if(event.target===event.currentTarget) close(); }}>
   <div className="bsw__head"><h2 id={titleId}>{mode==='delete'&&target?t('boardDeleteTitle',target.name):t(heads[mode])}</h2><button type="button" className="ib" aria-label={t('close')} title={t('close')} onClick={close}><ShellIcon name="x"/></button></div>
   {mode==='list'&&<>
    {boards===null&&<p role="status" className="bsw__note">{t('boardReadingList')}</p>}
    {failed&&<p role="alert" className="bsw__note">{t('boardListFailed')} <button type="button" className="link-btn" onClick={()=>void readList()}>{t('tryAgain')}</button></p>}
    {said&&<p role="alert" className="bsw__note">{said}</p>}
    {boards&&<ul className="bsw__list" aria-label={t('boardSwitcher')}>{boards.map(row)}</ul>}
    {manage&&<div className="bsw__more">
     <button type="button" className="btn btn--secondary btn--sm" onClick={()=>{ setName(''); setSlug(''); setTouchedSlug(false); setSaid(''); setMode('new'); }}><ShellIcon name="plus"/><span>{t('boardNew')}</span></button>
     <button type="button" className="btn btn--secondary btn--sm" onClick={()=>{ setFile(null); setSaid(''); setMode('import'); }}><ShellIcon name="send"/><span>{t('boardImport')}</span></button>
    </div>}
    {plan&&<PlanLine href={plan}/>}
   </>}
   {mode==='new'&&<form className="bsw__form" onSubmit={make}>
    <label htmlFor="bsw-name">{t('boardName')}</label>
    <input ref={first} id="bsw-name" name="name" value={name} maxLength={80} required onChange={event=>{ setName(event.target.value); if(!touchedSlug) setSlug(slugOf(event.target.value)); }}/>
    <label htmlFor="bsw-slug">{t('boardAddress')}</label>
    <input id="bsw-slug" name="slug" value={slug} maxLength={64} required pattern="[a-z0-9][a-z0-9_\-]{0,63}" onChange={event=>{ setTouchedSlug(true); setSlug(event.target.value.toLowerCase()); }}/>
    {said&&<p role="alert" className="bsw__note">{said}</p>}
    <div className="bsw__buttons"><button type="button" className="btn btn--secondary btn--sm" onClick={reset}>{t('cancel')}</button>
     <button type="submit" className="btn btn--primary btn--sm" disabled={busy||!name.trim()||!slug}>{t('boardMake')}</button></div>
   </form>}
   {mode==='rename'&&target&&<form className="bsw__form" onSubmit={rename}>
    <label htmlFor="bsw-rename">{t('boardName')}</label>
    <input ref={first} id="bsw-rename" value={name} maxLength={80} required onChange={event=>setName(event.target.value)}/>
    {said&&<p role="alert" className="bsw__note">{said}</p>}
    <div className="bsw__buttons"><button type="button" className="btn btn--secondary btn--sm" onClick={reset}>{t('cancel')}</button>
     <button type="submit" className="btn btn--primary btn--sm" disabled={busy||!name.trim()}>{t('boardRenameGo')}</button></div>
   </form>}
   {mode==='delete'&&target&&<div className="bsw__form" role="alertdialog" aria-labelledby={titleId}>
    <p>{t('boardDeleteWhat')}</p>
    {said&&<p role="alert" className="bsw__note">{said}</p>}
    <div className="bsw__buttons"><button type="button" className="btn btn--secondary btn--sm" onClick={reset}>{t('cancel')}</button>
     <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={()=>void remove()}>{t('boardDeleteGo')}</button></div>
   </div>}
   {mode==='import'&&<form className="bsw__form" onSubmit={importBoard}>
    <label htmlFor="bsw-file">{t('boardFile')}</label>
    <input ref={first} id="bsw-file" type="file" accept=".tar.gz,.tgz,application/gzip" onChange={event=>setFile(event.target.files?.[0]??null)}/>
    {said&&<p role="alert" className="bsw__note">{said}</p>}
    <div className="bsw__buttons"><button type="button" className="btn btn--secondary btn--sm" onClick={reset}>{t('cancel')}</button>
     <button type="submit" className="btn btn--primary btn--sm" disabled={busy||!file}>{t('boardImportGo')}</button></div>
   </form>}
  </dialog>}
 </>;
}

// "Work for a Member goes on the Plan board.", its last words a link to it.
function PlanLine({href}:{href:string}) {
 const {t}=useI18n();
 const parts=t('boardAboutPlan','{0}').split('{0}');
 return <p className="board-plan bsw__plan"><ShellIcon name="calendar"/><span>{parts.flatMap((part,at)=>at?[<Link key={at} href={href}>{t('planBoard')}</Link>,part]:[part])}</span></p>;
}
