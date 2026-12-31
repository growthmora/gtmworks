'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { focusBack, useFocusNext } from './while-saving';
import { useI18n } from '@/lib/i18n-client';
import { directionOf, named, OwnWords } from '@/lib/bidi';
import Link from '@/lib/link';
import { sendAct } from '@/lib/within-limit';
import { ShellIcon } from '@/components/shell-icon';
import { toast } from '@/app/toast';
import { useSaidWhen } from '@/app/agent-made';
import { agentPageHref } from '@/lib/agent-page.mjs';
import type { BoardChoices, BoardPermission, PermittedRoutine } from '@/lib/whiteboard-permissions.mjs';
import type { StandingPermission } from '@/lib/standing-permissions.mjs';
import { PartUnread, usePart } from './agent-details-parts';
import { StandingPermissions } from './standing-permissions';

// The whiteboards an Administrator lets an Agent's Routines use (#5427, ADR 0100), in its "Standing permissions" beside what it may do
// without asking (app/standing-permissions.tsx). Whoever sees the Agent reads the rows; an Administrator takes one back, and on the
// Agent's page (`adds`) gives one: the form says, before it is confirmed, what the Agent may do with what it reads and who can read
// its Routines' runs. A Routine that changed since is refused by the server and says so here until the giver allows it again.
type Read={adds:boolean,permissions:BoardPermission[],choices?:BoardChoices};
const readOf=(body:unknown)=>{ const read=body as Partial<Read>|null; return Array.isArray(read?.permissions)?read as Read:null; };
const choicesOf=(body:unknown)=>{ const choices=readOf(body)?.choices; return choices&&Array.isArray(choices.boards)?choices:null; };
const route='/api/agent-permissions/whiteboard';
// An act asks the Engine twice, for the Routines and for what they run.
const actWithin=60_000;
type Place={company:string,agent:string,name:string,slug:string,owner:boolean};

/** The part to draw inside the section, or null when there is nothing to say: no permission, and none this reader may give here. */
export function useBoardPermissions({adds,...place}:Place&{adds:boolean}) {
 const {t}=useI18n(); const {company,agent}=place;
 const [read,again,asking]=usePart(`${route}?${new URLSearchParams({company,agent})}`,readOf);
 if(read.state==='loading') return null;
 if(read.state==='failed') return place.owner&&adds?<PartUnread words={t('permUnread')} again={again} asking={asking}/>:null;
 const mayAdd=adds&&place.owner&&read.value.adds;
 return read.value.permissions.length||mayAdd?<BoardPermissions {...place} mayAdd={mayAdd} permissions={read.value.permissions} again={again}/>:null;
}

const permissionsOf=(body:unknown)=>{ const read=body as {permissions?:unknown}; return Array.isArray(read?.permissions)?read.permissions as StandingPermission[]:null; };
const none:StandingPermission[]=[];
// The Agent's standing permissions (#166) close the Activity tab; while they are read, and when they cannot be, nothing
// is drawn there, as a profile with none draws nothing. One is given on the Agent's page, not here.
export function AgentPermissionsPart({canRevoke,...place}:Place&{canRevoke:boolean}) {
 const [read]=usePart(`/api/agent-permissions?company=${place.company}&agent=${place.agent}`,permissionsOf);
 const boards=useBoardPermissions({...place,adds:false}); const entries=read.state==='found'?read.value:none;
 if(!entries.length&&!boards) return null;
 return <StandingPermissions company={place.company} agent={place.agent} permissions={entries} canRevoke={canRevoke} returnTo="dp-settings" boards={boards}/>;
}

