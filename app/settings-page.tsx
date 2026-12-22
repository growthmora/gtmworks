import './tokens.css';
import './shell.css';
import './settings.css';
import type { ReactNode } from 'react';
import Link from '@/lib/link';
import { i18n } from '@/lib/i18n.mjs';
import { supabase } from '@/lib/supabase';
import { AgentFace } from '@/components/agent-face';
import { agentFaceStates, faceStateWords, type AgentFaceState } from '@/lib/agent-face-states';
import { renderOf } from '@/lib/open-turns-read.mjs';
import { headers } from 'next/headers';
import { pickSection, refusedSection, pageReadAt, settingsHref, agentsMainFirst, agentTab, agentTabFocus, type SettingsSection, type AgentTab } from '@/lib/settings-sections.mjs';
import { SettingsChrome } from './settings-page-chrome';
import Page from './page-frame';
import { Head, Label, ReadOnlyNote } from './settings-page-parts';
import { readOnlyNote } from '@/lib/settings-read-only.mjs';
import { BackLink, FocusReturn, SettingsBack } from './settings-page-frame';
import { ShellIcon } from '@/components/shell-icon';
import { voicePreferencesRead } from '@/lib/voice-preferences.mjs';
import { OwnVoice, InviteLink, PendingInviteLinks, AddMember, SettingsTeamTable } from './settings-page-client';
import { CompanyName } from './settings-company-name';
import { CompanyProfile, type CompanyDetails } from './settings-company-profile';
import { CompanyArchive } from './settings-company-archive';
import { LeaveCompany } from './settings-leave-company';
import { EndedInvitations, type TeamEndedInvitation } from './team-table';
import { MembersList } from './settings-members-list';
import { AgentsList } from './settings-agents-list';
import { MemberChangeLog, type MemberAudit } from './member-change-log';
import { SettingsIcon } from './settings-icons';
import PasswordSettings from './password-settings';
import { readProviderNames } from '@/lib/provider-names.mjs';
import { readProviderOrder } from '@/lib/provider-order.mjs';
import { MemberNote, AgentSaveBar, VoiceSettings, ToolKeys, ModelsParts, EngineCapabilities, EngineOps } from './settings-lazy';
import { SandboxNote, UsagePart, LearningPart, SkillPagePart, RoutinesPart } from './settings-section-parts';
import { AgentMemoryPart } from './agent-details-parts';
import { AgentMissingMeta, AgentMissingNote } from './agent-missing';
import { DrawnParts, PartsReader } from './settings-part-read';
import { keptForPage } from '@/lib/settings-kept-section.mjs';
import { MadeLine, OpenedMark } from './agent-made';
import { AgentSettingsGroups, TalkTip, talkText } from './agent-settings-groups';
import { madeColumns, madeOf } from '@/lib/agent-made';
import { isNewFor } from '@/lib/sidebar.mjs';
import { AgentAboutLine, AgentAboutPrefix } from './agent-about-text';
import { roleAtLeast, roleDescription, orderMembers } from '@/lib/member-roles.mjs';
import AppsSection from './settings-apps';
import { CompanyKnowledge, readKnowledgeStored } from './company-knowledge';
import { BusinessLines } from './settings-business-lines';
import { AgentTabs } from './settings-agent-tabs';
import { AdvancedSettingsPart } from './settings-agent-advanced';
import { BackupSection } from './settings-backup';
import { AddonsSection } from './settings-addons';
import { addonsBySource, type AddonRow } from '@/lib/addons.mjs';
import { planBoardRuns } from '@/lib/plan-board-gate.mjs';
import { AboutSection } from './settings-about';
import { shippedWhatsNew } from '@/lib/whats-new.mjs';
import { addablePeople } from '@/lib/addable-people.mjs';
import { markSettingsOpen } from '@/lib/settings-open-timing';
import { readStoredLearning } from '@/lib/company-learning.mjs';
import { readCompanyEffort } from '@/lib/company-effort.mjs';
import { effortDefault } from '@/lib/engine-effort.mjs';
import { counted } from '@/lib/i18n.mjs';
import { outsideAssistantGrants, outsideAssistantUses, companyOutsideAssistants } from '@/lib/outside-assistant.mjs';
import { AssistantsWithAccess, CompanyAssistants, type CompanyAssistant, type OutsideAssistant } from './settings-assistants';
import { ReadRegion } from './settled';
import { YourProfile } from './settings-profile';
import { DensityChoice, PlanBoardChoices, LeaveAccount, BehaviourChoices, type OwnChoices } from './settings-account-parts';
import { PersonFace } from './person-face';
import { photoHref } from '@/lib/person-profile.mjs';
import { engineOf } from '@/lib/company-engine.mjs';
import { companyProfile } from '@/lib/agent-toolsets.mjs';

