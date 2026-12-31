import { i18n } from '@/lib/i18n.mjs';
import { notFound, redirect } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import { drawnFrom } from '@/lib/screen-read';
import { mustRead } from '@/lib/read-failed';
import { sections, movedSections } from '@/lib/navigation';
import { EmptyState } from '@/components/paperclip/EmptyState';
import { Inbox } from 'lucide-react';
import Page from '@/app/page-frame';
import { approvalQueue, doneQueue, questionsWaiting } from '@/lib/approval-queue';
import { canCreateCard } from '@/lib/card-permissions.mjs';
import { pageAlert } from '@/lib/page-alert.mjs';
import Home from './home';
import Skills, { mayAddSkill, skillsHead } from './skills';
import Library from './library';
import { companySkillsPage, companySkillWriters } from '@/lib/company-skill-items';
import Board from './board';
import { boardPath, boardScreen } from './board-screen-read';
import { WorkTabs } from '@/app/work-tabs';
import Waiting from './waiting';
import { InboxHead, InboxMarkAll, InboxNotes, InboxDone } from '@/app/inbox';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { catalogueAddon } from '@/lib/addons.mjs';
import { planBoardLast, planBoardRuns } from '@/lib/plan-board-gate.mjs';
import { planAddress } from '@/lib/plan-board-last.mjs';

