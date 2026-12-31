import { i18n } from '@/lib/i18n.mjs';
import { notFound, redirect } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import { mustRead } from '@/lib/read-failed';
import { sections, movedSections } from '@/lib/navigation';
import { EmptyState } from '@/components/paperclip/EmptyState';
import { Inbox } from 'lucide-react';
import Page from '@/app/page-frame';
import { approvalQueue, doneQueue, questionsWaiting } from '@/lib/approval-queue';
import { canCreateCard } from '@/lib/card-permissions.mjs';
import { pageAlert } from '@/lib/page-alert.mjs';
import Home from './home';
import Skills, { skillsHead } from './skills';
import Library from './library';
import { libraryScreen, skillsScreen } from './screen-read';
import { drawnFrom } from '@/lib/screen-read';
import Board from './board';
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
 const oldCard=parts?.[0]==='work'&&parts?.[1]==='board'&&parts.length>2; const section=oldCard?'work/board':parts?.join('/') || 'chats';
 // The Projects page is gone (#1034, #1165): where a Task's work goes is its Business line, the Engine's tenant, so an
 // old address of the page opens the board.
 if(section==='projects') redirect(`/c/${slug}/work/kanban`);
 // The Marketing board became the Kanban board at work/kanban (#2154): an old link keeps the Task it had open.
 if(section==='work/board') { const kept=new URLSearchParams(asked.card?{card:asked.card}:{}).toString(); redirect(`/c/${slug}/work/kanban${kept?`?${kept}`:''}`); }
 // Skills and the Library are each drawn from their screen's read (./screen-read.ts, #5787), which GET /api/screens/skills
 // and /api/screens/library answer too.
 if(section==='skills') {
  const {person,data}=drawnFrom(await skillsScreen({slug,add:asked.add!==undefined})), title=t(sections.skills);
  const head=skillsHead({slug,title,canAdd:data.canAdd,adding:data.adding});
  return <Page title={title} crumbs={head.crumbs} actions={head.actions}><main className="content"><Skills person={person} slug={slug} read={data}/></main></Page>;
 }
 if(section==='library') {
  const {data}=drawnFrom(await libraryScreen({slug}));
  return <Page title={t(sections.library)}><main className="content"><Library key={data.company} slug={slug}/></main></Page>;
 }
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
  return <Page title={title} tabs={<WorkTabs slug={slug} plan={!!plan}/>} holds={{tools:true}} actions={<div id="work-head-tools" className="work-head-tools"/>}><main className="content" data-kanban><Board key={company.id} company={company.id} name={company.name} slug={slug} writer={canCreate} manager={manage} admin={canOwner} me={user.id} creating={section==='work/new'} plan={plan}/></main></Page>;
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
 return <Page title={title}><main className="content">{section==='home'?<Home slug={slug} companyId={company.id} companyName={company.name} waitingRows={waitingRows} role={role}/>:<section className="panel"><h2>{title}</h2><EmptyState icon={Inbox} message={t('noDataToDisplayYet')}/></section>}</main></Page>;
}
