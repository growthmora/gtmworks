'use client';
import type { ReactNode } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { useBoard, useWaitingCards, type BoardCard } from '@/app/board-read';
import { cardAddress } from '@/app/board-card';
import { AgentFace } from '@/components/agent-face';
import { agentsWeek } from '@/lib/numbers.mjs';
import { FeedWhen } from '../log/log-client';
import { quoteIn } from '../log/entries';

// The Numbers page's two panels that read the Company's Engine board in the browser (#3284; ADR 0030, ADR 0033), beside
// what the server drew from gtmworks's own records. gtmworks keeps none of the board: each part reads it as the sidebar's
// count, Home and Waiting on you do (app/board-read.ts), one read for all of them.

const face=(agent:{id:string,name:string}|null)=>agent?<span className="lg-face" aria-hidden="true"><AgentFace agent={agent.id} name={agent.name} size={28}/></span>:null;

// "Waiting for your approval": the board's Cards that wait on the reader, each opening over Waiting on you, then the rows
// the server drew (`children`, `count` of them). Its count is the sidebar pill's sum; until the board's first read it shows
// the rows alone with no count, and "Nothing waiting" only once both are known empty. A board never read (its first read
// failed, nothing kept) says so above the rows and counts nothing, never a zero it does not know.
export function WaitingPanel({company,slug,writer,count,children}:{company:string,slug:string,writer:boolean,count:number,children:ReactNode}) {
 const {t}=useI18n();
 const read=useBoard(company);
 const unread=!read.board&&read.state==='failed';
 const waiting=useWaitingCards(company);
 const cards=unread?undefined:waiting;
 const total=cards===undefined?undefined:count+cards.length;
 return <section className="panel panel--wait" aria-labelledby="h-wait"><div className="panel__h"><h2 id="h-wait">{t(writer?'numbersWaitingYou':'numbersWaitingTeam')}</h2><span className="muted num">{total}</span></div>
  {unread&&<p className="wait-empty" role="status"><span>{t('numbersBoardUnread')}</span></p>}
  {cards?.length||count?<div className="panel-card">{cards?.map(card=><WaitingCard key={card.id} card={card} slug={slug} writer={writer}/>)}{children}</div>
   :unread?null:cards===undefined?<div className="wait-empty" role="status"><span>{t('boardReading')}</span></div>
   :<div className="wait-empty"><b>{t('numbersNothingWaiting')}</b><span>{t('numbersNothingWaitingNote')}</span></div>}
 </section>;
}

function WaitingCard({card,slug,writer}:{card:BoardCard,slug:string,writer:boolean}) {
 const {t}=useI18n();
 return <Link className="panel-row" data-card={card.id} href={`/c/${slug}/approvals?card=${encodeURIComponent(card.id)}`}>{face(card.agent)}
  <span className="panel-row__text"><bdi className="panel-row__t">{card.title}</bdi>{card.agent&&<bdi className="panel-row__d">{card.agent.name}</bdi>}</span>
  <span className="panel-row__meta panel-row__meta--wait"><span className="dot dot--waiting" aria-hidden="true"/>{t(writer?'numbersWaitingOnYou':'numbersWaiting')}</span></Link>;
}

// How many lines the agents' week shows, as before it read the board.
const weekShown=6;
const weekLineKey={finished:'numbersAgentFinished',failed:'numbersAgentGaveUp',asks:'numbersAgentBlocked'} as const;

// "What the agents did this week": the Tasks an Agent finished or stopped on in the last seven days on the Engine's board
// (lib/numbers.mjs agentsWeek), each opening its Card, among the log lines the server drew (`logged`, an Agent's own acts
// gtmworks writes, a Skill it improved), newest first. The Tasks the Engine finished this week and a person has since
// archived come beside the live board's (`archivedDone`), so the week's cleanup takes none of them out. A done Task says
// its Agent's task is done, not who finished it: a person may have moved it to Done while the Agent stays assigned. The
// week is seven days whatever period the page shows.
export function AgentsWeek({company,slug,logged}:{company:string,slug:string,logged:{id:number,at:string,node:ReactNode}[]}) {
 const {t,language}=useI18n();
 // The week's own read (#3339): only this part asks for each stop's time and the archived finished Tasks.
 const read=useBoard(company,true);
 const quote=quoteIn(language);
 // One line a Task: an archive landing between the read's own lists never draws it twice, and a live Card's newer data wins.
 const weekCards=new Map([...(read.board?.archivedDone??[]),...(read.board?.cards??[])].map(card=>[card.id,card]));
 const tasks=agentsWeek([...weekCards.values()]).map(line=>{ const at=new Date(line.at*1000).toISOString(); return {key:`card:${line.id}`,at,node:<>
  {face(line.agent)}<div className="feed__body"><span className="feed__t">{t(weekLineKey[line.kind],line.agent.name)} <Link href={cardAddress(slug,line.id)} data-card={line.id}><bdi>{quote(line.title)}</bdi></Link></span>
   <FeedWhen value={at}/></div></>}; });
 const lines=[...tasks,...logged.map(row=>({key:`log:${row.id}`,at:row.at,node:row.node}))].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).slice(0,weekShown);
 return <section className="panel" aria-labelledby="h-feed"><div className="panel__h"><h2 id="h-feed">{t('numbersAgentsDid')}</h2></div>
  {!read.board&&read.state==='failed'&&<p className="wait-empty" role="status"><span>{t('numbersBoardUnread')}</span></p>}
  {lines.length?<ul className="feed">{lines.map(line=><li key={line.key}>{line.node}</li>)}</ul>
   :!read.board&&read.state==='failed'?null:!read.board&&read.state==='reading'?<div className="wait-empty" role="status"><span>{t('boardReading')}</span></div>
   :<div className="wait-empty"><span>{t('numbersAgentsNone')}</span></div>}
 </section>;
}
