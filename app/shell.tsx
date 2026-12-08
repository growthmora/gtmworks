import './tokens.css';
import './shell.css';
import { getI18n } from '@/lib/i18n-server';
import { supabase } from '@/lib/supabase';
import AccountMenu, { ThemeToggle } from './account-menu';
import Link from '@/lib/link';
import { shellNav } from '@/lib/navigation';
import { recentChats } from '@/lib/sidebar-chats';
import { companyAgents, isNewFor } from '@/lib/sidebar.mjs';
import { Birth } from '@/components/face-moments';
import ApprovalsCount from './approvals-count';
import { companyLooks } from '@/lib/agent-looks';
import { LooksProvider } from '@/lib/agent-looks-client';
import { changeAgentLook, resetAgentLook } from './agent-look-actions';
import { readAgentSeers, setAgentVisible } from './agent-visibility-actions';
import { AgentSeersProvider } from './agent-seers-client';
import { agentFaceStates, type AgentFaceState } from '@/lib/agent-face-states';
import { ShellIcon } from '@/components/shell-icon';
import { CallableAgentsProvider, ComposerPlaceProvider } from '@/app/conversation-composer';
import Switcher from '@/app/c/[slug]/[[...section]]/switcher';
import RecentChats from './recent-chats';
import SidebarProjects from './sidebar-projects';
import { ProjectsProvider } from './projects';
import { AgentTile, SidebarLive } from './sidebar-live';
import FirstRunChoice, { FirstRunGate } from './first-run-choice';
import AgentGrid from './agent-grid';
import { chooseWorkMode } from './work-mode-actions';
import NewChatKey from './new-chat-key';
import { CommandSearch, SearchBoxButton } from './command-search';
import { searchBoxConversations, searchBoxMessages } from './all-conversations-actions';
import { Frame } from './frame';
import { markOpen } from '@/lib/chat-open-timing';
import { AppsSheetProvider, AppsButton } from './apps-sheet';
import UpdateReady from './update-ready';
import InstallUpdate from './install-update';
import type { ReactNode } from 'react';
import { cache } from 'react';
import { ShellPlace } from './shell-place';
import { SidebarEntry } from './sidebar-entry';
import TeamChatEntries from './team-chat-entries';
import { teamChatMarks } from '@/lib/team-chat';
import { addonCatalogue } from '@/lib/addons.mjs';

// The sidebar's reads, once per request: they go out together, as a page's own do, each one round trip (decision 0042).
// Every Agent's state for this reader (#699) is read in one call beside the Agents themselves; a failed read leaves them
// idle, and the sidebar's poll (app/sidebar-live) follows it from there. The Company's looks are read here once for every face under the Shell (#697). The Company's layout starts them
// beside the page's own reads (app/c/[slug]/layout.tsx), and Home finds its Agents here too.
export const sidebarReads=cache(async(id:string|undefined)=>{
 const db=await supabase();
 return Promise.all([
  id?Promise.all([companyAgents(db,id),agentFaceStates(db,id).then(({states})=>states)]):[[],{} as Record<string,AgentFaceState>] as const,
  id?recentChats(db,id):[],
  id?db.from('companies').select('work_mode').eq('id',id).maybeSingle().then(({data})=>data?.work_mode as string|null|undefined):undefined,
  companyLooks(db,id),
  // The team chats with something new for this reader (#1028), from the same session-list reads as the recent chats.
  id?teamChatMarks(db,id).catch(()=>null):null,
  // The Add-ons on for this Company (#1367): each has its navigation entry while it is on, and none otherwise.
  id?db.rpc('addons_on',{c:id}).then(({data})=>Array.isArray(data)?data as string[]:[]):[] as string[],
 ]);
});
type Company = {id:string,slug:string,name:string};

