'use client';
import Link from '@/lib/link';
import { AuthoredTitle } from '@/lib/authored-title';
import { useI18n } from '@/lib/i18n-client';
import { stoppedCount } from '@/lib/board-columns.mjs';
import { useBoard, type BoardCard } from '@/app/board-read';
import { cardAddress } from '@/app/board-card';
import { BoardNotMember } from '@/app/board-not-member';
import { w, wn } from '@/app/today/words';

// Today's parts that show the Company's Engine board (spec #831, #846), read in the browser after the page has drawn as
// the board is (ADR 0030), from the one board read the sidebar shares (app/board-read.ts). Until it has answered they say
// nothing; when the Engine does not answer and there was no good read, they say the figure is unavailable. When the read
// finds the person no longer a Member (#3403, #3423), Home says so once, above its parts, and no part shows a number.
// Newest made first.
const newest=(cards:BoardCard[])=>cards.slice().sort((a,b)=>(b.createdAt??0)-(a.createdAt??0));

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

/** The Cards a person parked or the Engine stopped after failures (#1554), from the same board read, and the way to them. */
export function StoppedLine({company,slug}:{company:string,slug:string}) {
 const read=useBoard(company);
 if(!read.board) return read.state==='reading'?null:<span className="td-stopped muted" role="status">{w('stoppedUnread')}</span>;
 const count=stoppedCount(read.board.cards);
 return <Link className="td-stopped" data-some={count>0||undefined} href={`/c/${slug}/work/kanban`}>{wn('stopped',count)}</Link>;
}

/** The five Cards made last on the board. */
export function RecentCards({company,slug}:{company:string,slug:string}) {
 const {t}=useI18n();
 const read=useBoard(company);
 if(!read.board) return read.state==='failed'?<p>{t('unavailable')}</p>:null;
 const recent=newest(read.board.cards).slice(0,5);
 return recent.length?<>{recent.map(card=><div className="detail-row" key={card.id}><AuthoredTitle className="link" href={cardAddress(slug,card.id)}>{card.title}</AuthoredTitle></div>)}</>:<p className="empty">{t('noCardsYet')}</p>;
}
