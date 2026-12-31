import './tokens.css';
import './shell.css';
import { i18n } from '@/lib/i18n.mjs';
import { signedInUser, supabase } from '@/lib/supabase';
import { keptWidths, panelCookies, tabsCookie } from '@/lib/panel-cookies';
import { SidebarPerson, SettingsGear } from './sidebar-foot';
import Link from '@/lib/link';
import { recentChats } from '@/lib/sidebar-chats';
import { isNewFor, orderAgents, sidebarSections } from '@/lib/sidebar.mjs';
import { companyAgents } from '@/lib/shown-agents';
import { companyPageReads, sidebarViewKept } from '@/lib/company-page-reads';
import { companyLooks } from '@/lib/agent-looks';
import { LooksProvider } from '@/lib/agent-looks-client';
import { changeAgentLook, resetAgentLook } from './agent-look-actions';
import { readAgentSeers, setAgentVisible } from './agent-visibility-actions';
import { AgentSeersProvider } from './agent-seers-client';
import { agentFaceStates, type AgentFaceState } from '@/lib/agent-face-states';
import { renderOf } from '@/lib/open-turns-read.mjs';
import { headers } from 'next/headers';
import { ShellIcon } from '@/components/shell-icon';
import { CallableAgentsProvider, ComposerPlaceProvider } from '@/app/composer-place';
import Switcher from '@/app/c/[slug]/[[...section]]/switcher';
import RecentChats, { ChatCounts } from './recent-chats';
import SidebarProjects from './sidebar-projects';
import { ProjectsProvider } from './projects';
import { SidebarLive, SidebarRegion } from './sidebar-live';
import FirstRunChoice, { FirstRunGate } from './first-run-choice';
import SidebarChats, { AgentStrip } from './sidebar-chats';
import { chooseWorkMode } from './work-mode-actions';
import TaskNews from './task-news';
import { ChatTabs } from './chat-tabs';
import NewChatKey, { NewTaskKey } from './new-chat-key';
import { HandOver } from './hand-over';
import { CommandSearch } from './command-search';
import { searchBoxConversations, searchBoxMessages } from './all-conversations-actions';
import { searchBoxPeople } from './search-box-actions';
import { readyRoleNames } from '@/lib/ready-roles';
import { Frame, OnlyAt, PhoneTopContext, WindowOnly } from './frame';
import { ShellRail, ShellTabBar } from './shell-rail';
import { ShellTop } from './shell-top';
import { LeadDock } from './lead-dock';
import { AgentFace } from '@/components/agent-face';
import { cookies } from 'next/headers';
import { markOpen } from '@/lib/chat-open-timing';
import { AppsSheetProvider } from './apps-sheet';
import UpdateReady from './update-ready';
import PageOpen from './page-open';
import { PageKeys } from './page-keys';
import { PagePlace } from './page-place';
import type { ReactNode } from 'react';
import { cache } from 'react';
import { ShellPlace } from './shell-place';
import { CompanyHere } from './company-here';
import { SidebarEntry } from './sidebar-entry';
import { teamChatMarks } from '@/lib/team-chat';
import { approvalQueue, doneQueue } from '@/lib/approval-queue';
import { addonCatalogue, catalogueAddon } from '@/lib/addons.mjs';
import { planBoardRuns } from '@/lib/plan-board-gate.mjs';
import { SidebarAddon } from './sidebar-addons';
import { InboxPanel, PlacePanel } from './inbox';
import { SidebarSections, SidebarViewProvider } from './sidebar-view';
import { ConversationLabelsProvider } from './conversation-labels';
import { ScreenNotesMenuButton, ScreenNotesMount } from './screen-notes';

// The view the Shell draws when its read failed: the default, not known, so the kept one is read before a change is kept.
const unknownView={known:false,view:null,revision:0};