// The frame every screen sits in (design-reference: #sidebar), drawn once by the Company's layout (#789): moving between
// its pages draws only the page, and the sidebar stays as it is, read once; its poll (app/sidebar-live) keeps the counts,
// the chats and the Agents' faces fresh. From the top: the Company, search and a new chat with Lead; the entries; the
// Agents with Lead first; this person's recent chats and cards; Connect apps, which opens the apps as a sheet over the page (#201), the
// account and theme. An Owner also sees Update ready above Connect apps when a newer gtmworks exists (#442).
// Which entry, Agent and Conversation are open follows the page shown under it (app/shell-place). `personId` is
// the signed-in person, for whom an Agent Lead made at their request is marked new until they open it (#13).
// `approvalCount` may still be on its way (app/approvals-count.tsx).
// `role` is the Role's name as shown, `memberRole` the Role itself (lib/member-roles.mjs), for the search box.
// `manage` and `canWrite` are what the reader's Role lets them do (lib/company-reader): who can write a chat gets "N" for a
// new one (app/new-chat-key); only the Owner gets the "New agent" tile (#1012).
export default async function Shell({company,companies,personId,personName,role,memberRole='',owner=false,manage=false,canWrite=false,children,approvalCount=0}:{company?:Company,companies:Company[],personId:string,personName:string,role:string,owner?:boolean,manage?:boolean,canWrite?:boolean,children:ReactNode,approvalCount?:number|Promise<number|undefined>,memberRole?:string}) { const {t,theme,language}=await getI18n();
 const slug=company?.slug;
 const id=company?.id;
 const [[agents,states],chats,workMode,looks,team,addonsOn]=await sidebarReads(id);
 const writer=!!id&&(owner||canWrite);
 markOpen('sidebar');
 // What the sidebar already knows of the open page's Agent (app/shell-place): Lead's chat at /chat, and the Agent of each
 // listed Conversation.
 const lead=(agents.find(agent=>agent.is_default)??agents[0])?.id;
 const chatAgents=Object.fromEntries((chats||[]).flatMap(chat=>chat.agent?[[chat.id,chat.agent]]:[]));
 const account=<><AccountMenu slug={slug} company={company?.id} personId={personId} canManage={manage} owner={owner} alone={workMode==='alone'} personName={personName} role={role} theme={theme} companyName={company?.name} settingsHref={slug?`/c/${slug}/settings`:undefined} voiceHref={slug&&(owner||canWrite)?`/c/${slug}/settings?section=your-voice`:undefined}/><ThemeToggle theme={theme}/></>;
 const sidebar=<>
  <div className="sb-top">
   <div className="ws">
    <svg className="ws__mark" viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect width="32" height="32" rx="9" fill="var(--gw-accent)"/><path d="M21.5 11.5a7 7 0 1 0 1 7.5h-6.5" fill="none" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
    {company?<Switcher companies={companies} slug={company.slug}/>:<bdi className="ws__name">gtm<span>works</span></bdi>}
   </div>
   {slug&&<div className="sb-icons">
    <SearchBoxButton/>
    <Link className="circle-btn" href={`/c/${slug}/chat`} aria-label={t('newChat')} title={t('newChat')}><ShellIcon name="compose"/></Link>
   </div>}
  </div>
  {slug&&writer&&<NewChatKey href={`/c/${slug}/chat`}/>}
  <nav className="sb-scroll nav" aria-label={t('navigation')}>{slug&&<>
   <div className="sb-nav">{shellNav(memberRole).map(([path,label,icon])=><div key={path} className="sb-row">
    <SidebarEntry className="sb-item" href={`/c/${slug}/${path}`} entry={path}><ShellIcon name={icon}/><span className="od-fill">{t(label)}</span></SidebarEntry>
    {path==='work/board'&&<ApprovalsCount slug={slug} company={company?.id} count={approvalCount}/>}
   </div>)}
   {addonCatalogue.filter(addon=>addonsOn.includes(addon.key)).map(addon=><div key={addon.key} className="sb-row">
    <SidebarEntry className="sb-item" href={`/c/${slug}/${addon.path}`} entry={addon.path}><ShellIcon name={addon.icon}/><span className="od-fill">{t(addon.name)}</span></SidebarEntry>
   </div>)}</div>
   <section className="sb-sec" aria-labelledby="lbl-agents">
    <h2 className="sb-label" id="lbl-agents">{t('agents')}</h2>
    {/* A tile that arrives during the visit flashes once (#134). */}
    <AgentGrid company={id||''} agents={agents.map(agent=>agent.id)}>{agents.map(agent=>{const fresh=isNewFor(agent,personId); return <li key={agent.id}>
     <AgentTile agent={agent.id} href={`/c/${slug}/chat/${agent.id}`} named={[agent.name,agent.is_default&&t('mainAgent'),fresh&&t('agentNew'),agent.speciality].filter((part):part is string=>!!part)} title={agent.speciality?`${agent.name} · ${agent.speciality}`:agent.name}>
      <bdi className="agent-tile__name">{agent.name}</bdi>{agent.is_default&&<span className="agent-tile__main" aria-hidden="true">{t('mainAgent')}</span>}
      {fresh&&<><span className="agent-tile__new" aria-hidden="true">{t('agentNew')}</span><Birth agent={agent.id}/></>}
     </AgentTile>
    </li>;})}
    {/* Only the Owner adds an Agent; any other Member tells them (#1012). */}
    {owner&&<li><Link className="agent-tile agent-tile--new" href={`/c/${slug}/chat?new=agent`}><span className="agent-tile__plus"><ShellIcon name="plus"/></span><span className="agent-tile__name">{t('newAgent')}</span></Link></li>}</AgentGrid>
   </section>
   {/* An Agent's team chat (#1027, ADR 0037): one fixed entry per Agent this Member sees, above the person's own
       Conversations, marked when something new arrived since they last opened it (#1028). Pressing the Agent's own tile
       still opens the person's private Conversation with it. */}
   {!!id&&!!agents.length&&<section className="sb-sec" id="sb-team" aria-label={t('teamChat')}>
    <h2 className="sb-label" id="lbl-team">{t('teamChat')}</h2>
    <TeamChatEntries slug={slug} agents={agents.map(({id,name})=>({id,name}))} marks={team??{}}/>
   </section>}
   {/* Projects (#1497): the Engine's own projects of the Agents this person writes to, between the team chats and their
       own Conversations; drawn only where the Company's Conversations run on the Engine's socket. */}
   {writer&&<SidebarProjects slug={slug} chats={chats}/>}
  <section className="sb-sec" id="sb-recent" aria-label={t('recentChats')}>
    {/* design-reference-card: the sidebar's "All conversations" row, over the recent chats (#673). */}
    <SidebarEntry className="sb-item sb-all" href={`/c/${slug}/conversations`} entry="all-conversations"><ShellIcon name="archive"/><span className="od-fill">{t('allConversations')}</span><ShellIcon name="chevron"/></SidebarEntry>
    <RecentChats slug={slug} company={company?.id||''} person={personId} chats={chats} lead={agents[0]?.name||'Lead'}/>
   </section>
  </>}</nav>
  {/* The apps are read by the browser (app/company-apps-read.ts): the page is drawn with no Engine read and the count lands after. */}
  {/* Update now (#443): the update an Owner asked for, and how it ended, read by the browser so the page waits for nothing. */}
  {owner&&<InstallUpdate/>}
  <div className="sb-foot sidebar-bottom">{company?<><UpdateReady company={company.id} person={personId} owner={owner}/><AppsButton/>{account}</>:account}</div>
 </>;
 // First run's one question (#9): while the Company has no answer, its Owner is asked before anything else, over an
 // inert workspace.
 const asking=!!company?.id&&owner&&workMode===null;
 const mark=<svg className="ws__mark" viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect width="32" height="32" rx="9" fill="var(--gw-accent)"/><path d="M21.5 11.5a7 7 0 1 0 1 7.5h-6.5" fill="none" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/></svg>;
 const main=agents.find(agent=>agent.is_default);
 const question=asking&&company?<FirstRunChoice slug={company.slug} company={company.id} companyName={company.name} personName={personName} lead={main?{id:main.id,name:main.name}:null} mark={mark} brand={<>gtm<span>works</span></>} finish={chooseWorkMode}/>:null;
 // The one search box (#1476): Ctrl K or the sidebar's search button, over any page of the Company; what it offers is
 // the reader's Role's (lib/command-search.mjs).
 const search=company?.id?<CommandSearch slug={company.slug} company={company.id} person={personId} role={memberRole} writer={writer} agents={agents.map(agent=>({id:agent.id,name:agent.name,main:!!agent.is_default}))} conversations={searchBoxConversations} messages={searchBoxMessages}/>:null;
 const framedPage=<><Frame sidebar={sidebar}>{children}</Frame>{search}</>;
 // A writer's projects are read once for the sidebar, the open Conversation's head and the idea (app/projects.tsx).
 const frame=company?.id&&writer?<ProjectsProvider company={company.id} slug={company.slug}>{framedPage}</ProjectsProvider>:framedPage;
 // The apps sheet sits around the whole frame, so the sidebar, the account menu and every composer's "+" open it (#202).
 const framed=company?.id?<AppsSheetProvider company={company.id} person={personId} owner={owner} rtl={language==='ar'}>{frame}</AppsSheetProvider>:frame;
 const shown=<FirstRunGate question={question}>{framed}</FirstRunGate>;
 // The composer's "+" menu calls the Agents this Member sees, as the sidebar lists them (#153); the "@" list offers the
 // same Agents with the line under each name and their state (#154; design-reference: mentionMenu).
 const callable=agents.map(({id,connection_id,name,speciality})=>({id,connection_id,name,speciality,status:states[id]??'idle'}));
 // Its Connect apps and Model (#158) read the Company and whether this reader is its Owner.
 const place=company?.id?{company:company.id,owner,person:personId}:null;
 return <ShellPlace lead={lead} chatAgents={chatAgents}><LooksProvider looks={looks} change={owner&&company?{company:company.id,slug:company.slug,save:changeAgentLook,reset:resetAgentLook}:null}><CallableAgentsProvider agents={callable}><ComposerPlaceProvider place={place}><AgentSeersProvider place={company?.id?{company:company.id,read:readAgentSeers,save:setAgentVisible}:null}>{company?.id?<SidebarLive company={company.id} person={personId} agents={agents.map(agent=>agent.id)} states={states}>{shown}</SidebarLive>:shown}</AgentSeersProvider></ComposerPlaceProvider></CallableAgentsProvider></LooksProvider></ShellPlace>;
}
