import { i18n } from '@/lib/i18n.mjs';
import { notFound, redirect } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { companyReader } from '@/lib/company-reader';
import { sections, movedSections } from '@/lib/navigation';
import { EmptyState } from '@/components/paperclip/EmptyState';
import { Inbox } from 'lucide-react';
import Page from '@/app/page-frame';
import { approvalQueue } from '@/lib/approval-queue';
import { canCreateCard } from '@/lib/card-permissions.mjs';
import { pageAlert } from '@/lib/page-alert.mjs';
import Home from './home';
import CompanyHermesAgents from './company-hermes-agents';
import Skills, { mayAddSkill, skillsHead } from './skills';
import Library from './library';
import { companySkillsPage, companySkillWriters } from '@/lib/company-skill-items';
import Board from './board';
import { WorkTabs } from '@/app/work-tabs';
import Waiting from './waiting';
import { InboxHead, InboxMarkAll, InboxNotes } from '@/app/inbox';
import { overlayHref } from '@/lib/settings-overlay.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { catalogueAddon } from '@/lib/addons.mjs';
import { planBoardRuns } from '@/lib/plan-board-gate.mjs';

export default async function CompanyPage({params,searchParams}:{params:Promise<{slug:string,section?:string[]}>,searchParams:Promise<{message?:string,refused?:string,failed?:string,section?:string,agent?:string,period?:string,card?:string,decided?:string,item?:string,add?:string,routine?:string,app?:string,tab?:string,view?:string}>}) { const {t}=i18n();
 const {slug,section:parts}=await params; const asked=await searchParams;
 const oldCard=parts?.[0]==='work'&&parts?.[1]==='board'&&parts.length>2; const section=oldCard?'work/board':parts?.join('/') || 'chats';
 // The Projects page is gone (#1034, #1165): where a Task's work goes is its Business line, the Engine's tenant, so an
 // old address of the page opens the board.
 if(section==='projects') redirect(`/c/${slug}/work/kanban`);
 // The Marketing board became the Kanban board at work/kanban (#2154): an old link keeps the Task it had open.
 if(section==='work/board') { const kept=new URLSearchParams(asked.card?{card:asked.card}:{}).toString(); redirect(`/c/${slug}/work/kanban${kept?`?${kept}`:''}`); }
 const db=await supabase(); const reader=await companyReader(slug);
 // Signing in returns to the page asked for, with the settings overlay's own state (section, agent, period), the Task
 // open over the board (card) kept, so a link to Settings, Subscription and models or to a Task opens there; other query
 // values (one-time notices) are not carried.
 if(!reader) { const kept=new URLSearchParams(Object.entries({section:asked.section,agent:asked.agent,period:asked.period,card:asked.card,routine:asked.routine,app:asked.app,tab:asked.tab}).filter((entry):entry is [string,string]=>typeof entry[1]==='string')).toString();
  redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/${parts?.join('/') || 'chats'}${kept?`?${kept}`:''}`)}`); }
 const {user,company,role}=reader; if(!company) notFound();
 const manage=roleAtLeast(role,'manager'); const canOwner=roleAtLeast(role,'owner');
 // Usage is the Owner's and the Managers' (#32), checked here as the database checks each read. Its page is Settings ›
 // Usage (#900, ADR 0030): this address opens it on the last 30 days it always showed, waiting on no Engine read.
 if(section==='usage') { if(!manage) notFound(); redirect(overlayHref(slug,'usage',{period:'30'})); }
 // An old section with a newer place (#1335) sends an old bookmark on to it; what the reader may see there is that
 // place's to say. The other old sections are gone, so their addresses are not found below.
 const moved=movedSections(slug); if(Object.hasOwn(moved,section)) redirect(moved[section]);
 // The app opens on Chats (#3701; design-reference-layout: the first screen): the main Agent's Team chat, as the rail's
 // Chats does, or a new chat while the Company has no Agent. `/c/<slug>` and every landing after a sign-in come here.
 if(section==='chats') { const {data:agents}=await db.from('hermes_agents').select('id,is_default').eq('company_id',company.id).order('name');
  const main=(agents??[]).find(agent=>agent.is_default)??agents?.[0];
  redirect(main?`/c/${slug}/team/${main.id}`:`/c/${slug}/chat`); }
 // Work (#3701): the Plan board where the Company has its Add-on on, else the Kanban board, its two tabs.
 if(section==='work') { const plan=await db.rpc('addons_on',{c:company.id}).then(({data})=>Array.isArray(data)&&data.includes('plan-board'),()=>false);
  redirect(plan&&planBoardRuns()?`/c/${slug}/${catalogueAddon('plan-board')?.path??'plan'}`:`/c/${slug}/work/kanban`); }
 if(!Object.hasOwn(sections,section)) notFound(); const title=t(sections[section]);
 const canCreate=canCreateCard({role:role});
 // The Kanban board (spec #2118, #2154): the Company's Engine's own Kanban board at work/kanban. Its frame is drawn here
 // from nothing the Engine keeps, and the browser reads its columns and Tasks after (ADR 0030); a person who is no Member
 // found no Company above. A Task opens over it at ?card=<its id> in the Engine's Task window (#835), which the board
 // draws and reads itself. New task (/work/new) is the board with its New task open (#836); a Viewer gets the board alone.
 // An old Task's own address (/work/board/<number>) leads to the board.
 if(oldCard) redirect(`/c/${slug}/work/kanban`);
 // With the Plan board Add-on on for the Company (public.addons_on, as the sidebar reads it), the board says that work
 // for a Member goes there, with a link (#2984).
 if(section==='work/new'||section==='work/kanban') {
  const plan=await db.rpc('addons_on',{c:company.id}).then(({data})=>Array.isArray(data)&&data.includes('plan-board')?`/c/${slug}/${catalogueAddon('plan-board')?.path??'plan'}`:null,()=>null);
  return <Page title={title} tabs={<WorkTabs slug={slug} plan={!!plan}/>}><main className="content"><Board key={company.id} company={company.id} name={company.name} slug={slug} writer={canCreate} manager={manage} admin={canOwner} me={user.id} creating={section==='work/new'} plan={plan}/></main></Page>;
 }
 const {data:companyHermesAgents}=section==='agents'?await db.from('hermes_agents').select('id,connection_id,name,is_default').eq('company_id',company.id).order('name'):{data:[]};
 // The Skills page (#2039): its list, or Add a skill (`?add`) for a person who may add one, which reads no Agent's Skills.
 if(section==='skills') {
  const writers=manage?await companySkillWriters(company.id):[];
  const canAdd=mayAddSkill(writers,canOwner);
  const adding=asked.add!==undefined&&canAdd;
  const agents=adding?null:await companySkillsPage(company.id);
  const head=await skillsHead({slug,title,canAdd,adding});
  return <Page title={title} crumbs={head.crumbs} actions={head.actions}><main className="content"><Skills company={company.id} slug={slug} agents={agents} writers={writers} manage={manage} owner={canOwner} adding={adding}/></main></Page>;
 }
 const message=pageAlert(asked.message,t);
 if(section==='approvals') {
  const {items}=await approvalQueue(db,company.id,user.id,role);
  // Inbox (#3706): its head says what is there, and its Mentions and Board updates are the person's Plan board notifications.
  const plan=planBoardRuns()&&await db.rpc('addons_on',{c:company.id}).then(({data,error})=>!error&&Array.isArray(data)&&data.includes('plan-board'),()=>false);
  const planPath=catalogueAddon('plan-board')?.path??'plan';
  const view=asked.view==='mentions'||asked.view==='updates'?asked.view:null;
  return <Page title={title} heading={<InboxHead slug={slug} company={company.id} plan={plan} drawn={items.length}/>} actions={<InboxMarkAll slug={slug} plan={plan}/>}><main className="content">
   {view&&plan?<InboxNotes slug={slug} plan={planPath} view={view}/>:<Waiting key={`${company.id}:waiting`} company={company.id} slug={slug} writer={canCreate} me={user.id} items={items} message={message}
   people={{slug}}/>}</main></Page>;
 }
 const waitingRows=section==='home'?await approvalQueue(db,company.id,user.id,role).then(({waiting,available})=>available?waiting:null):null;
 // Under Settings reached at their own address this page is the Company's frame, which `data-settings-frame` names for the
 // parts in Settings: over it they draw again by app/settings-redraw.ts's one-off address, never a refresh (#3035).
 return <Page title={title}><main className="content" data-settings-frame={section==='settings'?'':undefined}>{section==='library'?<Library key={company.id} slug={slug} company={company.id}/>:section==='agents'?<div className="stack"><CompanyHermesAgents key={company.id} company={company.id} slug={slug} owner={canOwner} initial={companyHermesAgents || []}/></div>:section==='home'?<Home slug={slug} companyId={company.id} companyName={company.name} waitingRows={waitingRows}/>:<section className="panel"><h2>{title}</h2><EmptyState icon={Inbox} message={t('noDataToDisplayYet')}/></section>}</main></Page>;
}
