'use client';
import { readOrder } from '@/lib/read-order';
import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import { named, quoted } from '@/lib/bidi';
import { useEveryBoardCards, useWaitingCards, type BoardCard } from '@/app/board-read';
import { useBack } from '@/app/use-back';
import { AgentsOlder } from '@/app/agents-older';
import { cardAddress } from '@/lib/card-address.mjs';
import { AgentFace } from '@/components/agent-face';
import { agentCounts, agentsWeek, type RoutineWeek } from '@/lib/numbers.mjs';
import { activityLogHref, settingsHref, usageMoney, usageRead, usageTotals } from '@/lib/settings-sections.mjs';
import { partUrl, useSettingsPart } from '@/app/settings-part-read';
import type { UsageRow } from '@/lib/company-app-items';
import { FeedWhen } from '../log/log-client';
import { SettingsReadAgain } from '@/app/settings-read-again';
import { TryAgain } from '@/app/try-again';

// The Numbers page's two panels that read every board of the Company's Engine in the browser (#3284, #3338; ADR 0030,
// ADR 0033), beside what the server drew from gtmworks's own records. gtmworks keeps none of the board: each part reads
// all of it as the sidebar's count, Home and Waiting on you do (app/board-read.ts), one read for all of them, and each
// Card names its board and opens on it. The board this browser chose plays no part.

const face=(agent:{id:string,name:string}|null)=>agent?<span className="lg-face" aria-hidden="true"><AgentFace agent={agent.id} name={agent.name} size={28}/></span>:null;

// "Waiting for your approval": the Cards of every board that wait on the reader, each opening over Waiting on you on its
// own board, then the rows the server drew (`children`, `count` of them). Its count is the sidebar pill's sum; until the
// first read it shows the rows alone with no count, and "Nothing waiting" only once every board has been read. A read that
// failed with nothing kept says so above the rows and counts nothing, never a zero it does not know, and so does a list
// the server could not read (`listUnread`).
export function WaitingPanel({company,slug,writer,count,listUnread=false,children}:{company:string,slug:string,writer:boolean,count:number,listUnread?:boolean,children:ReactNode}) {
 const {t}=useI18n();
 const every=useEveryBoardCards(company);
 const unread=!every.cards&&every.state==='failed';
 const waiting=useWaitingCards(company);
 const cards=unread?undefined:waiting;
 const total=cards===undefined||listUnread?undefined:count+cards.length;
 return <section className="panel panel--wait" aria-labelledby="h-wait"><div className="panel__h"><h2 id="h-wait">{t(writer?'numbersWaitingYou':'numbersWaitingTeam')}</h2><span className="muted num">{total}</span></div>
  {unread&&<p className="wait-empty" role="status"><span><span>{t('numbersBoardUnread')}</span> <TryAgain again={every.reread}/></span></p>}
  {listUnread&&<p className="wait-empty" role="status"><span><span>{t('numbersWaitingUnread')}</span> <SettingsReadAgain/></span></p>}
  {cards?.length||count?<div className="panel-card">{cards?.map(card=><WaitingCard key={`${card.board?.slug??''}:${card.id}`} card={card} slug={slug}/>)}{children}</div>
   :unread||listUnread?null:cards===undefined?<div className="wait-empty" role="status"><span>{t('boardReading')}</span></div>
   :<div className="wait-empty"><b>{t('numbersNothingWaiting')}</b></div>}
 </section>;
}

// The panel's heading says that they wait, so no row says it again.
function WaitingCard({card,slug}:{card:BoardCard,slug:string}) {
 const href=`/c/${slug}/approvals?card=${encodeURIComponent(card.id)}${card.board?`&board=${encodeURIComponent(card.board.slug)}`:''}`;
 return <Link className="panel-row" data-card={card.id} href={href}>{face(card.agent)}
  <span className="panel-row__text"><bdi className="panel-row__t">{card.title}</bdi>{card.agent&&<bdi className="panel-row__d">{card.agent.name}</bdi>}{card.board&&<span className="panel-row__d"><bdi>{card.board.name}</bdi></span>}</span></Link>;
}