type Agent={id:string,connection_id:string,name:string,is_default:boolean,created_at:string|null,requested_by:string|null,requester_opened_at:string|null,requester:unknown};
type Member={person_id:string,role:string,people:{name:string|null}|null,last_active_at?:string|null,boards?:number|null};
type InviteLink={id:string,label:string,role:string,made_by_name:string|null,ends_at:string,agents:string[]};
type JoinedInviteLink={link:string,label:string,role:string,person_name:string,used_at:string};
type T=import('@/lib/i18n.mjs').I18n['t'];
// The main Agent, whose page the capability list opens; every Member sees it.
const mainOf=(agents:Agent[])=>{ const main=agents.find(agent=>agent.is_default); return main?{id:main.id,name:main.name}:null; };

// Settings (#26, #3812; design-reference-layout: app/settings.js, a page of the frame). It is route-backed:
// /c/<slug>/settings opens it on the person's first section and ?section=…&agent=… opens any other state, so the rail,
// the account menu, links and tests all reach the same page. Data is read with the signed-in person's session (RLS);
// every change goes through an existing server action or route that checks the role again.
export default async function SettingsPage({slug,company,userId,role,installOwner,personName,workMode,query}:{slug:string,company:{id:string,name:string},userId:string,role:string,installOwner:boolean,personName:string,workMode?:string|null,query:{section?:string,agent?:string,period?:string,message?:string,part?:string,app?:string,signin?:string,skill?:string,tab?:string,focus?:string,routine?:string}}) {
 const {t,locale}=i18n();
 const readAt=pageReadAt();
 const db=await supabase();
 // ?agent=<id> alone opens that Agent's page.
 const section=pickSection(query.section??(query.agent?'agents':undefined),role,installOwner);
 const owner=roleAtLeast(role,'owner'), canManage=roleAtLeast(role,'manager'), canWrite=roleAtLeast(role,'contributor');
 const needAgents=['members','agents','capabilities'].includes(section);
 // A read that fails leaves its part of Settings empty, and says so in the server's log.
 const failed=<T,>(what:string,fallback:T)=>(failure:unknown):T=>{ console.error(`Settings: ${what} not read:`,company.id,(failure as {message?:string})?.message||'unknown error'); return fallback; };
 // Every read this page awaits is the database's (ADR 0030), and none of them needs another's answer: they all start
 // here at once and the page waits for them together, so its first byte waits for its slowest read, never for the sum
 // of them (#1565: an Agent's page read seven in a row, and a busy server pushed it past half a second). The install
 // owner's flag is the reader's own read (lib/company-reader, #915, #917).
 const [agentRows,memberRows,memberCount,accessRows,ended,links,joinedLinks,auditRead,names,order,voiceRead,memberNote,faces,candidates,storedLearning,knowledge,addons,assistantGrants,assistantUses,companyAssistants,keptPage,ownProfile,planBoardOn,lastActive,boardCounts,companyDetails,ownChoices,defaultEffort,engineRead]=await Promise.all([
  needAgents?db.from('hermes_agents').select(`id,connection_id,name,is_default,${madeColumns}`).eq('company_id',company.id).order('name').then(({data})=>data||[]):[],
  section==='members'?db.from('members').select('person_id,role,people(name)').eq('company_id',company.id).is('removed_at',null).then(({data})=>data||[]):[],
  // The team's size, for the Company page's way of working line; the people themselves are on Members (#612).
  section==='company'&&workMode!=='alone'?db.from('members').select('person_id',{count:'exact',head:true}).eq('company_id',company.id).is('removed_at',null).then(({count})=>count??0):0,
  // Which Agents each Member sees (#15): every Member's switches, read by an Owner or a Manager.
  section==='members'&&canManage?db.from('member_agent_access').select('person_id,agent_id').eq('company_id',company.id).then(({data})=>data||[]):[],
  // Email invitations ended by the Invite link release (#953): listed as ended, never claimed, for an Administrator or a
  // Manager to read and make a link for that person instead.
  section==='members'&&canManage?db.from('member_invitations').select('id,email,role').eq('company_id',company.id).is('claimed_at',null).not('ended_at','is',null).order('created_at').then(({data})=>(data||[]) as TeamEndedInvitation[]):[],
  // Invite links still waiting for their Person (#951), read only for an Administrator: pending_invite_links checks that
  // Role again, and another Role asks for none.
  section==='members'&&owner?db.rpc('pending_invite_links',{c:company.id}).then(({data})=>(data||[]) as unknown as InviteLink[]):[],
  // The links this Administrator made that a Person has joined with (#3993): read for the Members table's live update,
  // to tell them who arrived without a reload. A failed read leaves none; the next poll asks again.
  section==='members'&&owner?db.rpc('invite_link_joins',{c:company.id}).then(({data})=>(data||[]) as unknown as JoinedInviteLink[]):[],
  // The Members' change log (#1351), newest first, for a Contributor and up in a Company with a team, as row-level security
  // allows (#3995). A read that fails is null, said as unread rather than as an empty history, and logged.
  section==='members'&&workMode!=='alone'&&canWrite?db.from('member_audit').select('id,actor_id,actor_name,person_id,person_name,action,created_at,before_data,after_data').eq('company_id',company.id).order('created_at',{ascending:false}).then(read=>read):null,
  // Settings → Models draws what gtmworks stores here and reads each part the Engine backs from the browser (#791, ADR
  // 0030; app/settings-models-parts.tsx): the sign-ins, the model choices, the keys, each Provider's models and speech.
  section==='models'?readProviderNames(db,company.id):{},
  // The Owner's order of the Providers and which are switched off (#619), read for every Member; null when unread.
  section==='models'?readProviderOrder(db,company.id):null,
  // Every part the Engine backs (usage, learning, Routines, the work sandbox, an Agent's About, Skills, How it works,
  // voice, permissions, model and memory, the apps, the models) is read by the browser after the page is drawn (#898,
  // ADR 0030: app/settings-section-parts.tsx, app/settings-agent-parts.tsx): no Settings page waits on the Engine.
  // A Member's own voice preferences (#1481): their own row's three overrides, none until they choose.
  // A read that fails draws no choices: a save sends all three, so one made over values never read would clear the others.
  section==='your-voice'?db.from('people').select('voice_longest_recording,voice_turn_end,voice_thinking_sound').eq('id',userId).maybeSingle().then(read=>read):null,
  // The person's own note for the Agents in this Company (RLS: nobody else reads it).
  section==='account'?db.from('member_notes').select('note').eq('company_id',company.id).eq('person_id',userId).maybeSingle().then(({data})=>data?.note||''):'',
  // Each Agent's state for this reader, read in one call as the sidebar reads it (#699).
  section==='agents'?headers().then(given=>agentFaceStates(db,company.id,undefined,renderOf(given))):null,
  // The People an Administrator may add from another Company they administer (#952), for the Team table's add section.
  section==='members'&&owner?addablePeople(db,company.id).catch(failed('people from other Companies',[])):[],
  // What the database holds of Learning (#28): its Agents, drawn before the Engine's learned Skills arrive (#898). A read that fails leaves the section's own unread lines.
  section==='learning'?readStoredLearning(db,{company:company.id}).catch(()=>({state:'failed' as const,agents:null})):null,
  // Company knowledge's chosen part as gtmworks stores it: its last edit and the Agents that read it (#27).
  section==='knowledge'?readKnowledgeStored(db,company.id,query.part):null,
  // The Add-ons page (#1367): the catalogue as the database reads it for this Company, an Administrator's alone.
  section==='addons'&&owner?db.rpc('company_addons',{c:company.id}).then(({data,error})=>error||!Array.isArray(data)?null:data as AddonRow[]):null,
  // The person's Outside assistants (#2134, ADR 0051): the grants from Supabase Auth, and when each last acted from
  // gtmworks's own row. A failed read draws the section as unread, never as "none".
  section==='account'?outsideAssistantGrants(db):null,
  section==='account'?outsideAssistantUses(db,userId):null,
  // The Members' Outside assistants (#2140, ADR 0051): read by an Administrator alone through a function that checks
  // that Role again. A failed read draws the panel as unread, never as "none".
  section==='members'&&owner?companyOutsideAssistants(db,company.id):null,
  // What the web process kept of this section's parts for this reader (#2477): drawn with the page, never fetched after it.
  keptForPage(db,{company:company.id,person:userId,role,section}),
  // The person's own name, username, bio and photo (#3418), their own row alone. A read that fails draws the section as
  // unread, never as an empty name a save would then send.
  section==='profile'?db.from('people').select('name,username,bio,photo').eq('id',userId).maybeSingle().then(({data,error})=>error||!data?null:{person:userId,name:String(data.name||''),username:data.username as string|null,bio:data.bio as string|null,photo:photoHref(userId,data.photo as string|null)}):null,
  // Whether this Company has the Plan board on (#3418), for Your account's Plan board part; a read that fails leaves the part out.
  section==='account'&&planBoardRuns()?db.rpc('addons_on',{c:company.id}).then(({data,error})=>!error&&Array.isArray(data)&&data.includes('plan-board')):false,
  // When each Member was last active (#3704, public.member_activity): a read that fails leaves the times unknown ("not yet").
  section==='members'&&workMode!=='alone'?db.rpc('company_last_active',{c:company.id}).then(({data,error})=>error||!Array.isArray(data)?new Map<string,string>():new Map((data as {person_id:string,last_active_at:string}[]).map(row=>[row.person_id,row.last_active_at]))):new Map<string,string>(),
  // How many Plan boards each Member is on (#3704): the Add-on's own table, read through public.company_board_counts, and only while the
  // Plan board is on for this Company; null draws no count at all, as a Company with no Plan board has no board to count.
  section==='members'&&workMode!=='alone'&&planBoardRuns()?db.rpc('addons_on',{c:company.id}).then(async({data,error})=>{
   if(error||!Array.isArray(data)||!data.includes('plan-board')) return null;
   const counted=await db.rpc('company_board_counts',{c:company.id});
   return counted.error||!Array.isArray(counted.data)?null:new Map((counted.data as {person_id:string,boards:number}[]).map(row=>[row.person_id,row.boards]));
  }):null,
  // The Company's short name, website, description, logo and AI switch (#3704); a read that fails draws the part as unread.
  section==='company'?db.from('companies').select('short_name,website,description,logo,ai_enabled').eq('id',company.id).maybeSingle().then(({data,error})=>error||!data?null:{shortName:(data.short_name as string|null)??'',website:(data.website as string|null)??'',description:(data.description as string|null)??'',logo:data.logo?`/api/company-logo?company=${company.id}&v=${encodeURIComponent(String(data.logo).split('/').pop()??'')}`:null,ai:data.ai_enabled!==false}):null,
  // The person's own Reduce motion and Show suggested actions (#3704); a read that fails draws the part as unread.
  section==='account'?db.from('people').select('reduce_motion,show_suggestions').eq('id',userId).maybeSingle().then(({data,error})=>error||!data?null:{reduceMotion:data.reduce_motion===true,showSuggestions:data.show_suggestions!==false}):null,
  // The Company's default thinking level for a new Agent (#3986), kept on its own row; a read that fails still shows the reference's Medium.
  section==='models'?readCompanyEffort(db,company.id).then(level=>level??effortDefault):effortDefault,
  // The Engine's API address for Settings › Apps' Editors and the API, read only for that section (#3707).
  section==='apps'?engineOf(company.id).catch(()=>null):null,
 ]);
 const agents:Agent[]=agentsMainFirst(agentRows);
 const members:Member[]=orderMembers(memberRows as unknown as Member[]).map(member=>({...member,last_active_at:lastActive.get(member.person_id)??null,boards:boardCounts?boardCounts.get(member.person_id)??0:null}));
 const allowed=new Set(accessRows.map(row=>`${row.person_id}:${row.agent_id}`));
 if(auditRead?.error) console.error('Settings: the Members\' change log not read:',company.id,auditRead.error.message||'unknown error');
 const audit:MemberAudit[]|null=auditRead?(auditRead.error?null:(auditRead.data||[]) as MemberAudit[]):[];
 const ownVoice=voiceRead?voicePreferencesRead(voiceRead):null;
 // The account page's Outside assistants (#2134, ADR 0051): a failed grants read leaves the section unread; a failed
 // last-use read still lists the grants, so Revoke stays available, and says the last use is unknown.
 const assistants:OutsideAssistant[]|null=assistantGrants===null?null:assistantGrants.map(grant=>({id:grant.client.id,name:grant.client.name,granted_at:grant.granted_at,last_used_at:assistantUses?.get(grant.client.id)||null}));
 const assistantsUsesUnread=assistantGrants!==null&&assistantUses===null;
 const agent=section==='agents'&&query.agent?agents.find(item=>item.id===query.agent):undefined;
 const tab:AgentTab=agentTab(query.tab,owner);
 const stateOf=faces?faces.of:()=>({state:'idle' as const});
 markSettingsOpen('reads',section);
 const roleNames:Record<string,string>={owner:t('owner'),manager:t('manager'),contributor:t('contributor'),viewer:t('viewer')};
 // The note names who changes the section (#3404): Administrators and Managers, or Administrators alone.
 const roKey=readOnlyNote(section);
 const ro=!canManage&&<ReadOnlyNote text={t(roKey)}/>;
 // A section asked for that this person may not open (a Viewer sent to Apps from Numbers, #3402) is named above the one
 // opened, never swapped for it silently.
 const refused=refusedSection(query.section,role,installOwner);
 const refusedNote=refused&&<p className="ro-note" role="status" id="sov-refused"><SettingsIcon name="shield"/><span>{t('settingsSectionNotYours',t(refused))}</span></p>;
 // A learned Skill's page (#181) at ?agent=…&skill=…; one this person has no page for opens Learning once read.
 const skillAsked=!!(query.agent&&query.skill);
 const page=section==='company'?<CompanySection t={t} company={company} solo={workMode==='alone'} count={memberCount} owner={owner} ro={ro} readAt={readAt} details={companyDetails}/>
  :section==='members'?<MembersSection t={t} company={company} solo={workMode==='alone'} members={members} ended={ended} links={links} joined={joinedLinks} agents={agents} allowed={allowed} candidates={candidates} audit={audit} userId={userId} owner={owner} canManage={canManage} canWrite={canWrite} ro={ro} assistants={companyAssistants as CompanyAssistant[]|null}/>
  :section==='agents'?(agent?<AgentPage t={t} slug={slug} company={company.id} userId={userId} personName={personName} agent={agent} tab={tab} status={stateOf(agent.id).state} readAt={readAt} owner={owner} canManage={canManage} canWrite={canWrite} learning={canWrite}/>:<AgentsSection t={t} slug={slug} company={company.id} agents={agents} stateOf={agent=>stateOf(agent).state} readAt={readAt} canManage={canManage} canWrite={canWrite} owner={owner}/>)
  :section==='apps'?<AppsSection slug={slug} company={company.id} owner={owner} app={query.app} failed={query.signin==='failed'} engineApi={engineRead?`${engineRead.address.replace(/\/$/,'')}/p/${companyProfile(company.id)}/v1`:null}/>
  // Voice is the Owner's and the Managers' (#863): pickSection opens it for no other Role, and only the Owner changes it.
  :section==='voice'&&canManage?<><Head title={t('settingsVoicePage')} info={t('settingsVoicePageSub')}/><VoiceSettings company={company.id} slug={slug} owner={owner}/></>
  :section==='capabilities'?<><Head title={t('settingsCapabilities')} info={t('settingsCapabilitiesSub')}/><EngineCapabilities slug={slug} role={role} installOwner={installOwner} main={mainOf(agents)}/></>
  :section==='hermes'&&owner&&installOwner?<><Head title={t('settingsEngineDashboard')} info={t('settingsEngineDashboardSub')}/><EngineOps slug={slug} company={company.id}/></>
  :section==='usage'?<UsagePart slug={slug} company={company.id} period={query.period==='90'?90:query.period==='30'?30:7} asked={readAt}/>
  :section==='learning'?(skillAsked?<SkillPagePart slug={slug} company={company.id} agent={query.agent!} skill={query.skill!} canManage={canManage} stored={storedLearning} asked={readAt}/>:<LearningPart slug={slug} company={company.id} canManage={canManage} stored={storedLearning} asked={readAt} readOnly={roKey}/>)
  :section==='profile'?<><Head title={t('settingsProfile')} info={t('settingsProfileSub')}/>{ownProfile?<YourProfile profile={ownProfile}/>:<div className="panel-card"><p className="panel-empty" role="alert">{t('profileUnread')}</p></div>}</>
  :section==='account'?<AccountSection t={t} slug={slug} userId={userId} choices={ownChoices} planBoard={planBoardOn} personName={personName} role={role} roleName={roleNames[role]||''} companyName={company.name} company={company.id} memberNote={memberNote} assistants={assistants} assistantsUsesUnread={assistantsUsesUnread} canWrite={canWrite}/>
  :section==='your-voice'&&canWrite?<><Head title={t('settingsYourVoice')} info={t('settingsYourVoiceSub')}/>{ownVoice?<OwnVoice preferences={ownVoice} asked={readAt}/>:<div className="panel-card"><p className="panel-empty" role="alert">{t('yourVoiceUnread')}</p></div>}</>
  :section==='routines'?<>{ro}<RoutinesPart company={company.id} canManage={canManage} asked={readAt} agent={query.agent} routine={query.routine}/></>
  :section==='knowledge'?<><Head title={t('settingsKnowledge')} info={t('settingsKnowledgeSub')}/>{ro}<CompanyKnowledge slug={slug} company={company.id} canManage={canManage} person={userId} stored={knowledge!} asked={readAt}/></>
  // The Business lines (#1157) are every Role's to read and an Administrator's alone to add; the lines are the Engine's,
  // read by the browser after the page is drawn (ADR 0030).
  :section==='lines'?<><Head title={t('settingsLines')} info={t('settingsLinesSub')}/><BusinessLines company={company.id} owner={owner} asked={readAt}/></>
  // The tools' keys are an Administrator's alone (#1132): pickSection opens them for no other Role.
  :section==='tools'&&owner?<><Head title={t('settingsToolKeys')} info={t('settingsToolKeysSub')}/><ToolKeys company={company.id} asked={readAt}/></>
  // Backup is the install owner's alone (#33, #917): pickSection never opens it for anyone else, and the server renders it
  // only here.
  // The Add-ons are an Administrator's alone (#1367): pickSection opens them for no other Role.
  :section==='addons'&&owner?<><Head title={t('settingsAddons')} info={t('settingsAddonsSub')}/><AddonsSection company={company.id} companyName={company.name} initial={addons} available={planBoardRuns()} bySource={addonsBySource(process.env.GTMWORKS_VERSION)}/></>
  :section==='backup'&&installOwner?<BackupSection t={t}/>
  // About (#616) is every Role's: the version this image was built as, and the notes and licenses it ships.
  :section==='about'?<AboutSection t={t} locale={locale} version={process.env.GTMWORKS_VERSION} entries={shippedWhatsNew()}/>
  :<SoonSection t={t} section={section} ro={ro} models={<ModelsParts company={company.id} companyName={company.name} owner={owner} names={names} order={order} defaultEffort={defaultEffort} asked={readAt}/>}/>;
 // Nothing is left to wait for: the page's first bytes leave next.
 markSettingsOpen('firstByte');
 // The page's head is the frame's (#3812): its gear and title, and Read only where the reader may only look. On a phone the bare
 // address is the list of sections, and any section or Agent has its own address (#3950).
 const list=!query.section&&!query.agent;
 const readOnly=!canManage?<span className="badge sov-ro"><SettingsIcon name="eye"/>{t('settingsReadOnly')}</span>:undefined;
 return <Page title={t('settings')} heading={<><ShellIcon name="gear"/><div className="heading m-0 min-w-0"><h1 className="page-title">{t('settings')}</h1></div></>} actions={readOnly} back={<SettingsBack slug={slug} section={section} list={list}/>}><SettingsChrome t={t} slug={slug} role={role} installOwner={installOwner} section={section} list={list} initialFocus={section==='learning'&&skillAsked?'sov-skill-back':agent?agentTabFocus(tab):undefined}><PartsReader person={userId}/><DrawnParts kept={keptPage}>{refusedNote}{page}</DrawnParts></SettingsChrome></Page>;
}

