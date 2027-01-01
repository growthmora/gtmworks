import './tokens.css';
import './shell.css';
import { i18n } from '@/lib/i18n.mjs';
import { SidebarPerson, SettingsGear } from './sidebar-foot';
import Link from '@/lib/link';
import { QueueAway } from './conversation/queue-away';
import { sidebarSections } from '@/lib/sidebar.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { LooksProvider } from '@/lib/agent-looks-client';
import { changeAgentLook, resetAgentLook } from './agent-look-actions';
import { readAgentSeers, setAgentVisible } from './agent-visibility-actions';
import { AgentSeersProvider } from './agent-seers-client';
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
import { Frame, OnlyAt, PhoneTopContext, WindowOnly } from './frame';
import { ShellRail, ShellTabBar } from './shell-rail';
import { ShellTop } from './shell-top';
import { LeadDock } from './lead-dock';
import { PauseLine } from './pause-line';
import { AgentFace } from '@/components/agent-face';
import { AppsSheetProvider } from './apps-sheet';
import UpdateReady from './update-ready';
import PageOpen from './page-open';
import { PageKeys } from './page-keys';
import { PagePlace } from './page-place';
import type { ReactNode } from 'react';
import type { FrameScreen } from '@/app/c/[slug]/frame-read';
import { ShellPlace } from './shell-place';
import { CompanyHere } from './company-here';
import { SidebarEntry } from './sidebar-entry';
import { addonCatalogue, catalogueAddon } from '@/lib/addons.mjs';
import { SidebarAddon } from './sidebar-addons';
import { InboxPanel, PlacePanel } from './inbox';
import { SidebarSections, SidebarViewProvider } from './sidebar-view';
import { ConversationLabelsProvider } from './conversation-labels';
import { ScreenNotesMenuButton, ScreenNotesMount } from './screen-notes';