// The Agents' own figures for the page's period (#3369, decision 0199, question 4): the Tasks they finished and stopped on from
// the board's one week read (lib/numbers.mjs agentCounts), and the runs and chats, tokens and the Engine's estimated cost
// from the same usage read Settings' Usage makes (the Engine's `total_sessions` counts every session of the profile, a
// Task's or a Routine's Run as well as a Conversation, so it is never called Conversations) (app/settings-part-read.tsx, the `usage` part). A reader who may not open
// Usage is shown none of it, as #32 keeps that screen to the Owner and the Managers; every figure unknown to its read is
// drawn as unavailable, never as a zero. The link opens Usage for the same period.
export function AgentsFigures({company,slug,period,canUsage,asked=0}:{company:string,slug:string,period:'7'|'30',canUsage:boolean,asked?:number}) {
 const {t,locale}=useI18n();
 const read=useSettingsPart<UsageRow[]>(canUsage?partUrl(company,'usage',{period:String(period)}):null,asked,usageRead);
 const every=useEveryBoardCards(company,true);
 // A figure waits blank while its read is on its way, and reads unavailable when the read failed with nothing kept.
 const usageWaiting=read.state==='reading'&&!read.data;
 const totals=read.data?usageTotals(read.data,company):null;
 // A read one profile did not answer is partial: its money and counts are unknown, never a subtotal of the rest (#3369).
 const usage=totals&&totals.unknown===0?totals:null;
 const counts=every.cards?agentCounts(every.cards,every.archivedDone,Number(period)):null;
 const boardFailed=!every.cards&&every.state==='failed';
 const count=(value:number)=>new Intl.NumberFormat(locale).format(value);
 const figure=(name:'finished'|'stopped'|'runs'|'tokens'|'cost',label:string,value:number|null|undefined,money=false)=>{
  const shown=value===undefined?'':value===null?'—':money?usageMoney(value,locale):count(value);
  return <div className="agent-work__figure" data-figure={name} key={name}><dt>{label}</dt>
   <dd className={value===null?'num agent-work__none':'num'} aria-label={value===null?t('unavailable'):undefined}>{shown}</dd></div>;
 };
 if(!canUsage) return null;
 return <section className="panel agent-work" aria-labelledby="h-agents-work">
  <div className="panel__h"><h2 id="h-agents-work">{t('numbersAgentsWork')}</h2>
   <Link className="agents-link" href={settingsHref(slug,'usage',period==='30'?{period:'30'}:{})}>{t('numbersUsageLink')}</Link></div>
  <dl className="agent-work__figures">
   {figure('finished',t('numbersTasksFinished'),counts?counts.finished:boardFailed?null:undefined)}
   {figure('stopped',t('numbersTasksStopped'),counts?counts.stopped:boardFailed?null:undefined)}
   {figure('runs',t('numbersRunsChats'),usage?usage.sessions:totals?null:usageWaiting?undefined:null)}
   {figure('tokens',t('numbersTokens'),usage?usage.tokens:totals?null:usageWaiting?undefined:null)}
   {figure('cost',t('numbersCost'),usage&&usage.cost!==null?usage.cost:usage?null:totals?null:usageWaiting?undefined:null,true)}
  </dl>
 </section>;
}

// How many lines the agents' week shows, as before it read the board.
const weekShown=6;
// How long a drawn page stands before coming back to it draws it again.
const drawnFor=60000;
const weekLineKey={finished:'numbersAgentFinished',failed:'numbersAgentGaveUp',asks:'numbersAgentBlocked'} as const;

// What every Agent's Routines the reader sees did in the last seven days (#3402), read from the Engine through the
// Routines route once the page is drawn, and kept nowhere: a Routine run makes no Task and no log row, so neither the
// board's read nor the log has it. Undefined while it is read. A read that failed, or one the Engine answered in part
// (`partial`), says the week may show less, never that an Agent did nothing it did (#3449 review). `asked` is when the
// server drew the page: a refresh (a Routine run from Settings over this page, #3449 review) draws it anew and reads the
// week again.
type RoutineRead={agents:RoutineWeek[],partial:boolean,older?:boolean}|null;
function useRoutineWeek(company:string,asked:number) {
 const [read,setRead]=useState<{key:string,week:RoutineRead}>(); const [reads]=useState(readOrder); const [tries,setTries]=useState(0);
 const key=`${company}:${asked}`;
 useEffect(()=>{
  const lay=(week:RoutineRead)=>setRead(previous=>({key,week:week??(previous?.week?{...previous.week,partial:true}:null)}));
  return reads.ask(signal=>fetch(`/api/agent-routines?company=${encodeURIComponent(company)}&week=7`,{cache:'no-store',signal})
   .then(async answer=>{ const body=answer.ok?await answer.json():null; return Array.isArray(body?.agents)?{agents:body.agents as RoutineWeek[],partial:body.partial===true,older:body.older===true}:null; }),lay,{failed:()=>lay(null)});
 },[company,key,reads,tries]);
 // The last answer stays on screen while a refresh reads the week again. The second value reads it again now.
 return [read===undefined||!read.key.startsWith(`${company}:`)?undefined:read.week,()=>setTries(n=>n+1)] as const;
}