function CompanySection({t,company,solo,count,owner,ro,readAt,details}:{t:T,company:{id:string,name:string},solo:boolean,count:number,owner:boolean,ro:ReactNode,readAt:number,details:CompanyDetails|null}) {
 const name=<section className="dp-sec" aria-labelledby="co-h-name"><Label id="co-h-name">{t('settingsCompanyName')}</Label>
  <div className="panel-card set-card">{owner?<div className="set-field"><label className="set-label" htmlFor="co-name">{t('settingsCompanyNameHint')}</label>
   {/* Only the Owner renames the Company (#26); the server checks it again. Other Roles read the name. */}
   <CompanyName key={company.id} company={company.id} name={company.name}/></div>
   :<p className="ro-text"><bdi>{company.name}</bdi></p>}</div></section>;
 const mode=<section className="dp-sec" aria-labelledby="co-h-mode"><Label id="co-h-mode">{t('settingsMode')}</Label>
  <div className="panel-card"><div className="panel-row"><span className="panel-row__icon"><SettingsIcon name={solo?'user':'team'}/></span><span className="panel-row__text">
   <span className="panel-row__t">{solo?t('settingsModeAlone'):t(...counted('settingsModeTeam',count))}</span><span className="panel-row__d">{solo?t('settingsModeAloneD'):t('settingsModeTeamD')}</span></span></div></div></section>;
 // Every Agent gets one fixed set of tools (ADR 0018): what they are, and that publishing and spending still wait for a
 // person, is the section's read-only value, not help (#614).
 const tools=<section className="dp-sec" aria-labelledby="co-h-tools"><Label id="co-h-tools">{t('agentToolsTitle')}</Label>
  <div className="panel-card"><div className="panel-row"><span className="panel-row__icon"><SettingsIcon name="cpu"/></span><span className="panel-row__text"><span className="panel-row__t" id="co-tools">{t('agentToolsHint')}</span></span></div></div>
  {/* The Company's work sandbox not answering (#398), read by the browser from its own Engine (#898). */}
  <SandboxNote company={company.id} asked={readAt}/>
 </section>;
 // The Company's details and its AI switch (#3704): every Member reads them, only the Administrator changes them.
 const detailed=details?<CompanyProfile key={company.id} company={company.id} companyName={company.name} details={details} owner={owner}/>:<section className="dp-sec" aria-labelledby="co-h-details"><Label id="co-h-details">{t('companyDetails')}</Label><div className="panel-card"><p className="panel-empty" role="alert">{t('companyDetailsUnread')}</p></div></section>;
 return <><Head title={t('settingsCompany')} info={t('settingsCompanySub')}/>{ro}{name}{detailed}<CompanyArchive company={company.id} owner={owner} asked={readAt}/>{mode}{tools}</>;
}