// The frame every screen sits in (design-reference: #sidebar), drawn once by the Company's layout (#789): moving between
// its pages draws only the page, and the sidebar stays as it is, read once; its poll (app/sidebar-live) keeps the counts,
// the chats and the Agents' faces fresh. From the top: the Company, search and a new chat with Lead; the entries; the
// Agents with Lead first; this person's recent chats and cards; More (#3418); Connect apps, which opens the apps as a sheet
// over the page (#201); the person row, which opens Your profile, and the gear, which opens Settings (#3418). The install
// owner also sees the updates item above Connect apps when there is something to say of gtmworks's updates (#442, #917,
// #3409).
// Which entry, Agent and Conversation are open follows the page shown under it (app/shell-place). It reads nothing: all it is
// drawn from is the frame's read (app/c/[slug]/frame-read.ts), so the server and the Device app draw the same one (#5783).
// `person` is the signed-in person the read was made for. Who can write a chat gets "N" for a
// new one (app/new-chat-key); only the Owner gets "New agent", the + of the Agents' head (#1012, #4436).
export default function Shell({frame:{company,companies,name:personName,role:memberRole,canWrite,installOwner,people,agents,states,chats,looks,team,addons:{on:addonsOn,at:addonsReadAt},view:sidebarViewRead,pauses,waiting,done,planBoard,readyRoles,version,kept},person:personId,children}:{frame:FrameScreen,person:string,children:ReactNode}) { const {t}=i18n();
 const {slug,id}=company;
 const owner=roleAtLeast(memberRole,'owner'), writer=owner||canWrite;
 const role=memberRole?t(memberRole):'';
 const approvalCount=waiting??undefined, doneDrawn=done??undefined;
 // What the sidebar already knows of the open page's Agent (app/shell-place): Lead's chat at /chat, and the Agent of each
 // listed Conversation.
 const lead=(agents.find(agent=>agent.is_default)??agents[0])?.id;
 const chatAgents=Object.fromEntries((chats||[]).flatMap(chat=>chat.agent?[[chat.id,chat.agent]]:[]));
 // The context panel (#3701; design-reference-layout: the Chats panel): its head, the place's name and a new chat, then the
 // sections in the reader's own order (#3426). The rail, the top bar and the phone's tab bar hold what the sidebar's top,
 // entries and foot held (inventory FEATURES §1); on a phone the drawer adds the rail's places and the person.
 const chatsPanel=<>
  <div className="ctx-head"><h2 className="ctx-title">{t('chats')}</h2>{/* A Viewer cannot write in a chat, so none is offered them (#4185). */}
   {writer&&<div className="sb-icons"><Link className="circle-btn" href={`/c/${slug}/chat`} aria-label={t('newChat')} title={t('newChat')}><ShellIcon name="compose"/></Link></div>}</div>
  <nav className="sb-scroll nav" aria-label={t('chats')}>
   {/* The sections below come in the reader's own order, each shown or hidden as they chose (#3426, app/sidebar-view). */}
   <SidebarSections parts={{
    // Each Add-on's entry, while it is on: as read here, or as the Add-ons page reads it back after a change (#3141). Every
    // entry of the catalogue is drawn, an Add-on that is off too, so it can show at once where this sidebar is not drawn again.
    addons:<div className="sb-nav sb-addons">{addonCatalogue.map(addon=><SidebarAddon key={addon.key} company={id} addon={addon.key} on={addonsOn.includes(addon.key)} drawn={addonsReadAt}><div className="sb-row">
     <SidebarEntry className="sb-item" href={`/c/${slug}/${addon.path}`} entry={addon.path}><ShellIcon name={addon.icon}/><span className="od-fill">{t(addon.name)}</span></SidebarEntry>
    </div></SidebarAddon>)}</div>,
    agents:<SidebarChats slug={slug} company={id} agents={agents.map(agent=>({id:agent.id,name:agent.name,is_default:agent.is_default,fresh:agent.fresh}))} owner={owner} writer={writer} team={team??{}} chats={chats} person={personId}/>,
    // Projects (#1497): the Engine's own projects of the Agents this person writes to; drawn only where the Company's
    // Conversations run on the Engine's socket.
    projects:writer?<SidebarProjects slug={slug} chats={chats} person={personId}/>:null,
    conversations:<SidebarRegion className="sb-sec" id="sb-recent" aria-label={t('recentChats')}>
     <RecentChats slug={slug} company={id} person={personId} chats={chats} admin={owner} writer={writer} people={people}/>
     {/* design-reference-card: "All conversations", under the recent chats (#673; design-reference-layout: the panel's last row). */}
     <SidebarEntry className="sb-item sb-all" href={`/c/${slug}/conversations`} entry="all-conversations"><ShellIcon name="archive"/><span className="od-fill">{t('allConversations')}</span><ShellIcon name="chevron"/></SidebarEntry>
    </SidebarRegion>,
   }} working={['conversations','addons']}/>
  </nav>
 </>;
 // Inbox has its own panel (#3706): Waiting on you, Mentions and Board updates, the person's own.
 // What a person hears of their Tasks stands beside both panels, so every page has it (#4908), and so do the counts of
 // their chats, which the browser's tab and a phone's menu button say (#5463).
 const sidebar=<><QueueAway person={personId}/><TaskNews slug={slug} company={id} person={personId}/><ChatCounts company={id} person={personId} chats={chats}/><PlacePanel inbox={<InboxPanel slug={slug} company={id} plan={addonsOn.includes('plan-board')&&planBoard} drawnCount={approvalCount} drawnDone={doneDrawn}/>}>{chatsPanel}</PlacePanel></>;
 const leadAgent=agents.find(agent=>agent.is_default)??agents[0];
 const viewer=!writer;
 const leadFace=leadAgent?<AgentFace agent={leadAgent.id} size={18}/>:null;
 const update=<OnlyAt narrow={false}><UpdateReady person={personId} installOwner={installOwner} rail/></OnlyAt>;
 // Work opens the Plan board while the Company has it on, else the Kanban board, as /work sends it on (#3701).
 const work=addonsOn.includes('plan-board')&&planBoard?catalogueAddon('plan-board')?.path??'plan':'work/kanban';
 const rail=<ShellRail slug={slug} company={id} companies={companies} lead={lead} role={memberRole} count={approvalCount} person={{id:personId,name:personName,role}} installOwner={installOwner} update={update} work={work}/>;
 const tabbar=<ShellTabBar slug={slug} company={id} lead={lead} role={memberRole} count={approvalCount} work={work}/>;
 const top=<ShellTop slug={slug} lead={leadAgent?.name} viewer={viewer} face={leadFace} bell={work==='work/kanban'?undefined:work} alertsOf={owner?id:undefined} mentionsOf={id}/>;
 const dock=leadAgent?<LeadDock slug={slug} lead={leadAgent.id} name={leadAgent.name} viewer={viewer} face={<AgentFace agent={leadAgent.id} size={24}/>}/>:null;
 // On a phone the drawer opens with the Company and the rail's places, and ends with the person and Settings (#3418).
 const drawerTop=<div className="drawer-top"><div className="ws"><Switcher companies={companies} slug={slug}/></div></div>;
 const drawerFoot=<><OnlyAt narrow><div className="drawer-update"><UpdateReady person={personId} installOwner={installOwner}/></div></OnlyAt>
  <div className="sb-foot sidebar-bottom drawer-foot"><SidebarPerson slug={slug} person={personId} name={personName} role={role}/><ScreenNotesMenuButton/><SettingsGear slug={slug}/></div></>;
 // First run's one question (#9): while the Company has no answer, its Owner is asked before anything else, over an
 // inert workspace.
 const asking=owner&&company.work_mode===null;
 const mark=<svg className="ws__mark" viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect width="32" height="32" rx="9" fill="var(--gw-accent)"/><path d="M21.5 11.5a7 7 0 1 0 1 7.5h-6.5" fill="none" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/></svg>;
 const main=agents.find(agent=>agent.is_default);
 const question=asking?<FirstRunChoice slug={slug} company={id} person={personId} personName={personName} lead={main?{id:main.id,name:main.name}:null} mark={mark} brand={<>gtm<span>works</span></>} finish={chooseWorkMode}/>:null;
 // The one search box (#1476): Ctrl K or the sidebar's search button, over any page of the Company; what it offers is
 // the reader's Role's (lib/command-search.mjs).
 const search=<CommandSearch slug={slug} company={id} person={personId} role={memberRole} writer={writer} installOwner={installOwner} agents={agents.map(agent=>({id:agent.id,name:agent.name,main:!!agent.is_default}))} roles={readyRoles??undefined} plan={work!=='work/kanban'} conversations={searchBoxConversations} messages={searchBoxMessages} people={searchBoxPeople}/>;
 // What a menu's "Hand to an Agent" opens (#5150), over any page, for a person whose Role runs commands and who sees an Agent.
 const hand=writer&&agents.length?<HandOver slug={slug} company={id} agents={agents.map(agent=>({id:agent.id,name:agent.name,main:!!agent.is_default}))}/>:null;
 // An update's progress is in the updates window the sidebar item opens (#3409): nothing of it sits on the page.
 const strip=agents.length?<AgentStrip slug={slug} owner={owner} writer={writer} team={team??{}} agents={agents.map(({id,name,is_default})=>({id,name,is_default}))}/>:null;
 const notes=<ScreenNotesMount slug={slug} company={id} person={personId} admin={owner} agent={leadAgent?.id??null} version={version}/>;
 // A failed read of the Add-ons hides no Plan board's tab (#5171).
 const tabs=<ChatTabs slug={slug} company={id} person={personId} agents={agents.map(({id,name,is_default})=>({id,name,is_default}))} lead={lead} chats={chats} team={team??{}} writer={writer} plan={work!=='work/kanban'||addonsReadAt===null&&planBoard} hadTabs={kept.tabs}/>;
 // The keys that start a chat and a Task are heard in the page the person is in, one beside another too (#5172).
 const keys=writer?<><NewChatKey href={`/c/${slug}/chat`}/><NewTaskKey slug={slug}/></>:null;
 const beside={slug,company:id,person:personId,lead};
 const framedPage=<>{keys}<PageKeys/><PagePlace/><Frame beside={beside} agentStrip={strip} rail={rail} top={top} tabbar={tabbar} tabs={tabs} standing={<PauseLine company={id} may={roleAtLeast(memberRole,'manager')}/>} dock={dock} drawerTop={drawerTop} drawerFoot={drawerFoot} kept={kept} sidebar={sidebar}><WindowOnly>{notes}</WindowOnly>{children}</Frame>{hand}<WindowOnly>{search}<PageOpen/></WindowOnly></>;
 const phoneTop={lead:leadAgent?.name,viewer,face:leadAgent?<AgentFace agent={leadAgent.id} size={22}/>:null,slug,bell:work==='work/kanban'?undefined:work,alertsOf:owner?id:undefined,mentionsOf:id};
 // A writer's projects are read once for the sidebar, the open Conversation's head and the idea (app/projects.tsx).
 const viewed=<SidebarViewProvider company={id} person={personId} initial={sidebarViewRead} agents={agents.map(agent=>({id:agent.id,name:agent.name}))} drawn={writer?sidebarSections:sidebarSections.filter(section=>section!=='projects')} admin={owner}><PhoneTopContext value={phoneTop}>{framedPage}</PhoneTopContext></SidebarViewProvider>;
 // Around a Viewer's page too, switched off, so a page drawn again for a changed Role keeps its place in the tree (#4468).
 const framed=<ProjectsProvider company={id} slug={slug} person={personId} on={writer} chats={chats}>{viewed}</ProjectsProvider>;
 // The apps sheet sits around the whole frame, so the sidebar and every composer's "+" open it (#202).
 const labels=<ConversationLabelsProvider company={id} person={personId}>{framed}</ConversationLabelsProvider>;
 const withApps=<AppsSheetProvider company={id} slug={slug} person={personId} owner={owner}>{labels}</AppsSheetProvider>;
 const shown=<FirstRunGate question={question}>{withApps}</FirstRunGate>;
 // The composer's "+" menu calls the Agents this Member sees, as the sidebar lists them (#153); the "@" list offers the
 // same Agents with the line under each name and their state (#154; design-reference: mentionMenu).
 const callable=agents.map(({id,connection_id,name})=>({id,connection_id,name,status:states[id]??'idle'}));
 // Its Connect apps and Model (#158) read the Company and whether this reader is its Owner.
 const place={company:id,owner,person:personId,conversations:searchBoxConversations};
 // The workspace (data-workspace, which a browser test reads as the page hydrated) is drawn here, around the Shell's own tree. No
 // host element is drawn around a component that waits for a read: Next sends that component's tree as a row of its own, and
 // a load that is slow then makes React draw the element again and fail with #418 (#2392). The layout waits for the read.
 // A person in more than one Company is told which they are in (#5463).
 return <div className="contents" data-workspace><CompanyHere name={companies.length>1?company.name:null}><ShellPlace lead={lead} chatAgents={chatAgents}><LooksProvider looks={looks} change={owner?{company:id,slug,save:changeAgentLook,reset:resetAgentLook}:null}><CallableAgentsProvider agents={callable}><ComposerPlaceProvider place={place}><AgentSeersProvider place={{company:id,reader:personId,read:readAgentSeers,save:setAgentVisible}}><SidebarLive company={id} person={personId} agents={agents.map(agent=>agent.id)} role={memberRole} states={states} pauses={pauses}>{shown}</SidebarLive></AgentSeersProvider></ComposerPlaceProvider></CallableAgentsProvider></LooksProvider></ShellPlace></CompanyHere></div>;
}
