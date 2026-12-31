'use client';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { columnText } from '@/lib/board-columns.mjs';
import { rereadBoard, useBoard } from '@/app/board-read';
import { cardAddress } from '@/lib/card-address.mjs';
import { BoardNotMember } from '@/app/board-not-member';
import { TryAgain } from './try-again';

// An Agent's Tasks on the Company's Engine board (spec #831, #846; the Kanban board #2154), in the details panel's Tasks
// tab: read in the browser after the panel is drawn, from the one board read the page shares (app/board-read.ts), column
// by column as the Engine's workflow orders them, each opening over the board. Until the board has answered the tab says
// nothing; with no good read it says it cannot be read; when the read finds the person no longer a Member of the Company
// (#3403, #3423), it says so, as the board does.
export function AgentBoardTasks({company,companyName,slug,agent}:{company:string,companyName:string,slug:string,agent:string}) {
 const {t}=useI18n();
 const read=useBoard(company);
 const board=`/c/${slug}/work/kanban`;
 if(read.state==='gone') return <section className="dp-sec"><div className="panel-card"><BoardNotMember name={companyName} className="panel-empty"/></div></section>;
 if(!read.board) return read.state==='failed'?<section className="dp-sec"><div className="panel-card"><p className="panel-empty"><span>{t('boardReadFailed')}</span> <TryAgain again={()=>rereadBoard(company)}/></p></div></section>:null;
 const workflow={columns:read.board.columns??[],manual:read.board.manual??{},archived:'archived'};
 const order=workflow.columns.map(column=>column.key);
 const cards=read.board.cards.filter(card=>card.agent?.id===agent).sort((a,b)=>order.indexOf(a.column)-order.indexOf(b.column));
 if(!cards.length) return <section className="dp-sec"><div className="panel-card"><p className="panel-empty">{t('agentTasksEmpty')}</p></div></section>;
 return <section className="dp-sec"><h3 className="dp-label"><span>{t('agentOnTheBoard')}</span><Link className="link-btn" href={board}>{t('agentOpenBoard')}</Link></h3>
  <div className="panel-card">{cards.map(card=><Link key={card.id} className="panel-row" href={cardAddress(slug,card.id)}>
   <span className="panel-row__text"><span className="panel-row__t"><bdi>{card.title}</bdi></span></span>
   <span className="panel-row__meta">{columnText(workflow,card.column)}</span>
  </Link>)}</div></section>;
}