export default async function CompanyPage({params,searchParams}:{params:Promise<{slug:string,section?:string[]}>,searchParams:Promise<{message?:string,refused?:string,failed?:string,section?:string,agent?:string,period?:string,card?:string,board?:string,decided?:string,item?:string,add?:string,routine?:string,app?:string,tab?:string,view?:string}>}) { const {t}=i18n();
 const {slug,section:parts}=await params; const asked=await searchParams;
 const section=parts?.join('/') || 'chats';
 // The Kanban board (spec #2118, #2154): the Company's Engine's own Kanban board at work/kanban. Its frame is drawn here
 // from its screen's read (board-screen-read.ts, #5788), which GET /api/screens/kanban and /api/screens/new-task answer too,
 // and the browser reads its columns and Tasks after (ADR 0030). A Task opens over it at ?card=<its id> in the Engine's Task
 // window (#835), which the board draws and reads itself. New task (/work/new) is the board with its New task open (#836); a
 // Viewer gets the board alone. The board's old addresses are sent on by the same read.
 if(boardPath(section)) { const {person,data:board}=drawnFrom(await boardScreen({slug,path:section,card:asked.card,board:asked.board}));
  return <Page title={t(board.creating?'newCard':'kanbanBoard')} tabs={<WorkTabs slug={slug} plan={!!board.plan}/>} holds={{tools:true}} actions={<div id="work-head-tools" className="work-head-tools"/>}><main className="content" data-kanban><Board key={board.company} {...board} slug={slug} me={person}/></main></Page>; }
 const db=await supabase(); const reader=await companyReader(slug);
 // Signing in returns to the page asked for, with Settings' own state (section, agent, period), the Task
 // open over the board (card) and the board itself (#5171) kept, so a link to Settings, Subscription and models or to a Task opens there; other query
 // values (one-time notices) are not carried.
 if(!reader) { const kept=new URLSearchParams(Object.entries({section:asked.section,agent:asked.agent,period:asked.period,card:asked.card,board:asked.board,routine:asked.routine,app:asked.app,tab:asked.tab}).filter((entry):entry is [string,string]=>typeof entry[1]==='string')).toString();
  redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/${parts?.join('/') || 'chats'}${kept?`?${kept}`:''}`)}`); }
 const {user,company,role}=reader; if(reader.removed) redirect(removedHref(reader.removed)); if(!company) notFound();
 const manage=roleAtLeast(role,'manager'); const canOwner=roleAtLeast(role,'owner');
 // Usage is the Owner's and the Managers' (#32), checked here as the database checks each read. Its page is Settings ›
 // Usage (#900, ADR 0030): this address opens it on the last 30 days it always showed, waiting on no Engine read.
 if(section==='usage') { if(!manage) notFound(); redirect(settingsHref(slug,'usage',{period:'30'})); }
 // An old section with a newer place (#1335) sends an old bookmark on to it; what the reader may see there is that
 // place's to say. The other old sections are gone, so their addresses are not found below.
 const moved=movedSections(slug); if(Object.hasOwn(moved,section)) redirect(moved[section]);
 // The app opens on Chats (#3701; design-reference-layout: the first screen): the main Agent's Team chat, as the rail's
 // Chats does, or a new chat while the Company has no Agent. `/c/<slug>` and every landing after a sign-in come here.
 // proxy.ts sends a person on before this page is drawn (lib/chats-home.mjs, #4510); this answers when it could not.
 if(section==='chats') { const agents=mustRead(await db.from('hermes_agents').select('id,is_default').eq('company_id',company.id).order('name'),'the Agents');
  const main=(agents??[]).find(agent=>agent.is_default)??agents?.[0];
  redirect(main?`/c/${slug}/team/${main.id}`:`/c/${slug}/chat`); }
 // Work (#3701): the Plan board where the Company has its Add-on on, on the board this person viewed last or on its Home
 // while they have none (#4547), else the Kanban board, its two tabs.
 if(section==='work') { const plan=await db.rpc('addons_on',{c:company.id}).then(({data})=>Array.isArray(data)&&data.includes('plan-board'),()=>false);
  if(!plan||!planBoardRuns()) redirect(`/c/${slug}/work/kanban`);
  redirect(planAddress(slug,await planBoardLast(db,{slug,person:user.id}))); }
 if(!Object.hasOwn(sections,section)) notFound(); const title=t(sections[section]);
 const canCreate=canCreateCard({role:role});
 // The Skills page (#2039): its list, or Add a skill (`?add`) for a person who may add one, which reads no Agent's Skills.
 if(section==='skills') {
  const writers=manage?await companySkillWriters(company.id):[];
  const canAdd=mayAddSkill(writers,canOwner);
  const adding=asked.add!==undefined&&canAdd;
  const agents=adding?null:await companySkillsPage(company.id);
  const head=await skillsHead({slug,title,canAdd,adding});
  return <Page title={title} crumbs={head.crumbs} actions={head.actions}><main className="content"><Skills company={company.id} person={user.id} slug={slug} agents={agents} writers={writers} manage={manage} owner={canOwner} adding={adding}/></main></Page>;
 }
 const message=pageAlert(asked.message,t);
 if(section==='approvals') {
  const [{items,available},done,left]=await Promise.all([approvalQueue(db,company.id,user.id,role),doneQueue(db,company.id,user.id),questionsWaiting(db,company.id)]);
  // Inbox (#3706, #3997): its head says what is there; Mentions and Board updates are the person's Plan board
  // notifications, and Done is the items they decided, read from existing waiting_items rows.
  const plan=planBoardRuns()&&await db.rpc('addons_on',{c:company.id}).then(({data,error})=>!error&&Array.isArray(data)&&data.includes('plan-board'),()=>false);
  const planPath=catalogueAddon('plan-board')?.path??'plan';
  const view=asked.view==='done'?'done':plan&&(asked.view==='mentions'||asked.view==='updates')?asked.view:null;
  return <Page title={title} heading={<InboxHead slug={slug} company={company.id} plan={plan} drawn={items.length} doneDrawn={{count:done.items.length,more:done.more}}/>} actions={<InboxMarkAll slug={slug} plan={plan}/>}><main className="content" data-kanban={view?undefined:true}>
   {view==='done'?<InboxDone items={done.items} failed={!done.available}/>:view&&plan?<InboxNotes slug={slug} plan={planPath} view={view}/>:<Waiting key={`${company.id}:waiting`} company={company.id} slug={slug} writer={canCreate} me={user.id} items={items} questions={left.questions} unread={!available||!left.available} message={message}
   people={{slug}}/>}</main></Page>;
 }
 const waitingRows=section==='home'?await approvalQueue(db,company.id,user.id,role).then(({waiting,available})=>available?waiting:null):null;
 return <Page title={title}><main className="content">{section==='library'?<Library key={company.id} slug={slug}/>:section==='home'?<Home slug={slug} companyId={company.id} companyName={company.name} waitingRows={waitingRows} role={role}/>:<section className="panel"><h2>{title}</h2><EmptyState icon={Inbox} message={t('noDataToDisplayYet')}/></section>}</main></Page>;
}