// The Company's Members on their own page (#612): who is in the team, which Agents each one sees, and each one's Role and
// removal (#1351), for an Administrator or a Manager; the names and Roles for anyone else; the change log of the Members for
// a Contributor and up in a team (#3995); and, for a Company worked alone, the Owner's invitation to the first one.
function MembersSection({t,company,solo,members,ended,links,joined,agents,allowed,candidates,audit,userId,owner,canManage,canWrite,ro,assistants}:{t:T,company:{id:string,name:string},solo:boolean,members:Member[],ended:TeamEndedInvitation[],links:InviteLink[],joined:JoinedInviteLink[],agents:Agent[],allowed:Set<string>,candidates:{person_id:string,name:string,company:string}[],audit:MemberAudit[]|null,userId:string,owner:boolean,canManage:boolean,canWrite:boolean,ro:ReactNode,assistants:CompanyAssistant[]|null}) {
 const count=members.length;
 const table=<section className="dp-sec" aria-labelledby="co-h-mem"><Label id="co-h-mem" info={t('settingsTeamHint')}>{t('settingsMembersAgents')}</Label><div className="ta sov-ta">
  <SettingsTeamTable company={company.id} members={members} ended={ended} links={links} joined={joined} agents={agents} allowed={allowed} userId={userId} owner={owner} candidates={candidates}/>
 </div></section>;
 // Alone (#10): no members, no per-member Agents; the Owner makes the first Member's Invite link here, and the Company
 // becomes a team when that Person joins. A link made for that first Member waits here (#951), with its Cancel, until it
 // is used.
 const invite=owner&&<>
  {ended.length>0&&<section className="dp-sec" aria-labelledby="co-h-ended"><Label id="co-h-ended">{t('settingsInviteEnded')}</Label><EndedInvitations ended={ended}/></section>}
  {links.length>0&&<section className="dp-sec" aria-labelledby="co-h-links"><Label id="co-h-links">{t('inviteLinks')}</Label><PendingInviteLinks company={company.id} links={links} joined={joined}/></section>}
  <InviteLink company={company.id} agents={agents}/><AddMember company={company.id} candidates={candidates} agents={agents}/></>;
 const list=<section className="dp-sec" aria-labelledby="co-h-mem"><Label id="co-h-mem">{t('members')} <span className="muted num">{count}</span></Label>
  <MembersList members={members} userId={userId}/></section>;
 const names=Object.fromEntries(members.map(member=>[member.person_id,member.people?.name||t('member')]));
 const assistantsPanel=owner&&<CompanyAssistants company={company.id} assistants={assistants}/>;
 return <><Head title={t('members')}/>{ro}{solo?<>{invite}{assistantsPanel}</>:<>{canManage?table:list}{assistantsPanel}{canWrite&&<MemberChangeLog t={t} audit={audit} names={names}/>}<LeaveCompany company={company.id} companyName={company.name} lastAdministrator={members.filter(member=>roleAtLeast(member.role,'owner')).length<=1&&members.some(member=>member.person_id===userId&&roleAtLeast(member.role,'owner'))}/></>}</>;
}



