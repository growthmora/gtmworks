import { i18n } from '@/lib/i18n.mjs';
import { supabase } from '@/lib/supabase';
import { sections } from '@/lib/navigation';
import { drawnFrom } from '@/lib/screen-read';
import { EmptyState } from '@/components/paperclip/EmptyState';
import { Inbox } from 'lucide-react';
import Page from '@/app/page-frame';
import { canCreateCard } from '@/lib/card-permissions.mjs';
import { pageAlert } from '@/lib/page-alert.mjs';
import Home from './home';
import Skills, { mayAddSkill, skillsHead } from './skills';
import Library from './library';
import { companySkillsPage, companySkillWriters } from '@/lib/company-skill-items';
import Board from './board';
import { WorkTabs } from '@/app/work-tabs';
import Waiting from './waiting';
import { InboxHead, InboxMarkAll, InboxNotes, InboxDone } from '@/app/inbox';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { catalogueAddon } from '@/lib/addons.mjs';
import { homeScreen } from './home-read';
import { inboxScreen } from './inbox-read';
import { sectionScreen, type Asked } from './section-read';

// The Inbox and Home are each drawn from their screen's read (inbox-read.ts, home-read.ts, #5790), and any other address
// under the Company leads where section-read.ts says; GET /api/screens/inbox, home and section answer the same.
export default async function CompanyPage({params,searchParams}:{params:Promise<{slug:string,section?:string[]}>,searchParams:Promise<Asked&{message?:string,view?:string,add?:string}>}) { const {t}=i18n();
 const {slug,section:parts}=await params; const asked=await searchParams; const address=parts?.join('/')||'chats';
 if(address==='home') {
  const {data}=drawnFrom(await homeScreen({slug,asked}));
  return <Page title={t('home')}><main className="content"><Home slug={slug} home={data}/></main></Page>;
 }
 if(address==='approvals') {
  // Inbox (#3706, #3997): its head says what is there; Mentions and Board updates are the person's Plan board
  // notifications, and Done is the items they decided, read from existing waiting_items rows.
  const {person,data:{company,writer,plan,view,waiting,done}}=drawnFrom(await inboxScreen({slug,view:asked.view,asked}));
  return <Page title={t('inbox')} heading={<InboxHead slug={slug} company={company} plan={plan} drawn={waiting.items.length} doneDrawn={{count:done.count,more:done.more}}/>} actions={<InboxMarkAll slug={slug} plan={plan}/>}><main className="content" data-kanban={view?undefined:true}>
   {view==='done'?<InboxDone items={done.items} failed={done.unread}/>:view?<InboxNotes slug={slug} plan={catalogueAddon('plan-board')?.path??'plan'} view={view}/>:<Waiting key={`${company}:waiting`} company={company} slug={slug} writer={writer} me={person} items={waiting.items} questions={waiting.questions} unread={waiting.unread} message={pageAlert(asked.message,t)}
   people={{slug}}/>}</main></Page>;
 }
 const {person,data:{section,company,role}}=drawnFrom(await sectionScreen({slug,section:address,asked}));
 const title=t(sections[section]);
 const manage=roleAtLeast(role,'manager'); const canOwner=roleAtLeast(role,'owner');
 const canCreate=canCreateCard({role:role});
 // The Kanban board (spec #2118, #2154): the Company's Engine's own Kanban board at work/kanban. Its frame is drawn here
 // from nothing the Engine keeps, and the browser reads its columns and Tasks after (ADR 0030); a person who is no Member
 // found no Company above. A Task opens over it at ?card=<its id> in the Engine's Task window (#835), which the board
 // draws and reads itself. New task (/work/new) is the board with its New task open (#836); a Viewer gets the board alone.
 // With the Plan board Add-on on for the Company (public.addons_on, as the sidebar reads it), the board says that work
 // for a Member goes there, with a link (#2984).
 if(section==='work/new'||section==='work/kanban') {
  const plan=await (await supabase()).rpc('addons_on',{c:company.id}).then(({data})=>Array.isArray(data)&&data.includes('plan-board')?`/c/${slug}/${catalogueAddon('plan-board')?.path??'plan'}`:null,()=>null);
  return <Page title={title} tabs={<WorkTabs slug={slug} plan={!!plan}/>} holds={{tools:true}} actions={<div id="work-head-tools" className="work-head-tools"/>}><main className="content" data-kanban><Board key={company.id} company={company.id} name={company.name} slug={slug} writer={canCreate} manager={manage} admin={canOwner} me={person} creating={section==='work/new'} plan={plan}/></main></Page>;
 }
 // The Skills page (#2039): its list, or Add a skill (`?add`) for a person who may add one, which reads no Agent's Skills.
 if(section==='skills') {
  const writers=manage?await companySkillWriters(company.id):[];
  const canAdd=mayAddSkill(writers,canOwner);
  const adding=asked.add!==undefined&&canAdd;
  const agents=adding?null:await companySkillsPage(company.id);
  const head=await skillsHead({slug,title,canAdd,adding});
  return <Page title={title} crumbs={head.crumbs} actions={head.actions}><main className="content"><Skills company={company.id} person={person} slug={slug} agents={agents} writers={writers} manage={manage} owner={canOwner} adding={adding}/></main></Page>;
 }
 return <Page title={title}><main className="content">{section==='library'?<Library key={company.id} slug={slug}/>:<section className="panel"><h2>{title}</h2><EmptyState icon={Inbox} message={t('noDataToDisplayYet')}/></section>}</main></Page>;
}
