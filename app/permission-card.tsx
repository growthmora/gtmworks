'use client';
// What an Agent's Run asks to be allowed to do before it does it (#163; design-reference: cardHTML's approval branch,
// OUTCOME, kvHTML, waitLineHTML, decide): the tile, the Engine's description as the title (a plain sentence when it gives
// none, never the command, #4167), the command as a row folded behind Show all (its line breaks, code font and
// left-to-right direction, #4167), and "Don't allow", "Always allow" and "Allow once" as far as the Engine offers them
// and the person's role may send them. Someone who may not decide sees the reference's wait line instead. Decided: the
// outcome and its time; a Team chat's past request allowed, the Engine keeping no choice, "Allowed" and its time (#2834).
// Closed: the Engine stopped waiting before an answer reached it. The Engine names no app, so the
// tile is the reference's plain one; its words keep their own direction, and the card follows the interface's, as the
// reference's approval card does. The reference's line under the title has no source in the Engine and is not drawn.
// A tool's call a rule holds (#5144) is titled by its App and tool, with every argument on a line of its own in the command's place;
// when only the Engine's cut text is known, a line under it says so.
// A build an Agent asks for (#5027, ADR 0089) says what will start in a sentence of the interface's own around the issue's name, with
// the issue as a link in the command's place, and whom it waits for when this person may not allow it.
// `permission-<id>` is where "Waiting on you" opens it (#165).
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { AppTile } from '@/components/app-tile';
import { useI18n } from '@/lib/i18n-client';
import { ReaderTime } from '@/app/agent-made';
import { named } from '@/lib/bidi';
import { buildLink, type BuildAct } from '@/lib/asked-build.mjs';
import type { PermissionChoice, ReplyCard } from '@/lib/conversations';

type PermissionRequest=Extract<ReplyCard,{kind:'permission'}>;
// What the card shows after a press: decided with the choice kept and its time (the first press's, from any tab), or
// closed; `first` says whether this press was the one kept. Else the refusal's message key.
export type PermissionOutcome={state:'decided',choice:PermissionChoice,at:string,first:boolean}|{state:'closed',first:boolean};
export type DecidePermission=(card:number,choice:PermissionChoice)=>Promise<PermissionOutcome|{error:string}>;
// design-reference: justCls. The decided card settles only on the page where it was decided, within this long.
const settling=900;
// `session` (#1484): "For this conversation", offered on a Turn on the Engine's socket.
const labels:Record<PermissionChoice,string>={deny:'permissionDeny',always:'permissionAlways',session:'permissionSession',once:'permissionOnce'};
const outcomes:Record<PermissionChoice,string>={once:'permissionAllowedOnce',session:'permissionAllowedSession',always:'permissionAlwaysAllowed',deny:'permissionNotAllowed'};
const buildAsks:Record<BuildAct,string>={label:'buildAskLabel',words:'buildAskWords',comment:'buildAskComment','sub-issue':'buildAskSubIssue',reopen:'buildAskReopen','coding-agent':'buildAskCodingAgent'};
const plainTile={key:'',mark:'·'};