function BoardPermissions({company,agent,name,slug,owner,mayAdd,permissions,again}:Place&{mayAdd:boolean,permissions:BoardPermission[],again:()=>void}) {
 const {t}=useI18n();
 const [open,setOpen]=useState(false); const [failed,setFailed]=useState<{at:string,word:string}|null>(null);
 const acting=useRef(false); const [busy,setBusy]=useState(false); const add=useRef<HTMLButtonElement>(null);
 // The form closes to the button that opened it, and the keyboard goes back with it.
 const focusNext=useFocusNext(); const addButton=()=>add.current;
 const act=async(at:string,body:Record<string,unknown>,done:string)=>{
  if(acting.current) return false;
  acting.current=true; setBusy(true); setFailed(null);
  const came=await sendAct<{error:string}>(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent,...body})},actWithin).catch(()=>null);
  acting.current=false; setBusy(false);
  // Read again whatever came: with no answer it may be done, and a refusal may say that the row is not as it is drawn.
  again();
  if(came?.ok) { toast(t(done)); return true; }
  setFailed({at,word:came?.body.error??'permissionFailed'}); return false;
 };
 return <div className="bp">
  {permissions.length>0&&<ul className="panel-card">{permissions.map(permission=><Row key={permission.id} {...{permission,slug,agent,owner,busy}} failed={failed?.at===permission.id?failed.word:null}
   onAgain={routine=>act(permission.id,{action:'again',permission:permission.id,routine:{id:routine.id,print:routine.print}},'permAllowedAgain')}
   onTake={async()=>{ if(await act(permission.id,{action:'take back',permission:permission.id},'permTaken')) add.current?.focus(); }}/>)}</ul>}
  {mayAdd&&(open?<AddForm {...{company,agent,name,slug,busy}} failed={failed?.at==='add'?failed.word:null} onCancel={()=>{ focusNext(addButton); setFailed(null); setOpen(false); }}
    onGive={async given=>{ if(await act('add',{action:'give',...given},'permGiven')) { focusNext(addButton); setOpen(false); } }}/>
   :<button ref={add} type="button" className="btn btn--secondary btn--sm bp-add" onClick={()=>setOpen(true)}><ShellIcon name="plus"/><span>{t('permAdd')}</span></button>)}
 </div>;
}

function Fault({word}:{word:string|null}) { const {t}=useI18n(); return word&&<span className="set-err" role="alert">{t(`permFault.${word}`)}</span>; }

function Row({permission,slug,agent,owner,busy,failed,onAgain,onTake}:{permission:BoardPermission,slug:string,agent:string,owner:boolean,busy:boolean,failed:string|null,onAgain:(routine:PermittedRoutine)=>void,onTake:()=>void}) {
 const {t}=useI18n(); const title=permission.title||t('permBoardUntitled');
 const what=permission.board?named(t,'permBoard',title):named(t,'permBoardPrivate',permission.given_by);
 return <li className="panel-row bp-row" data-permission={permission.id}>
  <span className="panel-row__icon"><ShellIcon name="branch"/></span>
  <span className="panel-row__text">
   <span className="panel-row__t">{permission.board?<Link className="link-btn" href={`/c/${slug}/work/whiteboards/${permission.board}`}>{what}</Link>:what} <span className="badge">{t(permission.writes?'permWrite':'permRead')}</span></span>
   <ul className="bp-routines">{permission.routines.map(routine=><li key={routine.id} data-routine={routine.id} data-state={routine.state}>
    <span className="panel-row__d">{routine.name!==null?<Link className="link-btn" href={agentPageHref(slug,agent,'routines')}>{named(t,'permRoutineIn',routine.name)}</Link>:t(routine.state==='gone'?'permRoutineGone':'permRoutineUnread')}</span>
    {routine.state==='changed'&&<span className="bp-changed"><span className="set-err">{permission.mine?t('permRoutineChanged'):named(t,'permRoutineChangedOther',permission.given_by)}</span>
     {owner&&permission.mine&&<button type="button" className="btn btn--secondary btn--sm" disabled={busy} aria-label={t('permAgainLabel',routine.name)} onClick={()=>onAgain(routine)}>{t('permAgain')}</button>}</span>}
   </li>)}</ul>
   {permission.words&&<span className="panel-row__d bp-words">{named(t,'permWords',permission.words)}</span>}
   <Dates by={permission.given_by} at={permission.given_at} used={permission.last_used_at}/>
   <Fault word={failed}/></span>
  {owner&&<button type="button" className="link-btn bp-take" disabled={busy} aria-label={permission.board?t('permTakeBackLabel',title):t('permTakeBack')} onClick={onTake}>{t('permTakeBack')}</button>}
 </li>;
}
function Dates({by,at,used}:{by:string,at:string,used:string|null}) {
 const {t}=useI18n(); const {zone,when}=useSaidWhen(at);
 return <span className="panel-row__d sp-by" data-utc={zone}>{named(t,'agentPermissionAllowedBy',by,when)} · {used?<Used at={used}/>:t('permUnused')}</span>;
}
function Used({at}:{at:string}) { const {t}=useI18n(); const {when}=useSaidWhen(at); return <>{t('permUsed',when)}</>; }