function AgentsSection({t,slug,company,agents,stateOf,readAt,canManage,canWrite,owner}:{t:T,slug:string,company:string,agents:Agent[],stateOf:(agent:string)=>AgentFaceState,readAt:number,canManage:boolean,canWrite:boolean,owner:boolean}) {
 const main=agents.find(agent=>agent.is_default); const other=agents.find(agent=>!agent.is_default);
 // Only the Owner adds an Agent; any other Member tells them (#1012).
 const add=owner&&main?<Link className="btn btn--secondary btn--sm" href={`/c/${slug}/chat?new=agent`}><SettingsIcon name="chat"/><span>{t('settingsAskLead',main.name)}</span></Link>
  :owner&&<button type="button" className="btn btn--secondary btn--sm" aria-disabled="true" title={t('soon')}><SettingsIcon name="chat"/><span>{t('settingsAskAgent')}</span></button>;
 return <><Head title={t('agents')} info={<><span className="info__p">{t('settingsAgentsSub')}</span>{talkText(t('settingsTalkTip'))}</>} extra={add}/>
  {!canManage&&<p className="ro-note"><SettingsIcon name="shield"/><span>{t('settingsAgentsRO')}</span></p>}
  <TalkTip t={t} talk={canWrite&&other?{href:`/c/${slug}/chat/${other.id}`,name:other.name}:undefined}/>
  {/* The search, sort and filter of Settings' long lists (#3427): each row drawn here, found and ordered in the browser. */}
  <AgentsList empty={<p className="panel-empty">{t('noAgentsYet')}</p>} agents={agents.map(agent=>({id:agent.id,name:agent.name,main:agent.is_default,state:stateOf(agent.id),stateWords:t(faceStateWords[stateOf(agent.id)]),
   row:<Link className="panel-row sov-ag" id={`sov-ag-${agent.id}`} href={settingsHref(slug,'agents',{agent:agent.id})}>
   <AgentFace agent={agent.id} size={36} state={stateOf(agent.id)} dot/>
   <span className="panel-row__text"><span className="panel-row__t"><bdi>{agent.name}</bdi>{agent.is_default&&<> <span className="badge sov-badge">{t('mainAgent')}</span></>}</span>
    <AgentAboutLine agent={agent.id}/></span>
   <AgentMissingMeta company={company} agent={agent.id} asked={readAt}><span className="panel-row__meta">{t(faceStateWords[stateOf(agent.id)])}</span></AgentMissingMeta>
   <span className="panel-row__icon sov-chev"><SettingsIcon name="forward"/></span></Link>}))}/><FocusReturn/></>;
}