export function PermissionCard({card,fresh,offered,decide}:{card:PermissionRequest,fresh:boolean,offered:PermissionChoice[],decide?:DecidePermission}) {
 const {t}=useI18n();
 const [pressed,setPressed]=useState<PermissionOutcome|null>(null); const [error,setError]=useState(''); const [just,setJust]=useState(false);
 const [pending,setPending]=useState<PermissionChoice|null>(null); const [all,setAll]=useState(false); const busy=useRef(false);
 const codeId=useId();
 useEffect(()=>{
  if(!just) return;
  const timer=setTimeout(()=>setJust(false),settling);
  return ()=>clearTimeout(timer);
 },[just]);
 // The record has the last word once it has one; until then, what the press was answered. While this page's own press is on
 // its way nothing is shown settled (#3784): the Engine's word that the request settled can reach the page before the press
 // is answered, and the answer comes only once gtmworks recorded the choice (who allowed an Always allow,
 // lib/conversation-steer.ts), so the card never says it is allowed before that record exists.
 const shown=pending?null:card.state==='decided'?{state:'decided' as const,choice:card.choice,at:card.at}:card.state==='closed'?{state:'closed' as const}:card.state==='allowed'?{state:'allowed' as const,at:card.at}:pressed;
 const press=async(choice:PermissionChoice)=>{
  if(busy.current||!decide) return;
  busy.current=true; setPending(choice); setError('');
  const result=await decide(card.id,choice);
  setPending(null);
  if('state' in result) { setPressed(result); setJust(result.first&&result.state==='decided'); }
  else { setError(result.error==='conversationFailed'?'permissionFailed':result.error); busy.current=false; }
 };
 const {build}=card;
 const issue=build?[`${build.repository}#${build.number}`,build.title]:[];
 const title=build?t(buildAsks[build.act],...issue):card.description.trim()||t('permissionRunCommand');
 const command=build?'':card.command.trim();
 const folds=command.length>160||command.split('\n').length>3;
 const line=(icon:'check'|'x'|'clock',words:ReactNode)=><div className="card__outcome"><ShellIcon name={icon}/><span>{words}</span></div>;
 return <div id={`permission-${card.id}`} tabIndex={-1} className={`reply-card reply-card--permission${shown?' is-resolved':''}${just?' is-just':''}${fresh?' card-in':''}`} role="group" aria-label={t('permissionLabel',title)}>
  <div className="card__head"><AppTile app={plainTile} size="lg"/>
   <div className="card__titles"><span className="card__title" dir={build?undefined:'auto'}>{build?named(t,buildAsks[build.act],...issue):title}</span></div></div>
  {build&&<dl className="kv"><div className="kv__row"><dt>{t('buildIssue')}</dt><dd>
   <a className="permission__issue" href={buildLink(build)} target="_blank" rel="noreferrer noopener" referrerPolicy="no-referrer" aria-label={t('buildIssueOpen',issue[0])}><bdi dir="ltr">{issue[0]}</bdi></a></dd></div></dl>}
  {command&&<dl className="kv"><div className="kv__row"><dt>{t(card.tool?'permissionCall':'permissionCommand')}</dt><dd>
   <div className={`pcmd${folds&&!all?' is-folded':''}`} id={codeId}><pre className="pcmd__code" dir="ltr"><code>{command}</code></pre></div>
   {folds&&<button type="button" className="pcmd__more" aria-expanded={all} aria-controls={codeId} onClick={()=>setAll(!all)}>{t(all?'permissionShowLess':'permissionShowAll')}</button>}
   {card.cut&&<p className="pcmd__cut">{t('permissionCut')}</p>}
  </dd></div></dl>}
  {shown?.state==='decided'?line(shown.choice==='deny'?'x':'check',<>{t(outcomes[shown.choice])} · <ReaderTime at={shown.at} orDay/></>)
   // A Team chat's past request the Engine says was allowed, with no choice kept (#2834).
   :shown?.state==='allowed'?line('check',<>{t('permissionAllowed')} · <ReaderTime at={shown.at} orDay/></>)
   :shown?.state==='closed'?line('clock',t('permissionClosed'))
   :<>{decide&&offered.length>0&&<div className="card__actions" aria-busy={pending?true:undefined}>{offered.map(choice=>
    <button key={choice} type="button" className={`btn ${choice==='once'?'btn--primary':'btn--secondary'}`} disabled={!!pending} aria-busy={pending===choice||undefined} onClick={()=>void press(choice)}>{t(labels[choice])}</button>)}</div>}
    {build&&!offered.includes('once')?line('clock',t('buildWaitAdministrator')):!(decide&&offered.length)&&line('clock',t('permissionWaitTeam'))}</>}
  {error&&!shown&&<p className="permission__error" role="alert">{t(error)}</p>}
 </div>;
}
