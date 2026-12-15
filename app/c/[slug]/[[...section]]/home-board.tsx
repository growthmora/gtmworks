'use client';
import { CircleDot } from 'lucide-react';
import { MetricCard } from '@/components/paperclip/MetricCard';
import { AuthoredTitle } from '@/lib/authored-title';
import { useI18n } from '@/lib/i18n-client';
import { metricValue } from '@/lib/home-data.mjs';
import { stoppedCount } from '@/lib/board-columns.mjs';
import { useBoard, useEveryBoardCards, useWaitingCards, type BoardCard } from '@/app/board-read';
import { cardAddress } from '@/app/board-card';
import { BoardNotMember } from '@/app/board-not-member';

// Home's parts that show the Company's Engine board (spec #831, #846), read in the browser after the page has drawn as
// the board is (ADR 0030), from the one board read the sidebar shares (app/board-read.ts). Until it has answered they say
// nothing; when the Engine does not answer and there was no good read, they say the figure is unavailable. When the read
// finds the person no longer a Member (#3403, #3423), Home says so once, above its parts, and no part shows a number.
// Newest made first.
const newest=(cards:BoardCard[])=>cards.slice().sort((a,b)=>(b.createdAt??0)-(a.createdAt??0));
// A figure with no number: the reference's 18px on a phone and 20px wider, in muted ink (DESIGN.md stat-figure-unavailable).
const unavailableValue='unavailable text-lg sm:text-lg md:text-xl';

/** The line Home draws when the board read finds the person removed from the Company while it is open (#3423). */
export function HomeNotMember({company,name}:{company:string,name:string}) {
 const read=useBoard(company);
 return read.state==='gone'?<BoardNotMember name={name} className="work-error"/>:null;
}

/** The Task an Agent is working now: its newest Task with the working symbol on the board. */
export function AgentWork({company,slug,agent}:{company:string,slug:string,agent:string}) {
 const {t}=useI18n();
 const read=useBoard(company);
 if(!read.board) return read.state==='failed'?<p>{t('unavailable')}</p>:null;
 const current=newest(read.board.cards.filter(card=>card.agent?.id===agent&&card.symbol?.kind==='working'))[0];
 return current?<AuthoredTitle className="link" href={cardAddress(slug,current.id)}>{current.title}</AuthoredTitle>:<p>{t('notWorkingNow')}</p>;
}

/** How many things wait on the reader, as the sidebar's count counts them: their rows and the Cards of every board that
 * wait on them (#841, #3338). While the read is on its way the figure says nothing; when it failed with nothing kept it
 * says the figure is unavailable, never a zero it does not know (#3338). */
function WaitingFigure({company,rows}:{company:string,rows:number|null}) {
 const {t,language}=useI18n();
 const every=useEveryBoardCards(company);
 const cards=useWaitingCards(company);
 // A removed person's every-board read keeps what it last read: no number of it is shown (#3423).
 const gone=useBoard(company).state==='gone';
 const value=gone||rows===null||cards===undefined&&every.state==='failed'?null:cards===undefined?undefined:rows+cards.length;
 return <MetricCard icon={CircleDot} label={t('boardColWaiting')} value={value===undefined?'':metricValue(value,language)} valueClassName={value===null?unavailableValue:undefined}/>;
}

/** "Stopped cards" (#1554): the Cards a person parked or the Engine stopped after failures, from the same board read; the figure opens the board. */
function StoppedFigure({company,slug}:{company:string,slug:string}) {
 const {t,language}=useI18n();
 const read=useBoard(company);
 const value=read.board?stoppedCount(read.board.cards):read.state==='failed'||read.state==='gone'?null:undefined;
 return <MetricCard icon={CircleDot} label={t('stoppedCards')} value={value===undefined?'':metricValue(value,language)} valueClassName={value===null?unavailableValue:undefined} to={`/c/${slug}/work/kanban`}/>;
}

/** Home's four figures (#1554): "Waiting on you", the two nothing counts yet, each saying why, and "Stopped cards". */
export function HomeFigures({company,slug,rows}:{company:string;slug:string;rows:number|null}) {
 const {t}=useI18n();
 return <>
  <article className="stat"><WaitingFigure company={company} rows={rows}/></article>
  {([['publishedThisWeek','publishedNotCounted'],['bookingsThisWeek','bookingsNotCounted']] as const).map(([label,reason])=><article className="stat" key={label}><MetricCard icon={CircleDot} label={t(label)} value="—" valueClassName={unavailableValue} description={t(reason)}/></article>)}
  <article className="stat"><StoppedFigure company={company} slug={slug}/></article>
 </>;
}

/** The five Cards made last on the board. */
export function RecentCards({company,slug}:{company:string,slug:string}) {
 const {t}=useI18n();
 const read=useBoard(company);
 if(!read.board) return read.state==='failed'?<p>{t('unavailable')}</p>:null;
 const recent=newest(read.board.cards).slice(0,5);
 return recent.length?<>{recent.map(card=><div className="detail-row" key={card.id}><AuthoredTitle className="link" href={cardAddress(slug,card.id)}>{card.title}</AuthoredTitle></div>)}</>:<p className="empty">{t('noCardsYet')}</p>;
}