// The sidebar's reads, once per request: they go out together, as a page's own do, each one round trip (decision 0042).
// Every Agent's state for this reader (#699) is read in one call beside the Agents themselves; a failed read leaves them
// idle, and the sidebar's poll (app/sidebar-live) follows it from there. The Company's looks are read here once for every face under the Shell (#697). The Company's layout starts them
// beside the page's own reads (app/c/[slug]/layout.tsx), and Home finds its Agents here too. Each comes with the
// Company's page reads, asked with the sign-in check (lib/company-page-reads, #3672), and is read on its own only when
// those failed: the Conversations and the Agents the reader is shown (lib/conversation-list), the team chats they opened
// (lib/team-chat) and what waits on them (lib/approval-queue) find it there too.
// Kept by the Company alone, so the layout's start, the Shell and Home share one read (#3936): the reader is the one the
// request's own sign-in check names (lib/supabase signedInUser, asked once per request), never an argument a caller may leave out.
export const sidebarReads=cache(async(id:string|undefined)=>{
 const db=await supabase();
 // The render's own id goes with its owner read (#3591, lib/open-turns-read.mjs).
 const render=renderOf(await headers());
 const [reads,{data:{user}}]=await Promise.all([companyPageReads(db,id),signedInUser()]);
 const person=user?.id;
 return Promise.all([
  id?Promise.all([reads?orderAgents(reads.agents):companyAgents(db,id),agentFaceStates(db,id,undefined,render,reads?.faces).then(({states})=>states)]):[[],{} as Record<string,AgentFaceState>] as const,
  id?recentChats(db,id,person):[],
  companyLooks(db,id,reads?.looks),
  // The Team chats with something new for this reader (#1028), marked on their Agents' faces, from the same session-list reads as the recent chats.
  id?teamChatMarks(db,id).catch(()=>null):null,
  // The Add-ons on for this Company (#1367): each has its navigation entry while it is on, and none otherwise. `at` is when
  // they were read, null when the read failed: what the Add-ons page told the sidebar gives way only to a read (app/sidebar-addons, #3141).
  id?(reads?Promise.resolve({data:reads.addons_on,error:null}):db.rpc('addons_on',{c:id})).then(({data,error})=>!error&&Array.isArray(data)?{on:data as string[],at:Date.now() as number|null}:{on:[] as string[],at:null}):{on:[] as string[],at:null},
  // The reader's own view of the sidebar (#3426): how they sort, group and filter it and which sections show, with its
  // revision (#3489), which each save names. A read that failed draws the default but is not known: before their first
  // change is kept, the view kept for them is read again, so a default drawn for a failed read never replaces the
  // choices they keep (app/sidebar-view).
  id?sidebarViewKept(db,id).then(({data,error})=>{ const kept=data as {view:unknown,revision:number}|null; return error||!kept?unknownView:{known:true,view:kept.view,revision:kept.revision}; },()=>unknownView):unknownView,
 ]);
});
// The count of what waits on the reader (#841), read beside the sidebar's reads so it never holds the frame, and kept as
// a number: a Promise handed to a client component is drawn as its fallback while the page hydrates, and the server's
// pill already holds the count (#2392).
const waitingCount=cache(async(id:string|undefined,person:string)=>
 id?approvalQueue(await supabase(),id,person).then(({waiting,available})=>available?waiting:undefined,()=>undefined):0);
// The items the person decided (#3997), shown as Inbox's Done count in its panel.
const doneCount=cache(async(id:string|undefined,person:string)=>
 id?doneQueue(await supabase(),id,person).then(done=>({count:done.items.length,more:done.more}),()=>undefined):undefined);
/** Starts the Shell's reads for the reader's Company as soon as it is known (#3672): the Company's layout calls it once
 * the Company is found among the reader's own (lib/company-reader companyOf), so they go out beside the reads of the
 * reader's Role rather than after them. Each read is the reader's own, which the database checks as before; the Shell and
 * the page under it then find them under React's cache. */