function AgentPage({t,slug,company,userId,personName,agent,tab,status,readAt,owner,canManage,canWrite,learning}:{t:T,slug:string,company:string,userId:string,personName:string,agent:Agent,tab:AgentTab,status:AgentFaceState,readAt:number,owner:boolean,canManage:boolean,canWrite:boolean,learning:boolean}) {
 const isMain=agent.is_default; const made=madeOf(agent,userId);
 // What the Agent's own Engine profile keeps (About, How it works, its model and thinking level, its voice,
 // standing permissions and Skills, and its memory) is read by the browser, each part on its own, after the page is drawn
 // from what gtmworks stores (#898, ADR 0030: app/settings-agent-parts.tsx). Each part decides once read whether this
 // reader may change it, as the page did: About, Skills and voice are the Owner's and the Managers' on the
 // Agent's own profile; How it works, the model and the thinking level are the Owner's.
 return <>
  {isNewFor(agent,userId)&&<OpenedMark company={company} agent={agent.id}/>}
  <BackLink className="link-btn sov-back" id="sov-back" slug={slug} agent={agent.id}><SettingsIcon name="back"/><span>{t('settingsAllAgents')}</span></BackLink>
  <div className="sov-agent-id"><AgentFace agent={agent.id} size={48} state={status} dot/><div className="od-fill">
   <div className="dp-id__name"><bdi>{agent.name}</bdi>{isMain&&<span className="badge dp-id__badge">{t('mainAgent')}</span>}</div>
   <div className="dp-id__role"><span><AgentAboutPrefix agent={agent.id}/></span>{t(faceStateWords[status])}</div>{made&&<MadeLine made={made} where="sov"/>}</div></div>
  <AgentMissingNote company={company} agent={agent.id} asked={readAt}/>
  <AgentTabs slug={slug} agent={agent.id} tab={tab} label={agent.name} owner={owner}/>
  <ReadRegion id="sov-agent-panel" role="tabpanel" aria-labelledby={`sov-tab-${tab}`}>
   {tab==='advanced'
    // Advanced settings (#1211): every setting the Engine publishes for the Agent, read by the browser after the page is
    // drawn (ADR 0030), an Administrator's alone: agentTab opens it for no other Role, and its route refuses them.
    ?<AdvancedSettingsPart company={company} agent={agent.id} asked={readAt}/>
    :tab==='memory'
    ?<div className="dp-sections"><AgentMemoryPart key={agent.id} company={company} agent={{id:agent.id,name:agent.name}} canReset={owner} canEdit={canManage} canForget={owner} knowledgeHref={canWrite?settingsHref(slug,'knowledge'):undefined} introAsHelp/></div>
    :<AgentSettingsGroups t={t} slug={slug} company={company} personName={personName} agent={agent} readAt={readAt} owner={owner} canManage={canManage} canWrite={canWrite} learning={learning}/>}
  </ReadRegion>
  {/* design-reference: sovAgentHTML's bar, after the tab panel: hidden until the draft differs from what was saved. Only
      the Owner and the Managers have a field it saves. */}
  {canManage&&<AgentSaveBar company={company} agent={agent.id} name={agent.name}/>}
 </>;
}