// "What the agents did this week": the Tasks an Agent finished or stopped on in the last seven days on every board of the
// Company's Engine (lib/numbers.mjs agentsWeek), each naming its board and opening its Card on it, and the Routines each
// Agent's profile ran that week, one line a Routine (#3402), among the log lines the
// server drew (`logged`, an Agent's own acts gtmworks writes, a Skill it improved; `logUnread` when it could not read them), newest first. The week's own read
// (#3339) says when each stopped Task stopped, and carries the Tasks the Engine finished this week that a person has
// since archived, so the week's cleanup takes none of them out. A done Task says its Agent's task is done, not who
// finished it: a person may have moved it to Done while the Agent stays assigned. The week is seven days whatever
// period the page shows.
export function AgentsWeek({company,slug,role,asked=0,logUnread=false,unlisted=0,logged}:{company:string,slug:string,role:string,asked?:number,logUnread?:boolean,unlisted?:number,logged:{id:number,at:string,node:ReactNode}[]}) {
 const {t}=useI18n(); const router=useRouter();
 // A page left open overnight has the night's Routines and log lines in it when it is come back to: the server draws it again,
 // as it does after a Routine run from Settings.
 useBack(()=>router.refresh(),drawnFor);
 // The week's own read of every board: only this part asks for each stop's time and the archived finished Tasks.
 const every=useEveryBoardCards(company,true);
 // One line a Task: an archive landing between the read's own lists never draws it twice, a live Card's newer data wins,
 // and two boards may hold Cards with one id (an import keeps them), so the key is the board's and the id's.
 const weekCards=new Map([...(every.archivedDone??[]),...(every.cards??[])].map(card=>[`${card.board?.slug??''}:${card.id}`,card]));
 const [routines,rereadRoutines]=useRoutineWeek(company,asked);
 // A Routine read that failed or answered in part: the week may show less than the Agents did.
 const routinesUnread=routines===null||routines?.partial===true;
 const tasks=agentsWeek([...weekCards.values()],undefined,routines?.agents??[]).map(line=>{ const at=new Date(line.at*1000).toISOString();
  // A Routine that ran this week (#3402): its Agent, the Routine (opening its row in Settings › Routines for a Role that
  // has the section), how many times, and whether its last run failed.
  if(line.kind==='routine') { const href=activityLogHref(slug,role,{kind:'routine',agent:line.agent.id,id:line.id}); const name=quoted(line.title);
   return {key:`routine:${line.agent.id}:${line.id}`,at,node:<>
    {face(line.agent)}<div className="feed__body"><span className="feed__t">{named(t,'numbersAgentRan',line.agent.name)} {href?<Link href={href} data-routine={line.id}>{name}</Link>:name} {line.capped?t('numbersRoutineTimesAtLeast',line.runs??0):t(...counted('numbersRoutineTimes',line.runs??0))}</span>
     {line.failed&&<span className="feed__m feed__m--failed">{t('numbersRoutineFailed')}</span>}<FeedWhen value={at}/></div></>}; }
  const card=weekCards.get(`${line.board??''}:${line.id}`); return {key:`card:${line.board??''}:${line.id}`,at,node:<>
  {face(line.agent)}<div className="feed__body"><span className="feed__t">{t(weekLineKey[line.kind],line.agent.name)} <Link href={cardAddress(slug,line.id,line.board??undefined)} data-card={line.id}>{quoted(line.title)}</Link></span>
   {card?.board&&<span className="feed__m"><bdi>{card.board.name}</bdi></span>}<FeedWhen value={at}/></div></>}; });

 // The week's whole list is kept here, not only the first six lines: a busy week says how many more there are and
 // opens the rest in place (#3385).
 const all=[...tasks,...logged.map(row=>({key:`log:${row.id}`,at:row.at,node:row.node}))].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
 // Opened for the page drawing `asked` alone: a refresh of the page folds the list back to its first six lines.
 const [expandedFor,setExpandedFor]=useState<number|null>(null);
 const expanded=expandedFor===asked;
 const lines=expanded?all:all.slice(0,weekShown);
 // The log's lines of a very busy week past the ones read here (`unlisted`) are counted with the rest, and named with the way
 // to them once the rest is open.
 const more=all.length-weekShown+unlisted;
 return <section className="panel" aria-labelledby="h-feed"><div className="panel__h"><h2 id="h-feed">{t('numbersAgentsDid')}</h2></div>
  {!every.cards&&every.state==='failed'&&<p className="wait-empty" role="status"><span><span>{t('numbersBoardUnread')}</span> <TryAgain again={every.reread}/></span></p>}
  {routinesUnread&&<p className="wait-empty" role="status" data-routines-unread=""><span><span>{t('numbersRoutinesUnread')}</span> <TryAgain again={rereadRoutines}/></span></p>}
  {routines?.older&&<p className="wait-empty"><AgentsOlder company={company} onUpdated={()=>router.refresh()}/></p>}
  {logUnread&&<p className="wait-empty" role="status"><span><span>{t('numbersLogUnread')}</span> <SettingsReadAgain/></span></p>}
  {lines.length?<><ul className="feed">{lines.map(line=><li key={line.key}>{line.node}</li>)}</ul>
   {all.length>weekShown&&<p className="feed__more">{expanded?<>{unlisted>0&&<span><Link href={`/c/${slug}/log?period=7`}>{t(...counted('numbersWeekInLog',unlisted))}</Link></span>}<button type="button" className="link-btn" onClick={()=>setExpandedFor(null)}>{t('numbersWeekShowFewer')}</button></>:<><span>{t('numbersWeekMore',more)}</span><button type="button" className="link-btn" onClick={()=>setExpandedFor(asked)}>{t('numbersWeekShowRest')}</button></>}</p>}</>
   :(!every.cards&&every.state==='failed')||routinesUnread||routines?.older||logUnread?null:(!every.cards&&every.state==='reading')||routines===undefined?<div className="wait-empty" role="status"><span>{t('boardReading')}</span></div>
   :<div className="wait-empty"><span>{t('numbersAgentsNone')}</span></div>}
 </section>;
}