type Given={board:string,writes:boolean,words:string,routines:{id:string,print:string}[]};
function AddForm({company,agent,name,slug,busy,failed,onCancel,onGive}:{company:string,agent:string,name:string,slug:string,busy:boolean,failed:string|null,onCancel:()=>void,onGive:(given:Given)=>void}) {
 const {t}=useI18n();
 const [read,again,asking]=usePart(`${route}?${new URLSearchParams({company,agent,choices:'1'})}`,choicesOf);
 const [board,setBoard]=useState(''); const [writes,setWrites]=useState(false); const [picked,setPicked]=useState<string[]>([]); const [words,setWords]=useState('');
 // The button that opened this form left with the press: the keyboard goes to the first choice once the choices are read,
 // or to Cancel where there is nothing to choose.
 const first=useRef<HTMLSelectElement>(null); const out=useRef<HTMLButtonElement>(null);
 useEffect(()=>{ if(read.state!=='loading') focusBack(first.current??out.current); },[read.state]);
 const cancel=<button ref={out} type="button" className="btn btn--secondary btn--sm" onClick={onCancel}>{t('cancel')}</button>;
 const stop=(line:ReactNode)=><div className="ag-setup bp-form">{line}<div className="panel-form__row">{cancel}</div></div>;
 if(read.state==='loading') return stop(<p className="muted t-12" role="status">{t('permLoading')}</p>);
 if(read.state==='failed') return stop(<PartUnread words={t('permUnread')} again={again} asking={asking}/>);
 const {boards,readers,routines}=read.value;
 if(!routines) return stop(<PartUnread words={t('permChoicesUnread')} again={again} asking={asking}/>);
 if(!routines.length) return stop(<p>{named(t,'permNoRoutine',name)} <Link className="link-btn" href={agentPageHref(slug,agent,'routines')}>{t('permMakeRoutine')}</Link></p>);
 if(!boards.length) return stop(<p>{t('permNoBoard')}</p>);
 // What the person sees is what is allowed: the print of each Routine as this form read it.
 const chosen=routines.filter(routine=>picked.includes(routine.id));
 const give=()=>onGive({board,writes,words:words.trim(),routines:chosen.map(({id,print})=>({id,print}))});
 // A refusal may be of a Routine that changed since the form was read, so its next press sends what is there now.
 const moved=failed==='permissionRoutineMoved';
 return <form className="ag-setup bp-form" aria-label={t('permAdd')} onSubmit={event=>{ event.preventDefault(); if(!busy&&board&&chosen.length) give(); }}>
  <p className="ag-setup__t">{named(t,'permAddTitle',name)}</p>
  <label className="set-field"><span className="set-label">{t('permWhich')}</span>
   <select ref={first} className="set-input" value={board} onChange={event=>setBoard(event.target.value)}><option value="" disabled>{t('permWhichPick')}</option>
    {boards.map(each=><option key={each.id} value={each.id} dir={directionOf(each.title,'ltr')}>{each.shared?t('permShared',each.title||t('permBoardUntitled')):each.title||t('permBoardUntitled')}</option>)}</select></label>
  <fieldset className="rt-skills"><legend className="set-label">{t('permWhat')}</legend>{[false,true].map(change=><label key={String(change)} className="rt-skill"><input type="radio" name={`bp-writes-${agent}`} checked={writes===change} onChange={()=>setWrites(change)}/>
   <span className="rt-skill__text"><span className="rt-skill__name">{t(change?'permWrite':'permRead')}</span><span className="rt-skill__d">{t(change?'permWriteHint':'permReadHint')}</span></span></label>)}</fieldset>
  <fieldset className="rt-skills"><legend className="set-label">{t('permIn')}</legend><p className="bp-hint">{t('permInHint')}</p>{routines.map(routine=><label key={routine.id} className="rt-skill"><input type="checkbox" checked={picked.includes(routine.id)} onChange={event=>setPicked(event.target.checked?[...picked,routine.id]:picked.filter(id=>id!==routine.id))}/>
   <span className="rt-skill__text"><OwnWords className="rt-skill__name" text={routine.name}/></span></label>)}</fieldset>
  <label className="set-field"><span className="set-label">{t('permWhen')}</span><textarea className="set-input set-textarea" dir="auto" rows={2} maxLength={2000} value={words} data-pasted="words" placeholder={t('permWhenPlaceholder')} onChange={event=>setWords(event.target.value)}/></label>
  <div className="bp-tells"><p>{named(t,'permTells',name)}</p><p>{named(t,'permReaders',readers.map(reader=>`\u2068${reader}\u2069`).join(', '))}</p><p>{t('permSteer')}</p></div>
  <Fault word={failed}/>{moved&&<button type="button" className="link-btn" onClick={again}>{t('tryAgain')}</button>}
  <div className="panel-form__row">{cancel}<button type="submit" className="btn btn--primary btn--sm" disabled={busy||!board||!chosen.length} aria-busy={busy||undefined}>{t('permConfirm')}</button></div>
 </form>;
}