function AccountSection({t,slug,userId,choices,planBoard,personName,role,roleName,companyName,company,memberNote,assistants,assistantsUsesUnread,canWrite}:{t:T,slug:string,userId:string,choices:OwnChoices|null,planBoard:boolean,personName:string,role:string,roleName:string,companyName:string,company:string,memberNote:string,assistants:OutsideAssistant[]|null,assistantsUsesUnread:boolean,canWrite:boolean}) {
 return <><Head title={t('settingsAccount')} info={t('settingsAccountSub')}/>
  <div className="panel-card">
   <div className="panel-row"><PersonFace person={userId} name={personName} className="me__av sov-av"/><span className="panel-row__text"><span className="panel-row__t"><bdi>{personName}</bdi></span><span className="panel-row__d">{roleName} · <bdi>{companyName}</bdi></span></span></div>
   <div className="panel-row"><span className="panel-row__icon"><SettingsIcon name="shield"/></span><span className="panel-row__text"><span className="panel-row__t">{t('settingsYourRole',roleName)}</span>{roleDescription[role]&&<span className="panel-row__d">{t(roleDescription[role])}</span>}</span></div>
  </div>
  {assistants===null
   ?canWrite&&<section className="dp-sec" aria-labelledby="sov-assistants"><h4 className="dp-label" id="sov-assistants">{t('settingsAssistants')}</h4><div className="panel-card"><p className="panel-empty" role="alert">{t('settingsAssistantsUnread')}</p></div></section>
   :<AssistantsWithAccess assistants={assistants} usesUnread={assistantsUsesUnread} canSetUp={canWrite}/>}
  {/* The look and the language are held (ADR 0070): gtmworks is dark and English only, so there is no switch to show. */}
  <section className="dp-sec" aria-labelledby="sov-held-look"><h4 className="dp-label" id="sov-held-look">{t('settingsThemeLanguageHeld')}</h4>
   <div className="panel-card"><p className="panel-empty">{t('settingsThemeLanguageHeldBody')}</p></div></section>
  <DensityChoice/>
  <BehaviourChoices person={userId} initial={choices}/>
  {/* The person's own Plan board choices (#3418), where this Company has the Plan board on. */}
  {planBoard&&<PlanBoardChoices slug={slug} person={userId}/>}
  <MemberNote company={company} note={memberNote}/>
  <PasswordSettings variant="page"/>
  <LeaveAccount/></>;
}

// The company's sections whose features come later (#29–#33): each keeps the reference's heading, its explanation and
// its parts in place, empty and marked "Soon", with no sample figures. Learning (#28) has its own section.
function SoonSection({t,section,ro,models}:{t:T,section:SettingsSection,ro:ReactNode,models:ReactNode}) {
 // The Company's Providers, list and details (#617), then the defaults every Agent starts with and speech-to-text below
 // the list, as the approved Providers layout puts them (spec #610).
 if(section==='models') return <><Head title={t('settingsModels')} info={t('settingsModelsSub')}/>{ro}
  {models}</>;
 return null;
}
