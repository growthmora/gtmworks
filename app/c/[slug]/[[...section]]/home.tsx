import Link from '@/lib/link';
import { i18n } from '@/lib/i18n.mjs';
import { AgentFace } from '@/components/agent-face';
import { sidebarReads } from '@/app/shell';
import { AgentWork, HomeFigures, HomeNotMember, RecentCards } from './home-board';
// Home (spec #831, #846): the Company's Agents with the Card each works now, what waits on the reader, and the Cards made
// last, all from the Company's Engine board, read in the browser after the page has drawn (./home-board.tsx). The old
// board's charts and log, which only its approvals and stages fed, are gone with it. An Agent's face and name are a link
// to the person's Conversation with it that stretches over its whole card (#1550).
// Its Agents are the Shell's own read (app/shell.tsx sidebarReads), asked with the same Company and reader so the Shell's
// read is found under React's cache rather than asked again (#3672, #3919).
export default async function Home({slug,companyId,personId,companyName,waitingRows}:{slug:string,companyId:string,personId:string,companyName:string,waitingRows:number|null}) { const {t}=i18n();
 const [[agents]]=await sidebarReads(companyId,personId);
 return <div className="home-dashboard">
  <HomeNotMember company={companyId} name={companyName}/>
  <section className="home-agents" aria-label={t('agents')}>{agents.map(agent=><article className="panel role-agent" key={agent.id}><h2 aria-label={agent.name}><Link className="agent-card" href={`/c/${slug}/chat/${agent.id}`} aria-label={t('chatWithAgent',agent.name)}><AgentFace agent={agent.id} size={32}/><bdi>{agent.name}</bdi></Link></h2><AgentWork company={companyId} slug={slug} agent={agent.id}/></article>)}</section>
  <section className="stats" aria-label={t('workFigures')}><HomeFigures company={companyId} slug={slug} rows={waitingRows}/></section>
  <section className="home-recent" aria-label={t('latestUpdates')}><article className="panel"><h2>{t('recentCards')}</h2><RecentCards company={companyId} slug={slug}/></article></section>
 </div>;
}