export function preloadShell(id:string,person:string) {
 sidebarReads(id).catch(()=>undefined);
 void waitingCount(id,person);
 void doneCount(id,person);
}
// `work_mode` is the Company's first-run answer, read with the Company itself (lib/company-reader companyOf): null while
// its Owner has not answered.
type Company = {id:string,slug:string,name:string,work_mode?:string|null};

// The frame every screen sits in (design-reference: #sidebar), drawn once by the Company's layout (#789): moving between
// its pages draws only the page, and the sidebar stays as it is, read once; its poll (app/sidebar-live) keeps the counts,
// the chats and the Agents' faces fresh. From the top: the Company, search and a new chat with Lead; the entries; the
// Agents with Lead first; this person's recent chats and cards; More (#3418); Connect apps, which opens the apps as a sheet
// over the page (#201); the person row, which opens Your profile, and the gear, which opens Settings (#3418). The install
// owner also sees the updates item above Connect apps when there is something to say of gtmworks's updates (#442, #917,
// #3409).
// Which entry, Agent and Conversation are open follows the page shown under it (app/shell-place). `personId` is
// the signed-in person, for whom an Agent Lead made at their request is marked new until they open it (#13).
// `role` is the Role's name as shown, `memberRole` the Role itself (lib/member-roles.mjs), for the search box.
// `canWrite` is what the reader's Role lets them do (lib/company-reader): who can write a chat gets "N" for a
// new one (app/new-chat-key); only the Owner gets "New agent", the + of the Agents' head (#1012, #4436). `installOwner` is whether they are also
// the install owner (#915, #917): Update ready, Update now and Backup are theirs alone.
export default async function Shell({company,companies,personId,personName,role,memberRole='',owner=false,installOwner=false,canWrite=false,people=[],children}:{company?:Company,companies:Company[],personId:string,personName:string,role:string,owner?:boolean,installOwner?:boolean,canWrite?:boolean,people?:readonly {id:string,name:string,photo:string|null}[],children:ReactNode,memberRole?:string}) { const {t}=i18n();
 const slug=company?.slug;
 const id=company?.id;
 const [[[agents,states],chats,looks,team,{on:addonsOn,at:addonsReadAt},sidebarViewRead],approvalCount,doneDrawn]=await Promise.all([sidebarReads(id),waitingCount(id,personId),doneCount(id,personId)]);
 const workMode=company?.work_mode;
 const writer=!!id&&(owner||canWrite);
 markOpen('sidebar');
 // What the sidebar already knows of the open page's Agent (app/shell-place): Lead's chat at /chat, and the Agent of each
 // listed Conversation.
 const lead=(agents.find(agent=>agent.is_default)??agents[0])?.id;
 const chatAgents=Object.fromEntries((chats||[]).flatMap(chat=>chat.agent?[[chat.id,chat.agent]]:[]));
 // The context panel (#3701; design-reference-layout: the Chats panel): its head, the place's name and a new chat, then the
 // sections in the reader's own order (#3426). The rail, the top bar and the phone's tab bar hold what the sidebar's top,
 // entries and foot held (inventory FEATURES §1); on a phone the drawer adds the rail's places and the person.
 const chatsPanel=<>
  {slug&&<div className="ctx-head"><h2 className="ctx-title">{t('chats')}</h2>{/* A Viewer cannot write in a chat, so none is offered them (#4185). */}
   {writer&&<div className="sb-icons"><Link className="circle-btn" href={`/c/${slug}/chat`} aria-label={t('newChat')} title={t('newChat')}><ShellIcon name="compose"/></Link></div>}</div>}
  <nav className="sb-scroll nav" aria-label={t('chats')}>{slug&&<>
   {/* The sections below come in the reader's own order, each shown or hidden as they chose (#3426, app/sidebar-view). */}
   <SidebarSections parts={{
    // Each Add-on's entry, while it is on: as read here, or as the Add-ons page reads it back after a change (#3141). Every
    // entry of the catalogue is drawn, an Add-on that is off too, so it can show at once where this sidebar is not drawn again.
    addons:<div className="sb-nav sb-addons">{addonCatalogue.map(addon=><SidebarAddon key={addon.key} company={id||''} addon={addon.key} on={addonsOn.includes(addon.key)} drawn={addonsReadAt}><div className="sb-row">
     <SidebarEntry className="sb-item" href={`/c/${slug}/${addon.path}`} entry={addon.path}><ShellIcon name={addon.icon}/><span className="od-fill">{t(addon.name)}</span></SidebarEntry>
    </div></SidebarAddon>)}</div>,
    agents:<SidebarChats slug={slug} company={id||''} agents={agents.map(agent=>({id:agent.id,name:agent.name,is_default:agent.is_default,fresh:isNewFor(agent,personId)}))} owner={owner} writer={writer} team={team??{}} chats={chats} person={personId}/>,
    // Projects (#1497): the Engine's own projects of the Agents this person writes to; drawn only where the Company's
    // Conversations run on the Engine's socket.
    projects:writer?<SidebarProjects slug={slug} chats={chats} person={personId}/>:null,
    conversations:<SidebarRegion className="sb-sec" id="sb-recent" aria-label={t('recentChats')}>
     <RecentChats slug={slug} company={company?.id||''} person={personId} chats={chats} admin={owner} writer={writer} people={people}/>
     {/* design-reference-card: "All conversations", under the recent chats (#673; design-reference-layout: the panel's last row). */}
     <SidebarEntry className="sb-item sb-all" href={`/c/${slug}/conversations`} entry="all-conversations"><ShellIcon name="archive"/><span className="od-fill">{t('allConversations')}</span><ShellIcon name="chevron"/></SidebarEntry>
    </SidebarRegion>,
   }} working={['conversations','addons']}/>
  </>}</nav>
 </>;
 // Inbox has its own panel (#3706): Waiting on you, Mentions and Board updates, the person's own.
 // What a person hears of their Tasks stands beside both panels, so every page has it (#4908), and so do the counts of
 // their chats, which the browser's tab and a phone's menu button say (#5463).
 const sidebar=<>{slug&&id&&<><TaskNews slug={slug} company={id} person={personId}/><ChatCounts company={id} person={personId} chats={chats}/></>}<PlacePanel inbox={company?.id&&slug?<InboxPanel slug={slug} company={company.id} plan={addonsOn.includes('plan-board')&&planBoardRuns()} drawnCount={approvalCount} drawnDone={doneDrawn}/>:null}>{chatsPanel}</PlacePanel></>;
 const leadAgent=agents.find(agent=>agent.is_default)??agents[0];
 const viewer=!!slug&&!writer;
 const leadFace=leadAgent?<AgentFace agent={leadAgent.id} size={18}/>:null;
 const update=company&&slug?<OnlyAt narrow={false}><UpdateReady person={personId} installOwner={installOwner} rail/></OnlyAt>:null;
 // Work opens the Plan board while the Company has it on, else the Kanban board, as /work sends it on (#3701).
 const work=addonsOn.includes('plan-board')&&planBoardRuns()?catalogueAddon('plan-board')?.path??'plan':'work/kanban';
 const rail=company&&slug?<ShellRail slug={slug} company={company.id} companies={companies} lead={lead} role={memberRole} count={approvalCount} person={{id:personId,name:personName,role}} installOwner={installOwner} update={update} work={work}/>:null;
 const tabbar=company&&slug?<ShellTabBar slug={slug} company={company.id} lead={lead} role={memberRole} count={approvalCount} work={work}/>:null;
 const top=company&&slug?<ShellTop slug={slug} lead={leadAgent?.name} viewer={viewer} face={leadFace} bell={work==='work/kanban'?undefined:work} alertsOf={owner?company.id:undefined} mentionsOf={company.id}/>:null;
 const dock=company&&slug&&leadAgent?<LeadDock slug={slug} lead={leadAgent.id} name={leadAgent.name} viewer={viewer} face={<AgentFace agent={leadAgent.id} size={24}/>}/>:null;
 // On a phone the drawer opens with the Company and the rail's places, and ends with the person and Settings (#3418).
 const drawerTop=company&&slug?<div className="drawer-top"><div className="ws"><Switcher companies={companies} slug={company.slug}/></div></div>:null;
 const drawerFoot=slug?<>{company&&<OnlyAt narrow><div className="drawer-update"><UpdateReady person={personId} installOwner={installOwner}/></div></OnlyAt>}
  <div className="sb-foot sidebar-bottom drawer-foot"><SidebarPerson slug={slug} person={personId} name={personName} role={role}/><ScreenNotesMenuButton/><SettingsGear slug={slug}/></div></>:null;
 const kept=await cookies().then(jar=>({rest:jar.get(panelCookies.rest)?.value!=='0',work:jar.get(panelCookies.work)?.value==='1',widths:keptWidths(name=>jar.get(name)?.value),details:jar.get(panelCookies.details)?.value!=='0',tabs:jar.get(tabsCookie)?.value===personId}),()=>({rest:true,work:false,details:true,tabs:false}));
 // First run's one question (#9): while the Company has no answer, its Owner is asked before anything else, over an
 // inert workspace.
 const asking=!!company?.id&&owner&&workMode===null;
 const mark=<svg className="ws__mark" viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect width="32" height="32" rx="9" fill="var(--gw-accent)"/><path d="M21.5 11.5a7 7 0 1 0 1 7.5h-6.5" fill="none" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/></svg>;
 const main=agents.find(agent=>agent.is_default);
 const question=asking&&company?<FirstRunChoice slug={company.slug} company={company.id} person={personId} personName={personName} lead={main?{id:main.id,name:main.name}:null} mark={mark} brand={<>gtm<span>works</span></>} finish={chooseWorkMode}/>:null;
 // The one search box (#1476): Ctrl K or the sidebar's search button, over any page of the Company; what it offers is
 // the reader's Role's (lib/command-search.mjs).
 const search=company?.id?<CommandSearch slug={company.slug} company={company.id} person={personId} role={memberRole} writer={writer} installOwner={installOwner} agents={agents.map(agent=>({id:agent.id,name:agent.name,main:!!agent.is_default}))} roles={owner?readyRoleNames():undefined} plan={work!=='work/kanban'} conversations={searchBoxConversations} messages={searchBoxMessages} people={searchBoxPeople}/>:null;
 // What a menu's "Hand to an Agent" opens (#5150), over any page, for a person whose Role runs commands and who sees an Agent.
 const hand=writer&&company?.id&&agents.length?<HandOver slug={company.slug} company={company.id} agents={agents.map(agent=>({id:agent.id,name:agent.name,main:!!agent.is_default}))}/>:null;
 // An update's progress is in the updates window the sidebar item opens (#3409): nothing of it sits on the page.
 const strip=slug&&agents.length?<AgentStrip slug={slug} owner={owner} writer={writer} team={team??{}} agents={agents.map(({id,name,is_default})=>({id,name,is_default}))}/>:null;
 const notes=company&&slug?<ScreenNotesMount slug={slug} company={company.id} person={personId} admin={owner} agent={leadAgent?.id??null} version={process.env.GTMWORKS_VERSION||'source'}/>:null;
 // A failed read of the Add-ons hides no Plan board's tab (#5171).
 const tabs=company?.id?<ChatTabs slug={company.slug} company={company.id} person={personId} agents={agents.map(({id,name,is_default})=>({id,name,is_default}))} lead={lead} chats={chats} team={team??{}} writer={writer} plan={work!=='work/kanban'||addonsReadAt===null&&planBoardRuns()} hadTabs={kept.tabs}/>:null;
 // The keys that start a chat and a Task are heard in the page the person is in, one beside another too (#5172).
 const keys=slug&&writer?<><NewChatKey href={`/c/${slug}/chat`}/><NewTaskKey slug={slug}/></>:null;
 const beside=company?.id?{slug:company.slug,company:company.id,person:personId,lead}:undefined;
 const framedPage=<>{keys}<PageKeys/><PagePlace/><Frame beside={beside} agentStrip={strip} rail={rail} top={top} tabbar={tabbar} tabs={tabs} dock={dock} drawerTop={drawerTop} drawerFoot={drawerFoot} kept={kept} sidebar={sidebar}>{notes&&<WindowOnly>{notes}</WindowOnly>}{children}</Frame>{hand}<WindowOnly>{search}<PageOpen/></WindowOnly></>;
 const phoneTop={lead:leadAgent?.name,viewer,face:leadAgent?<AgentFace agent={leadAgent.id} size={22}/>:null,slug,bell:work==='work/kanban'?undefined:work,alertsOf:owner?company?.id:undefined,mentionsOf:company?.id};
 // A writer's projects are read once for the sidebar, the open Conversation's head and the idea (app/projects.tsx).
 const viewed=company?.id?<SidebarViewProvider company={company.id} person={personId} initial={sidebarViewRead} agents={agents.map(agent=>({id:agent.id,name:agent.name}))} drawn={writer?sidebarSections:sidebarSections.filter(section=>section!=='projects')} admin={owner}><PhoneTopContext value={phoneTop}>{framedPage}</PhoneTopContext></SidebarViewProvider>:framedPage;
 // Around a Viewer's page too, switched off, so a page drawn again for a changed Role keeps its place in the tree (#4468).
 const frame=company?.id?<ProjectsProvider company={company.id} slug={company.slug} person={personId} on={writer} chats={chats}>{viewed}</ProjectsProvider>:viewed;
 // The apps sheet sits around the whole frame, so the sidebar and every composer's "+" open it (#202).
 const labels=company?.id?<ConversationLabelsProvider company={company.id} person={personId}>{frame}</ConversationLabelsProvider>:frame;
 const framed=company?.id?<AppsSheetProvider company={company.id} slug={company.slug} person={personId} owner={owner}>{labels}</AppsSheetProvider>:frame;
 const shown=<FirstRunGate question={question}>{framed}</FirstRunGate>;
 // The composer's "+" menu calls the Agents this Member sees, as the sidebar lists them (#153); the "@" list offers the
 // same Agents with the line under each name and their state (#154; design-reference: mentionMenu).
 const callable=agents.map(({id,connection_id,name})=>({id,connection_id,name,status:states[id]??'idle'}));
 // Its Connect apps and Model (#158) read the Company and whether this reader is its Owner.
 const place=company?.id?{company:company.id,owner,person:personId,conversations:searchBoxConversations}:null;
 // The workspace (data-workspace, which a browser test reads as the page hydrated) is drawn here, around the Shell's own tree, and
 // not by the layout around <Shell/>: Shell is async, so Next sends its tree as a row of its own, and a host element whose
 // direct child is that row is thrown away by React when the row has not reached the browser as the page hydrates (a
 // load that is slow): React draws the element again, finds the page's own HTML inside it and fails with #418 (#2392).
 // A person in more than one Company is told which they are in (#5463).
 return <div className="contents" data-workspace><CompanyHere name={company&&companies.length>1?company.name:null}><ShellPlace lead={lead} chatAgents={chatAgents}><LooksProvider looks={looks} change={owner&&company?{company:company.id,slug:company.slug,save:changeAgentLook,reset:resetAgentLook}:null}><CallableAgentsProvider agents={callable}><ComposerPlaceProvider place={place}><AgentSeersProvider place={company?.id?{company:company.id,reader:personId,read:readAgentSeers,save:setAgentVisible}:null}>{company?.id?<SidebarLive company={company.id} person={personId} agents={agents.map(agent=>agent.id)} role={memberRole} states={states}>{shown}</SidebarLive>:shown}</AgentSeersProvider></ComposerPlaceProvider></CallableAgentsProvider></LooksProvider></ShellPlace></CompanyHere></div>;
}
