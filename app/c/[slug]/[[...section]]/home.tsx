import '@/app/studio/ui.css';
import '@/app/studio/studio.css';
import '@/app/studio/editor.css';
import '@/app/results/results.css';
import '@/app/today/today.css';
import type { supabase } from '@/lib/supabase';
import Link from '@/lib/link';
import { i18n } from '@/lib/i18n.mjs';
import { roleDescription } from '@/lib/member-roles.mjs';
import { AgentFace } from '@/components/agent-face';
import { sidebarReads } from '@/app/shell';
import type { companyReader } from '@/lib/company-reader';
import type { WaitingItem } from '@/lib/approval-queue';
import { cleanKit } from '@/lib/studio/brand.mjs';
import type { Post } from '@/lib/studio/posts.mjs';
import { TodayPage } from '@/app/today/today';
import { w } from '@/app/today/words';
import type { Results } from '@/app/results/numbers';
import { AgentWork, HomeNotMember, RecentCards, StoppedLine } from './home-board';
// Today (lab; Home as it was: spec #831, #846), the page the app opens on. The server draws what gtmworks holds: the posts,
// the Brand they are drawn with, the figures and the rows that wait. What the Company's Engine board says is read in the
// browser after (ADR 0030, ./home-board.tsx). Under them stands what Home showed: the Company's Agents, each with the Task
// it works now and a link to the person's Conversation with it over its whole card (#1550), the Tasks made last and the
// stopped ones, and the Member's own Role with what it allows (#3486).
type Read=NonNullable<Awaited<ReturnType<typeof companyReader>>>;
type Held={company:string,brand:{version?:number,kit?:unknown}|null,posts:{stamp:string,posts:Post[]|null}|null,results:Results|null};
/** Today's own read, started by the Company's address beside the sign-in check so the page waits for one round of reads
 * (#3672). Null when it failed: the page draws without it, and the browser reads the posts again. */
export const startToday=(db:Awaited<ReturnType<typeof supabase>>,slug:string)=>Promise.resolve(db.rpc('today_read',{s:slug})).then(({data,error})=>!error&&data?.company?data as Held:null,()=>null);
export default async function Home({read,reader,company,slug,rows}:{read:ReturnType<typeof startToday>,reader:Read,company:NonNullable<Read['company']>,slug:string,rows:WaitingItem[]}) {
 const {t}=i18n(), {role,user}=reader;
 const [held,[[agents]]]=await Promise.all([read,sidebarReads(company.id)]);
 const description=roleDescription[role];
 return <TodayPage now={new Date().toISOString()} person={reader.faces.find(one=>one.id===user.id)?.name??''} rows={rows} first={held?.posts??null} results={held?.results??null}
  studio={{company:company.id,slug,name:company.name,handle:slug.replaceAll('-',''),kit:cleanKit(held?.brand?.kit),branded:(held?.brand?.version??0)>0,me:user.id,role,manage:reader.manage,canWrite:reader.canWrite,
   people:reader.faces.map(({id,name})=>({id,name})),agents:agents.map(({id,name,is_default})=>({id,name,main:!!is_default}))}}>
  <HomeNotMember company={company.id} name={company.name}/>
  <div className="td-low">
   <section className="st-card" aria-labelledby="td-agents"><div className="st-card__h"><h2 id="td-agents">{w('agents')}</h2></div>
    <div className="home-agents" role="group" aria-labelledby="td-agents">{agents.map(agent=><article className="role-agent" key={agent.id}><h3 aria-label={agent.name}><Link className="agent-card" href={`/c/${slug}/chat/${agent.id}`} aria-label={t('chatWithAgent',agent.name)}><AgentFace agent={agent.id} size={32}/><bdi>{agent.name}</bdi></Link></h3><AgentWork company={company.id} slug={slug} agent={agent.id}/></article>)}</div></section>
   <section className="st-card home-recent" aria-labelledby="td-recent"><div className="st-card__h"><h2 id="td-recent">{w('recent')}</h2><StoppedLine company={company.id} slug={slug}/></div><RecentCards company={company.id} slug={slug}/></section>
  </div>
  {description&&<p className="home-role" role="note">{t('homeRoleNote',t(role),t(description))}</p>}
 </TodayPage>;
}
