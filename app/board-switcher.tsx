'use client';
import { readOrder } from '@/lib/read-order';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { isolate } from '@/lib/bidi';
import { ShellIcon } from '@/components/shell-icon';
import { counted } from '@/lib/i18n.mjs';
import { toast } from '@/app/toast';
import { chooseBoard, useBoardChoice } from '@/app/board-read';
import { pinnedBoards, tellBoards, useKept, type BoardInfo, type BoardList } from '@/app/board-kept';
import { BoardMark } from '@/app/board-tabs';
import Link from '@/lib/link';

// The board switcher (#2162): the Engine's boards, each by its name and how many Tasks it holds, with the one this
// browser chose marked. A choice is kept in this browser alone and sent as `board` on every Kanban call; gtmworks never
// switches the Engine's current board. Every Member pins the boards they want as tabs (app/board-tabs.tsx, #4908), in this
// browser alone. An Administrator or a Manager also makes, changes, archives, exports and imports a board here; every other
// Role reads the list alone, and the server refuses each act from them before the Engine is asked. Archiving asks once, says
// what becomes of the board and offers its export first; no route of the Engine brings an archived board back.
type Board=BoardInfo;
type Mode='list'|'new'|'edit'|'archive'|'import'|'imported';
type Imported={board:Board,renamed:{from:string,to:string}|null,warnings:{kind:'files'|'triage'|'other',count:number}[]};
// The dialog's one heading names the step it is on (#4457); an archive's names its board.
const heads={list:'boardSwitcher',new:'boardNew',edit:'boardEdit',archive:'boardArchive',import:'boardImport',imported:'boardImport'} as const;
type Fields={description:string,icon:string,folder:string,project:string};
const noFields:Fields={description:'',icon:'',folder:'',project:''};
const fieldsOf=(board:Board):Fields=>({description:board.description??'',icon:board.icon??'',folder:board.folder??'',project:board.project?.id??''});
const slugOf=(name:string)=>name.trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,64);

