'use client';
import type { ReactNode } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { useEveryBoardCards, useWaitingCards, type BoardCard } from '@/app/board-read';
import { cardAddress } from '@/app/board-card';
import { AgentFace } from '@/components/agent-face';
import { agentsWeek } from '@/lib/numbers.mjs';
import { FeedWhen } from '../log/log-client';
import { quoteIn } from '../log/entries';

// The Numbers page's two panels that read every board of the Company's Engine in the browser (#3284, #3338; ADR 0030,
// ADR 0033), beside what the server drew from gtmworks's own records. gtmworks keeps none of the board: each part reads
// all of it as the sidebar's count, Home and Waiting on you do (app/board-read.ts), one read for all of them, and each
// Card names its board and opens on it. The board this browser chose plays no part.

const face=(agent:{id:string,name:string}|null)=>agent?<span className="lg-face" aria-hidden="true"><AgentFace agent={agent.id} name={agent.name} size={28}/></span>:null;

// "Waiting for your approval": the Cards of every board that wait on the reader, each opening over Waiting on you on its
// own board, then the rows the server drew (`children`, `count` of them). Its count is the sidebar pill's sum; until the
// first read it shows the rows alone with no count, and "Nothing waiting" only once every board has been read. A read that
// failed with nothing kept says so above the rows and counts nothing, never a zero it does not know.
export function WaitingPanel({company,slug,writer,count,children}:{company:string,slug:string,writer:boolean,count:number,children:ReactNode}) {
 const {t}=useI18n();
 const every=useEveryBoardCards(company);
 const unread=!every.cards&&every.state==='failed';
 const waiting=useWaitingCards(company);
 const cards=unread?undefined:waiting;
 const total=cards===undefined?undefined:count+cards.length;
 return <section className="panel panel--wait" aria-labelledby="h-wait"><div className="panel__h"><h2 id="h-wait">{t(writer?'numbersWaitingYou':'numbersWaitingTeam')}</h2><span className="muted num">{total}</span></div>
  {unread&&<p className="wait-empty" role="status"><span>{t('numbersBoardUnread')}</span></p>}
  {cards?.length||count?<div className="panel-card">{cards?.map(card=><WaitingCard key={`${card.board?.slug??''}:${card.id}`} card={card} slug={slug} writer={writer}/>)}{children}</div>
   :unread?null:cards===undefined?<div className="wait-empty" role="status"><span>{t('boardReading')}</span></div>
   :<div className="wait-empty"><b>{t('numbersNothingWaiting')}</b><span>{t('numbersNothingWaitingNote')}</span></div>}
 </section>;
}

function WaitingCard({card,slug,writer}:{card:BoardCard,slug:string,writer:boolean}) {
 const {t}=useI18n();
 const href=`/c/${slug}/approvals?card=${encodeURIComponent(card.id)}${card.board?`&board=${encodeURIComponent(card.board.slug)}`:''}`;
 return <Link className="panel-row" data-card={card.id} href={href}>{face(card.agent)}
  <span className="panel-row__text"><bdi className="panel-row__t">{card.title}</bdi>{card.agent&&<bdi className="panel-row__d">{card.agent.name}</bdi>}{card.board&&<span className="panel-row__d"><bdi>{card.board.name}</bdi></span>}</span>
  <span className="panel-row__meta panel-row__meta--wait"><span className="dot dot--waiting" aria-hidden="true"/>{t(writer?'numbersWaitingOnYou':'numbersWaiting')}</span></Link>;
}

// How many lines the agents' week shows, as before it read the board.
const weekShown=6;
const weekLineKey={finished:'numbersAgentFinished',failed:'numbersAgentGaveUp',asks:'numbersAgentBlocked'} as const;

// "What the agents did this week": the Tasks an Agent finished or stopped on in the last seven days on every board of the
// Company's Engine (lib/numbers.mjs agentsWeek), each naming its board and opening its Card on it, among the log lines the
// server drew (`logged`, an Agent's own acts gtmworks writes, a Skill it improved), newest first. The week's own read
// (#3339) says when each stopped Task stopped, and carries the Tasks the Engine finished this week that a person has
// since archived, so the week's cleanup takes none of them out. A done Task says its Agent's task is done, not who
// finished it: a person may have moved it to Done while the Agent stays assigned. The week is seven days whatever
// period the page shows.
export function AgentsWeek({company,slug,logged}:{company:string,slug:string,logged:{id:number,at:string,node:ReactNode}[]}) {
 const {t,language}=useI18n();
 // The week's own read of every board: only this part asks for each stop's time and the archived finished Tasks.
 const every=useEveryBoardCards(company,true);
 const quote=quoteIn(language);
 // One line a Task: an archive landing between the read's own lists never draws it twice, a live Card's newer data wins,
 // and two boards may hold Cards with one id (an import keeps them), so the key is the board's and the id's.
 const weekCards=new Map([...(every.archivedDone??[]),...(every.cards??[])].map(card=>[`${card.board?.slug??''}:${card.id}`,card]));
 const tasks=agentsWeek([...weekCards.values()]).map(line=>{ const at=new Date(line.at*1000).toISOString(); const card=weekCards.get(`${line.board??''}:${line.id}`); return {key:`card:${line.board??''}:${line.id}`,at,node:<>
  {face(line.agent)}<div className="feed__body"><span className="feed__t">{t(weekLineKey[line.kind],line.agent.name)} <Link href={cardAddress(slug,line.id,line.board??undefined)} data-card={line.id}><bdi>{quote(line.title)}</bdi></Link></span>
   {card?.board&&<span className="feed__m"><bdi>{card.board.name}</bdi></span>}<FeedWhen value={at}/></div></>}; });

 const lines=[...tasks,...logged.map(row=>({key:`log:${row.id}`,at:row.at,node:row.node}))].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).slice(0,weekShown);
 return <section className="panel" aria-labelledby="h-feed"><div className="panel__h"><h2 id="h-feed">{t('numbersAgentsDid')}</h2></div>
  {!every.cards&&every.state==='failed'&&<p className="wait-empty" role="status"><span>{t('numbersBoardUnread')}</span></p>}
  {lines.length?<ul className="feed">{lines.map(line=><li key={line.key}>{line.node}</li>)}</ul>
   :!every.cards&&every.state==='failed'?null:!every.cards&&every.state==='reading'?<div className="wait-empty" role="status"><span>{t('boardReading')}</span></div>
   :<div className="wait-empty"><span>{t('numbersAgentsNone')}</span></div>}
 </section>;
}