// `plan`: the Plan board's address where the Company has the Add-on on; the list ends with where work for a Member goes
// (#2984, wish #3075; in the new layout the switcher's last line, #3705). `onSwitch`: the address goes to the board chosen. `listing`: the
// address is the boards' list (#5171), where the last board's tab was closed, so it is open until a board is chosen or it is closed, which `listed` tells.
export default function BoardSwitcher({company,manage,onChanged,onSwitch,plan=null,listing=false,listed}:{company:string,manage:boolean,onChanged?:()=>void,plan?:string|null,onSwitch?:(board:string,how?:{gone?:boolean,keeps?:boolean})=>void,listing?:boolean,listed?:()=>void}) {
 const {t}=useI18n();
 const choice=useBoardChoice(company);
 const [opened,setOpen]=useState(false); const open=opened||listing; const [boards,setBoards]=useState<Board[]|null>(null); const [readFor,setReadFor]=useState(''); const [failed,setFailed]=useState(false);
 const [mode,setMode]=useState<Mode>('list'); const [busy,setBusy]=useState(false); const [said,setSaid]=useState('');
 const [name,setName]=useState(''); const [slug,setSlug]=useState(''); const [target,setTarget]=useState<Board|null>(null); const [file,setFile]=useState<File|null>(null);
 const [touchedSlug,setTouchedSlug]=useState(false); const [fields,setFields]=useState<Fields>(noFields); const [openNow,setOpenNow]=useState(true);
 const [projects,setProjects]=useState<{id:string,name:string}[]>([]); const [came,setCame]=useState<Imported|null>(null); const pins=useKept(pinnedBoards,company);
 const box=useRef<HTMLDialogElement>(null); const opener=useRef<HTMLButtonElement>(null); const first=useRef<HTMLInputElement>(null);
 const titleId=useId(); const current=boards?.find(board=>board.slug===choice)??null;

 // Read as the page draws, on each choice and after each change, so two are often out at once: a list asked before a board
 // was made does not hold it, and drawn last it would send the person back to the default board (#4455).
 const [reads]=useState(readOrder);
 async function readList() {
  const taken=await reads.take(signal=>fetch(`/api/board/boards?company=${encodeURIComponent(company)}&board=${encodeURIComponent(choice)}`,{cache:'no-store',signal})
   // The answer is read whole either way, so a refused read leaves no response open behind it (as app/board-read.ts does).
   .then(async response=>{ const body=await response.json().catch(()=>null) as Partial<BoardList>|null; return response.ok&&Array.isArray(body?.boards)?{...body,boards:body.boards}:null; }));
  if(taken) setFailed(!taken.answer);
  if(taken?.answer) { setBoards(taken.answer.boards); setReadFor(choice); setProjects(taken.answer.projects??[]); tellBoards(company,taken.answer); }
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
 const switched=useRef(onSwitch); useEffect(()=>{ switched.current=onSwitch; });
 // A chosen board the Engine no longer has (deleted elsewhere, or a stale address) falls back to the default board. The list read since
 // it was chosen says so: one read before does not name a board another window made (#5171).
 useEffect(()=>{
  if(!boards||!boards.length||readFor!==choice) return;
  if(boards.some(board=>board.slug===choice)) return;
  const next=boards.find(board=>board.slug==='default')?.slug??boards[0].slug;
  chooseBoard(company,next); if(!listing) switched.current?.(next,{gone:true,keeps:true});
 },[boards,readFor,choice,company,listing]);
 // The person went to another board: a Task open beside the board they left closes, as it is not on this one (#3821).
 const choose=(slug:string,gone=false)=>{ if(slug===choice) return; chooseBoard(company,slug); if(!gone||!listing) onSwitch?.(slug,{gone}); };
 useLayoutEffect(()=>{ if(open&&mode!=='list') first.current?.focus(); },[open,mode]);
 const close=()=>{ if(listing) listed?.(); setOpen(false); setMode('list'); setSaid(''); setName(''); setSlug(''); setTarget(null); setFile(null); setTouchedSlug(false); setCame(null); opener.current?.focus(); };
 const again=async()=>{ reads.fence(); await readList(); onChanged?.(); };
 // A list that could not be read again still keeps the board just made, so the fallback above does not put the old board back.
 const keep=(made:Board)=>setBoards(now=>now?.some(board=>board.slug===made.slug)?now:[...(now??[]),made]);
 const reset=()=>{ setMode('list'); setSaid(''); setTarget(null); setFile(null); setCame(null); };
 async function call(method:'POST'|'PATCH'|'DELETE',path:string,body:object) {
  setBusy(true); setSaid('');
  const answer=await fetch(`/api/board/boards${path}?company=${encodeURIComponent(company)}&board=${encodeURIComponent(choice)}`,
   {method,headers:{'Content-Type':'application/json'},body:JSON.stringify({company,...body})}).catch(()=>null);
  const result=await answer?.json().catch(()=>null) as {board?:Board,error?:string}|null;
  setBusy(false);
  if(!answer?.ok) { setSaid(t(result?.error==='boardSlugTaken'||result?.error==='boardFolderInvalid'?result.error:'boardActFailed')); return null; }
  return result;
 }
 async function make(event:FormEvent) {
  event.preventDefault();
  const made=await call('POST','',{slug,name,...fields});
  if(!made?.board) return;
  await again(); keep(made.board);
  if(openNow) { close(); choose(made.board.slug); } else reset();
  toast(t('boardMade',made.board.name),{icon:'board'});
 }
 // Only what was changed is sent: a Project chosen brings its own folder, which the folder as it stood would put back.
 async function edit(event:FormEvent) {
  event.preventDefault();
  if(!target) return;
  const was=fieldsOf(target);
  const changed=Object.fromEntries(Object.entries(fields).filter(([key,value])=>value.trim()!==was[key as keyof Fields]));
  const edited=await call('PATCH','',{board:target.slug,name,was:target.name,...changed});
  if(!edited?.board) return;
  await again(); reset();
  toast(t('boardEdited',edited.board.name),{icon:'pencil'});
 }
 async function archive() {
  if(!target) return;
  const gone=await call('DELETE','',{board:target.slug,name:target.name});
  if(!gone) return;
  if(pins.includes(target.slug)) pinnedBoards.write(company,pins.filter(pin=>pin!==target.slug));
  await again(); reset();
  if(target.slug===choice) choose('default',true);
  toast(t('boardArchivedNow',target.name),{icon:'archive'});
 }
 const pin=(board:Board)=>pinnedBoards.write(company,pins.includes(board.slug)?pins.filter(one=>one!==board.slug):[...pins,board.slug]);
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
  const result=await answer?.json().catch(()=>null) as Partial<Imported>&{error?:string}|null;
  setBusy(false);
  if(!answer?.ok||!result?.board) { setSaid(t(result?.error==='boardFileTooLarge'?'boardFileTooLarge':'boardActFailed')); return; }
  await again(); keep(result.board);
  reset(); choose(result.board.slug);
  // What the Engine changed on the way in stays until it is read: another address, files left out, Tasks put in Triage.
  if(result.renamed||result.warnings?.length) { setCame({board:result.board,renamed:result.renamed??null,warnings:result.warnings??[]}); setMode('imported'); }
  else toast(t('boardImported',result.board.name),{icon:'send'});
 }
 const tasks=(board:Board)=>t(...counted('boardTasks',board.total));
 const row=(board:Board)=><li key={board.slug} className={`bsw__row${board.slug===choice?' is-current':''}`}>
  <button type="button" className="bsw__pick" aria-current={board.slug===choice?'true':undefined} onClick={()=>{ choose(board.slug); close(); }}>
   <span className="bsw__mark">{board.slug===choice?<ShellIcon name="check"/>:<BoardMark board={board}/>}</span>
   <span className="bsw__name"><bdi>{board.name}</bdi>{board.description&&<span className="bsw__about" dir="auto">{board.description}</span>}</span><span className="bsw__n num" title={tasks(board)}><span aria-hidden="true">{board.total}</span><span className="sr-only">{tasks(board)}</span></span>
  </button>
  <span className="bsw__acts">
   <button type="button" className={`ib ib--sm${pins.includes(board.slug)?' is-on':''}`} aria-pressed={pins.includes(board.slug)} aria-label={t('boardPinAsk',board.name)} title={t('boardPin')} onClick={()=>pin(board)}><ShellIcon name="pin"/></button>
   {manage&&<><button type="button" className="ib ib--sm" aria-label={t('boardEditAsk',board.name)} title={t('boardEdit')} onClick={()=>{ setTarget(board); setName(board.name); setFields(fieldsOf(board)); setSaid(''); setMode('edit'); }}><ShellIcon name="pencil"/></button>
   <button type="button" className="ib ib--sm" aria-label={t('boardExportAsk',board.name)} title={t('boardExport')} onClick={()=>void exportBoard(board)}><ShellIcon name="download"/></button>
   {board.slug!=='default'&&<button type="button" className="ib ib--sm" aria-label={t('boardArchiveAsk',board.name)} title={t('boardArchive')} onClick={()=>{ setTarget(board); setSaid(''); setMode('archive'); }}><ShellIcon name="archive"/></button>}</>}
  </span>
 </li>;
 const field=(key:keyof Fields)=>({value:fields[key],onChange:(event:{target:{value:string}})=>setFields(now=>({...now,[key]:event.target.value}))});
 // What a board has beside its name (#4908), the same in a new board and in its settings.
 const more=<>
  <label htmlFor="bsw-icon">{t('boardIcon')}</label><input id="bsw-icon" className="bsw__icon" autoComplete="off" maxLength={16} {...field('icon')}/>
  <label htmlFor="bsw-about">{t('boardDescription')}</label><input id="bsw-about" dir="auto" autoComplete="off" maxLength={300} {...field('description')}/>
  {projects.length>0&&<><label htmlFor="bsw-project">{t('boardProject')}</label><select id="bsw-project" className="set-input" {...field('project')}><option value="">{t('boardNoProject')}</option>{projects.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}</select></>}
  <label htmlFor="bsw-folder">{t('boardFolder')}</label><input id="bsw-folder" dir="ltr" autoComplete="off" spellCheck={false} maxLength={1000} {...field('folder')}/></>;
 const importWords={files:'boardImportFiles',triage:'boardImportTriage',other:'boardImportOther'} as const;
 return <>
  <button ref={opener} type="button" className="chip chip--plain bsw__button" aria-label={current?t('boardSwitcherNamed',current.name):t('boardSwitcher')} aria-haspopup="dialog" aria-expanded={open} onClick={()=>{ setMode('list'); setSaid(''); setOpen(true); }}>
   {current?<BoardMark board={current}/>:<ShellIcon name="board"/>}<span className="bsw__label">{current?.name??t('boardSwitcher')}</span>{current&&<span className="bsw__n num">{current.total}</span>}<ShellIcon name="chevronDown"/>
  </button>
  {open&&<dialog ref={box} className="gw modal modal--sm cf-dlg bsw" aria-labelledby={titleId} onClose={close} onClick={event=>{ if(event.target===event.currentTarget) close(); }}>
   <div className="bsw__head"><h2 id={titleId}>{mode==='archive'&&target?isolate(t('boardArchiveTitle',target.name),false):t(heads[mode])}</h2><button type="button" className="ib" aria-label={t('close')} title={t('close')} onClick={close}><ShellIcon name="x"/></button></div>
   {mode==='list'&&<>
    {boards===null&&<p role="status" className="bsw__note">{t('boardReadingList')}</p>}
    {failed&&<p role="alert" className="bsw__note">{t('boardListFailed')} <button type="button" className="link-btn" onClick={()=>void readList()}>{t('tryAgain')}</button></p>}
    {said&&<p role="alert" className="bsw__note">{said}</p>}
    {boards&&<ul className="bsw__list" aria-label={t('boardSwitcher')}>{boards.map(row)}</ul>}
    {manage&&<div className="bsw__more">
     <button type="button" className="btn btn--secondary btn--sm" onClick={()=>{ setName(''); setSlug(''); setTouchedSlug(false); setFields(noFields); setOpenNow(true); setSaid(''); setMode('new'); }}><ShellIcon name="plus"/><span>{t('boardNew')}</span></button>
     <button type="button" className="btn btn--secondary btn--sm" onClick={()=>{ setFile(null); setSaid(''); setMode('import'); }}><ShellIcon name="send"/><span>{t('boardImport')}</span></button>
    </div>}
    {plan&&<PlanLine href={plan}/>}
   </>}
   {mode==='new'&&<form className="bsw__form" onSubmit={make}>
    <label htmlFor="bsw-name">{t('boardName')}</label>
    <input ref={first} id="bsw-name" name="name" value={name} maxLength={80} required onChange={event=>{ setName(event.target.value); if(!touchedSlug) setSlug(slugOf(event.target.value)); }}/>
    <label htmlFor="bsw-slug">{t('boardAddress')}</label>
    <input id="bsw-slug" name="slug" value={slug} maxLength={64} required pattern="[a-z0-9][a-z0-9_\-]{0,63}" onChange={event=>{ setTouchedSlug(true); setSlug(event.target.value.toLowerCase()); }}/>
    {more}
    <label className="bsw__check"><input type="checkbox" checked={openNow} onChange={event=>setOpenNow(event.target.checked)}/><span>{t('boardOpenNow')}</span></label>
    {said&&<p role="alert" className="bsw__note">{said}</p>}
    <div className="bsw__buttons"><button type="button" className="btn btn--secondary btn--sm" onClick={reset}>{t('cancel')}</button>
     <button type="submit" className="btn btn--primary btn--sm" disabled={busy||!name.trim()||!slug}>{t('boardMake')}</button></div>
   </form>}
   {mode==='edit'&&target&&<form className="bsw__form" onSubmit={edit}>
    <label htmlFor="bsw-edit">{t('boardName')}</label>
    <input ref={first} id="bsw-edit" value={name} maxLength={80} required onChange={event=>setName(event.target.value)}/>
    {more}
    {said&&<p role="alert" className="bsw__note">{said}</p>}
    <div className="bsw__buttons"><button type="button" className="btn btn--secondary btn--sm" onClick={reset}>{t('cancel')}</button>
     <button type="submit" className="btn btn--primary btn--sm" disabled={busy||!name.trim()}>{t('boardEditGo')}</button></div>
   </form>}
   {mode==='archive'&&target&&<div className="bsw__form" role="alertdialog" aria-labelledby={titleId}>
    <p>{t('boardArchiveWhat')}</p>
    {/* The Engine's archive ends no Run (remove_board), and the Agent's own handing in is then refused. */}
    {!!target.running&&<p className="bsw__note">{t(target.running===1?'boardArchiveAgentOn':'boardArchiveAgentsOn',target.running)}</p>}
    {said&&<p role="alert" className="bsw__note">{said}</p>}
    <div className="bsw__buttons"><button type="button" className="btn btn--secondary btn--sm" onClick={reset}>{t('cancel')}</button>
     <button type="button" className="btn btn--secondary btn--sm" disabled={busy} onClick={()=>void exportBoard(target)}><ShellIcon name="download"/><span>{t('boardExport')}</span></button>
     <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={()=>void archive()}>{t('boardArchiveGo')}</button></div>
   </div>}
   {mode==='imported'&&came&&<div className="bsw__form" role="status">
    <p>{isolate(t('boardImported',came.board.name),false)}</p>
    {came.renamed&&<p>{t('boardImportRenamed',came.renamed.from,came.renamed.to)}</p>}
    {came.warnings.map((warning,at)=><p key={at}>{warning.kind==='other'?t('boardImportOther'):t(...counted(importWords[warning.kind],warning.count))}</p>)}
    <div className="bsw__buttons"><button type="button" className="btn btn--primary btn--sm" onClick={close}>{t('close')}</button></div>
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
