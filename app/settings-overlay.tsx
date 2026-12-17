import './tokens.css';
import './shell.css';
import './settings.css';
import type { ReactNode } from 'react';
import Link from '@/lib/link';
import { getI18n } from '@/lib/i18n-server';
import { supabase } from '@/lib/supabase';
import { AgentFace } from '@/components/agent-face';
import { agentFaceStates, faceStateWords, type AgentFaceState } from '@/lib/agent-face-states';
import { renderOf } from '@/lib/open-turns-read.mjs';
import { headers } from 'next/headers';
import { pickSection, refusedSection, pageReadAt, overlayHref, agentsMainFirst, agentTab, agentTabFocus, agentToolsAnchor, type OverlaySection, type AgentTab } from '@/lib/settings-overlay.mjs';
import { OverlayChrome } from './settings-overlay-chrome';
import { Group, Head, Label, SubLabel, ReadOnlyNote } from './settings-overlay-parts';
import { readOnlyNote } from '@/lib/settings-read-only.mjs';
import { BackLink, FocusReturn } from './settings-overlay-frame';
import { SettingsDrawnIn } from './settings-drawn-in';
import { voicePreferencesRead } from '@/lib/voice-preferences.mjs';
import { AccountChoices, OwnVoice, InviteLink, PendingInviteLinks, AddMember, SettingsTeamTable } from './settings-overlay-client';
import { DeleteAgent } from './settings-delete-agent';
import { CompanyName } from './settings-company-name';
import { EndedInvitations, type TeamEndedInvitation } from './team-table';
import { MembersList } from './settings-members-list';
import { AgentsList } from './settings-agents-list';
import { MemberChangeLog, type MemberAudit } from './member-change-log';
import { SettingsIcon } from './settings-icons';
import { LookRow } from './agent-look-window';
import PasswordSettings from './password-settings';
import { readProviderNames } from '@/lib/provider-names.mjs';
import { readProviderOrder } from '@/lib/provider-order.mjs';
import { MemberNote, AgentSaveBar, VoiceSettings, ToolKeys, ModelsParts } from './settings-lazy';
import { AgentAppsPart, AgentToolsetsPart } from './settings-agent-tools';
import { NamePart, AboutPart, HowPart, ThinkingPart, VoicePart, VoiceSpeedPart, PermissionsPart, SkillsPart, ArchivePart } from './settings-agent-parts';
import { SandboxNote, UsagePart, LearningPart, SkillPagePart, RoutinesPart } from './settings-section-parts';
import { AgentMemoryPart } from './agent-details-parts';
import { AgentMissingMeta, AgentMissingNote } from './agent-missing';
import { DrawnParts, PartsReader } from './settings-part-read';
import { keptForPage } from '@/lib/settings-kept-section.mjs';
import { MadeLine, OpenedMark } from './agent-made';
import { madeColumns, madeOf } from '@/lib/agent-made';
import { isNewFor } from '@/lib/sidebar.mjs';
import { AgentAboutLine, AgentAboutPrefix, AgentAboutValue } from './agent-about-text';
import { isolate } from '@/lib/bidi';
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
import { counted } from '@/lib/i18n.mjs';
import { outsideAssistantGrants, outsideAssistantUses, companyOutsideAssistants } from '@/lib/outside-assistant.mjs';
import { AssistantsWithAccess, CompanyAssistants, type CompanyAssistant, type OutsideAssistant } from './settings-assistants';
import { ReadRegion } from './settled';
import { YourProfile } from './settings-profile';
import { PlanBoardChoices, LeaveAccount } from './settings-account-parts';
import { PersonFace } from './person-face';
import { photoHref } from '@/lib/person-profile.mjs';

type Agent={id:string,connection_id:string,name:string,is_default:boolean,created_at:string|null,requested_by:string|null,requester_opened_at:string|null,requester:unknown};
type Member={person_id:string,role:string,people:{name:string|null}|null};
type InviteLink={id:string,label:string,role:string,made_by_name:string|null,ends_at:string};
type T=Awaited<ReturnType<typeof getI18n>>['t'];

// The settings overlay (#26; reference: dialog#sov in design-reference/app.js, renderSov). It is route-backed:
// /c/<slug>/settings opens it on the person's first section and ?section=…&agent=… opens any other state, so the
// account menu, links and tests all reach the same screen. It covers the whole window like the reference's dialog,
// so no page is drawn behind it; closing returns to the page it was opened from. Data is read with the signed-in
// person's session (RLS); every change goes through an existing server action or route that checks the role again.
export default async function SettingsOverlay({slug,company,userId,role,installOwner,personName,workMode,query}:{slug:string,company:{id:string,name:string},userId:string,role:string,installOwner:boolean,personName:string,workMode?:string|null,query:{section?:string,agent?:string,period?:string,message?:string,part?:string,app?:string,signin?:string,skill?:string,tab?:string,focus?:string,routine?:string}}) {
 const {t,language,locale,theme}=await getI18n(); const rtl=language==='ar';
 const readAt=pageReadAt();
 const db=await supabase();
 // ?agent=<id> alone opens that Agent's page.
 const section=pickSection(query.section??(query.agent?'agents':undefined),role,installOwner);
 const owner=roleAtLeast(role,'owner'), canManage=roleAtLeast(role,'manager'), canWrite=roleAtLeast(role,'contributor');
 const needAgents=['members','agents'].includes(section);
 // A read that fails leaves its part of Settings empty, and says so in the server's log.
 const failed=<T,>(what:string,fallback:T)=>(failure:unknown):T=>{ console.error(`Settings: ${what} not read:`,company.id,(failure as {message?:string})?.message||'unknown error'); return fallback; };
 // Every read this page awaits is the database's (ADR 0030), and none of them needs another's answer: they all start
 // here at once and the page waits for them together, so its first byte waits for its slowest read, never for the sum
 // of them (#1565: an Agent's page read seven in a row, and a busy server pushed it past half a second). The install
 // owner's flag is the reader's own read (lib/company-reader, #915, #917).
 const [agentRows,memberRows,memberCount,accessRows,ended,links,auditRead,names,order,voiceRead,memberNote,faces,candidates,storedLearning,knowledge,addons,assistantGrants,assistantUses,companyAssistants,keptPage,ownProfile,planBoardOn]=await Promise.all([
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
  // The Members' change log (#1351), newest first, for every Member of a Company with a team, as row-level security allows.
  // A read that fails is null, said as unread rather than as an empty history, and logged.
  section==='members'&&workMode!=='alone'?db.from('member_audit').select('id,actor_id,actor_name,person_id,person_name,action,created_at,before_data,after_data').eq('company_id',company.id).order('created_at',{ascending:false}).then(read=>read):null,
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
 ]);
 const agents:Agent[]=agentsMainFirst(agentRows);
 const members:Member[]=orderMembers(memberRows as unknown as Member[]);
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
 const page=section==='company'?<CompanySection t={t} company={company} solo={workMode==='alone'} count={memberCount} owner={owner} ro={ro} readAt={readAt}/>
  :section==='members'?<MembersSection t={t} company={company} solo={workMode==='alone'} members={members} ended={ended} links={links} agents={agents} allowed={allowed} candidates={candidates} audit={audit} userId={userId} owner={owner} canManage={canManage} ro={ro} assistants={companyAssistants as CompanyAssistant[]|null}/>
  :section==='agents'?(agent?<AgentPage t={t} rtl={rtl} slug={slug} company={company.id} userId={userId} personName={personName} agent={agent} tab={tab} status={stateOf(agent.id).state} readAt={readAt} owner={owner} canManage={canManage} canWrite={canWrite} learning={canWrite}/>:<AgentsSection t={t} rtl={rtl} slug={slug} company={company.id} agents={agents} stateOf={agent=>stateOf(agent).state} readAt={readAt} canManage={canManage} canWrite={canWrite} owner={owner}/>)
  :section==='apps'?<AppsSection slug={slug} company={company.id} owner={owner} app={query.app} failed={query.signin==='failed'}/>
  // Voice is the Owner's and the Managers' (#863): pickSection opens it for no other Role, and only the Owner changes it.
  :section==='voice'&&canManage?<><Head title={t('settingsVoicePage')} info={t('settingsVoicePageSub')}/><VoiceSettings company={company.id} slug={slug} owner={owner}/></>
  :section==='usage'?<UsagePart slug={slug} company={company.id} period={query.period==='30'?30:7} asked={readAt}/>
  :section==='learning'?(skillAsked?<SkillPagePart slug={slug} company={company.id} agent={query.agent!} skill={query.skill!} canManage={canManage} stored={storedLearning} asked={readAt}/>:<LearningPart slug={slug} company={company.id} canManage={canManage} stored={storedLearning} asked={readAt} readOnly={roKey}/>)
  :section==='profile'?<><Head title={t('settingsProfile')} info={t('settingsProfileSub')}/>{ownProfile?<YourProfile profile={ownProfile}/>:<div className="panel-card"><p className="panel-empty" role="alert">{t('profileUnread')}</p></div>}</>
  :section==='account'?<AccountSection t={t} theme={theme} slug={slug} userId={userId} planBoard={planBoardOn} personName={personName} role={role} roleName={roleNames[role]||''} companyName={company.name} company={company.id} memberNote={memberNote} assistants={assistants} assistantsUsesUnread={assistantsUsesUnread}/>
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
  :section==='about'?<AboutSection t={t} language={language} locale={locale} version={process.env.GTMWORKS_VERSION} entries={shippedWhatsNew()}/>
  :<SoonSection t={t} section={section} ro={ro} models={<ModelsParts company={company.id} companyName={company.name} owner={owner} names={names} order={order} asked={readAt}/>}/>;
 // Nothing is left to wait for: the page's first bytes leave next.
 markSettingsOpen('firstByte');
 // Drawn in the language and look just read, which at Settings' own address can be newer than the layout's (#3121).
 return <SettingsDrawnIn language={language} theme={theme}><OverlayChrome t={t} slug={slug} companyName={company.name} role={role} installOwner={installOwner} readOnly={!canManage} section={section} initialFocus={section==='learning'&&skillAsked?'sov-skill-back':agent?agentTabFocus(tab):undefined}><PartsReader person={userId}/><DrawnParts kept={keptPage}>{refusedNote}{page}</DrawnParts></OverlayChrome></SettingsDrawnIn>;
}

function CompanySection({t,company,solo,count,owner,ro,readAt}:{t:T,company:{id:string,name:string},solo:boolean,count:number,owner:boolean,ro:ReactNode,readAt:number}) {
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
 return <><Head title={t('settingsCompany')} info={t('settingsCompanySub')}/>{ro}{name}{mode}{tools}</>;
}

// The Company's Members on their own page (#612): who is in the team, which Agents each one sees, and each one's Role and
// removal (#1351), for an Administrator or a Manager; the names and Roles for anyone else; the change log of the Members for
// everyone in a team; and, for a Company worked alone, the Owner's invitation to the first one.
function MembersSection({t,company,solo,members,ended,links,agents,allowed,candidates,audit,userId,owner,canManage,ro,assistants}:{t:T,company:{id:string,name:string},solo:boolean,members:Member[],ended:TeamEndedInvitation[],links:InviteLink[],agents:Agent[],allowed:Set<string>,candidates:{person_id:string,name:string,company:string}[],audit:MemberAudit[]|null,userId:string,owner:boolean,canManage:boolean,ro:ReactNode,assistants:CompanyAssistant[]|null}) {
 const count=members.length;
 const table=<section className="dp-sec" aria-labelledby="co-h-mem"><Label id="co-h-mem" info={t('settingsTeamHint')}>{t('settingsMembersAgents')}</Label><div className="ta sov-ta">
  <SettingsTeamTable company={company.id} members={members} ended={ended} links={links} agents={agents} allowed={allowed} userId={userId} owner={owner} candidates={candidates}/>
 </div></section>;
 // Alone (#10): no members, no per-member Agents; the Owner makes the first Member's Invite link here, and the Company
 // becomes a team when that Person joins. A link made for that first Member waits here (#951), with its Cancel, until it
 // is used.
 const invite=owner&&<>
  {ended.length>0&&<section className="dp-sec" aria-labelledby="co-h-ended"><Label id="co-h-ended">{t('settingsInviteEnded')}</Label><EndedInvitations ended={ended}/></section>}
  {links.length>0&&<section className="dp-sec" aria-labelledby="co-h-links"><Label id="co-h-links">{t('inviteLinks')}</Label><PendingInviteLinks company={company.id} links={links}/></section>}
  <InviteLink company={company.id} agents={agents}/><AddMember company={company.id} candidates={candidates} agents={agents}/></>;
 const list=<section className="dp-sec" aria-labelledby="co-h-mem"><Label id="co-h-mem">{t('members')} <span className="muted num">{count}</span></Label>
  <MembersList members={members} userId={userId}/></section>;
 const names=Object.fromEntries(members.map(member=>[member.person_id,member.people?.name||t('member')]));
 const assistantsPanel=owner&&<CompanyAssistants company={company.id} assistants={assistants}/>;
 return <><Head title={t('members')}/>{ro}{solo?<>{invite}{assistantsPanel}</>:<>{canManage?table:list}{assistantsPanel}<MemberChangeLog t={t} audit={audit} names={names}/></>}</>;
}


// The simplest way to change an Agent is to tell it in its chat (#18): that sentence is optional help (#614), and the
// link to the chat stays on the page as an action.
const talkText=(text:string,rtl:boolean)=><span className="info__p">{isolate(text,rtl)}</span>;
function TalkTip({t,talk}:{t:T,talk?:{href:string,name:string}}) {
 return talk?<p className="talk-tip"><SettingsIcon name="chat"/><Link className="link-btn" href={talk.href}>{t('settingsTalkTo',talk.name)}</Link></p>:null;
}

function AgentsSection({t,rtl,slug,company,agents,stateOf,readAt,canManage,canWrite,owner}:{t:T,rtl:boolean,slug:string,company:string,agents:Agent[],stateOf:(agent:string)=>AgentFaceState,readAt:number,canManage:boolean,canWrite:boolean,owner:boolean}) {
 const main=agents.find(agent=>agent.is_default); const other=agents.find(agent=>!agent.is_default);
 // Only the Owner adds an Agent; any other Member tells them (#1012).
 const add=owner&&main?<Link className="btn btn--secondary btn--sm" href={`/c/${slug}/chat?new=agent`}><SettingsIcon name="chat"/><span>{t('settingsAskLead',main.name)}</span></Link>
  :owner&&<button type="button" className="btn btn--secondary btn--sm" aria-disabled="true" title={t('soon')}><SettingsIcon name="chat"/><span>{t('settingsAskAgent')}</span></button>;
 return <><Head title={t('agents')} info={<><span className="info__p">{t('settingsAgentsSub')}</span>{talkText(t('settingsTalkTip'),rtl)}</>} extra={add}/>
  {!canManage&&<p className="ro-note"><SettingsIcon name="shield"/><span>{t('settingsAgentsRO')}</span></p>}
  <TalkTip t={t} talk={canWrite&&other?{href:`/c/${slug}/chat/${other.id}`,name:other.name}:undefined}/>
  {/* The search, sort and filter of Settings' long lists (#3427): each row drawn here, found and ordered in the browser. */}
  <AgentsList empty={<p className="panel-empty">{t('noAgentsYet')}</p>} agents={agents.map(agent=>({id:agent.id,name:agent.name,main:agent.is_default,state:stateOf(agent.id),stateWords:t(faceStateWords[stateOf(agent.id)]),
   row:<Link className="panel-row sov-ag" id={`sov-ag-${agent.id}`} href={overlayHref(slug,'agents',{agent:agent.id})}>
   <AgentFace agent={agent.id} size={36} state={stateOf(agent.id)} dot/>
   <span className="panel-row__text"><span className="panel-row__t"><bdi>{agent.name}</bdi>{agent.is_default&&<> <span className="badge sov-badge">{t('mainAgent')}</span></>}</span>
    <AgentAboutLine agent={agent.id}/></span>
   <AgentMissingMeta company={company} agent={agent.id} asked={readAt}><span className="panel-row__meta">{t(faceStateWords[stateOf(agent.id)])}</span></AgentMissingMeta>
   <span className="panel-row__icon sov-chev"><SettingsIcon name="forward" rtl={rtl}/></span></Link>}))}/><FocusReturn/></>;
}

function AgentPage({t,rtl,slug,company,userId,personName,agent,tab,status,readAt,owner,canManage,canWrite,learning}:{t:T,rtl:boolean,slug:string,company:string,userId:string,personName:string,agent:Agent,tab:AgentTab,status:AgentFaceState,readAt:number,owner:boolean,canManage:boolean,canWrite:boolean,learning:boolean}) {
 const isMain=agent.is_default; const made=madeOf(agent,userId);
 // The handle gtmworks calls the Agent by in messages, which follows its name (lib/composer-mentions.mjs: @ and the name,
 // lowercased; #1569).
 const handle=`@${agent.name.trim().toLowerCase()}`;
 // What the Agent's own Engine profile keeps (About, How it works, its model and thinking level, its voice,
 // standing permissions and Skills, and its memory) is read by the browser, each part on its own, after the page is drawn
 // from what gtmworks stores (#898, ADR 0030: app/settings-agent-parts.tsx). Each part decides once read whether this
 // reader may change it, as the page did: About, Skills and voice are the Owner's and the Managers' on the
 // Agent's own profile; How it works, the model and the thinking level are the Owner's.
 // The main mark is a row of Identity (#615): it is the Company's own Agent, and it is read for every Role.
 const mainRow=isMain?<li className="panel-row" id="set-main"><span className="panel-row__icon"><SettingsIcon name="check"/></span><span className="panel-row__text"><span className="panel-row__t">{t('settingsIsMain',agent.name)}</span><span className="panel-row__d">{t('settingsIsMainD')}</span></span></li>:null;
 return <>
  {isNewFor(agent,userId)&&<OpenedMark company={company} agent={agent.id}/>}
  <BackLink className="link-btn sov-back" id="sov-back" slug={slug} agent={agent.id}><SettingsIcon name="back" rtl={rtl}/><span>{t('settingsAllAgents')}</span></BackLink>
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
    ?<div className="dp-sections"><AgentMemoryPart key={agent.id} company={company} agent={{id:agent.id,name:agent.name}} canReset={owner} canEdit={canManage} canForget={owner} knowledgeHref={canWrite?overlayHref(slug,'knowledge'):undefined} introAsHelp/></div>
    :(<>
   <TalkTip t={t} talk={canWrite&&!isMain?{href:`/c/${slug}/chat/${agent.id}`,name:agent.name}:undefined}/>
   {/* The page in five groups by what is being changed (#615): Identity, How it works, Thinking, Voice, and Tools and
       skills, then More, closed until opened, with the voice's speed, Pause and Delete (named Advanced until the
       Advanced settings tab, #1211, so only one thing on the page carries that word). Every control, permission and
       confirmation is the one it was before; only its place changed. */}
   <div className="dp-sections set-groups">
    {!canManage&&<p className="ro-note"><SettingsIcon name="shield"/><span>{t('settingsAgentsRO')}</span></p>}
    <Group id="set-h-identity" title={t('settingsGroupIdentity')}>
     {/* The name is the Agent's profile's name to show, written by gtmworks's plugin with Hermes's own function, the
         profile id kept (#1569): the Owner and the Managers change it with the bar on the Agent's own profile, every other
         Role reads it, as does anyone for an Agent still on the Company's shared profile. The pinned
         Engine has no way to write a named profile's role (#161), so Role stays the reference's read-only row. */}
     <ul className="panel-card">
      <NamePart company={company} agent={agent.id} name={agent.name} handle={handle} canManage={canManage} asked={readAt}/>
      <LookRow agent={{id:agent.id,name:agent.name}}/>
      <li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('settingsRole')}</span><span className="panel-row__d ro-val" id="set-role-val"><AgentAboutValue agent={agent.id}/></span></span></li>
      {mainRow}
     </ul>
     {/* About is the Agent's profile description (#161). */}
     <section className="dp-sec" aria-labelledby="set-h-about"><SubLabel id="set-h-about" info={t('settingsAboutHint')} infoId="set-desc-hint">{t('settingsAbout')}</SubLabel>
      <AboutPart company={company} agent={agent.id} name={agent.name} canManage={canManage} asked={readAt}/></section>
    </Group>
    {/* How it works is the profile SOUL.md outside gtmworks's section (#176): the Owner edits it, every other Role
        reads it with its line breaks; an Engine that could not be read shows no text at all. A Manager reads it
        read-only, and its own line says why. Good morning is a Routine since #1030, in Routines. The rules it was told
        left with the rule record (#929): an Agent keeps what it is told in its own memory, on the Memory tab. */}
    <Group id="set-h-how" title={t('settingsHow')} info={t('settingsHowHint',agent.name)} infoId="set-instr-hint">
     {!owner&&<p className="set-hint">{t('settingsHowRO')}</p>}
     <HowPart company={company} agent={agent.id} name={agent.name} owner={owner} asked={readAt}/>
    </Group>
    {/* Thinking: the Agent's own Engine profile's model (#29), written there and read back, then its thinking level
        (#179): the eight the Engine accepts, saved with the same bar, read as text by every other Role. */}
    <Group id="set-h-thinks" title={t('settingsGroupThinking')} info={t('settingsThinksHint')}>
     <ThinkingPart company={company} agent={agent.id} name={agent.name} owner={owner} asked={readAt}/></Group>
    {/* The Agent's voice (#162): its real voice with Listen; the speed is in Advanced. The language it listens in is the
        Company's, on Settings → Voice (#863). */}
    <Group id="set-h-voice" title={t('settingsVoice')}>
     <VoicePart company={company} agent={agent.id} personName={personName} canManage={canManage} asked={readAt}/>
    </Group>
    {/* Archiving its idle Conversations (#1470): the Engine's own sweep, for a Manager and up alone; no one else sees it. */}
    {canManage&&<Group id="set-h-conversations" title={t('settingsGroupConversations')}>
     <ArchivePart company={company} agent={agent.id} asked={readAt}/>
    </Group>}
    <Group id={agentToolsAnchor} title={t('settingsGroupTools')}>
     {/* Everything the Agent can use, in one place (#2514): its Apps, then the Engine's own tools it runs with, then below
         its standing permissions and its Skills. A view only: nothing here switches an App or a tool (ADR 0020). */}
     <AgentAppsPart key={agent.id} company={company} agent={agent.id} name={agent.name} slug={slug} canOpen={canWrite}/>
     <AgentToolsetsPart company={company} agent={agent.id} name={agent.name} asked={readAt}/>
     {/* design-reference: settingsHTML, permsHTML after Tools (#166). */}
     <PermissionsPart company={company} agent={agent.id} canRevoke={canManage} asked={readAt}/>
     {/* The Agent's own Skills and their switches (#180); the Company's shared skills stay on the team's Skills page. */}
     <SkillsPart key={agent.id} company={company} agent={agent.id} name={agent.name} slug={slug} learning={learning} canManage={canManage} asked={readAt}/>
    </Group>
    {/* More (#615, #1211): closed when the page opens, for every Role. The voice's speed joins the page's save bar; Pause and
        Delete are the Owner's, with Delete's typed-name confirmation as before. */}
    <details className="set-advanced" id="set-advanced" key={agent.id}>
     <summary className="set-advanced__s" id="set-g-advanced"><h4 className="set-advanced__h">{t('settingsGroupMore')}</h4><SettingsIcon name="forward" rtl={rtl}/></summary>
     <div className="set-advanced__body">
      <VoiceSpeedPart company={company} agent={agent.id} canManage={canManage} asked={readAt}/>
      {owner&&<section className="dp-sec" aria-labelledby="set-h-danger"><SubLabel id="set-h-danger">{t('settingsDanger')}</SubLabel><ul className="panel-card">
       <li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('settingsPause')}</span><span className="panel-row__d">{t('settingsPauseD')}</span></span>
        <button type="button" id="danger-pause" className="btn btn--secondary btn--sm" aria-disabled="true" title={t('soon')}>{t('settingsPauseButton')}</button></li>
       {isMain?<li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('settingsDelete',agent.name)}</span><span className="panel-row__d">{t('settingsDeleteMain')}</span></span></li>
        :<DeleteAgent company={company} slug={slug} agent={agent}/>}
      </ul></section>}
     </div>
    </details>
   </div>
   </>)}
  </ReadRegion>
  {/* design-reference: sovAgentHTML's bar, after the tab panel: hidden until the draft differs from what was saved. Only
      the Owner and the Managers have a field it saves. */}
  {canManage&&<AgentSaveBar company={company} agent={agent.id} name={agent.name}/>}
 </>;
}

function AccountSection({t,theme,slug,userId,planBoard,personName,role,roleName,companyName,company,memberNote,assistants,assistantsUsesUnread}:{t:T,theme:string,slug:string,userId:string,planBoard:boolean,personName:string,role:string,roleName:string,companyName:string,company:string,memberNote:string,assistants:OutsideAssistant[]|null,assistantsUsesUnread:boolean}) {
 return <><Head title={t('settingsAccount')} info={t('settingsAccountSub')}/>
  <div className="panel-card">
   <div className="panel-row"><PersonFace person={userId} name={personName} className="me__av sov-av"/><span className="panel-row__text"><span className="panel-row__t"><bdi>{personName}</bdi></span><span className="panel-row__d">{roleName} · <bdi>{companyName}</bdi></span></span></div>
   <div className="panel-row"><span className="panel-row__icon"><SettingsIcon name="shield"/></span><span className="panel-row__text"><span className="panel-row__t">{t('settingsYourRole',roleName)}</span>{roleDescription[role]&&<span className="panel-row__d">{t(roleDescription[role])}</span>}</span></div>
  </div>
  {assistants===null
   ?<section className="dp-sec" aria-labelledby="sov-assistants"><h4 className="dp-label" id="sov-assistants">{t('settingsAssistants')}</h4><div className="panel-card"><p className="panel-empty" role="alert">{t('settingsAssistantsUnread')}</p></div></section>
   :<AssistantsWithAccess assistants={assistants} usesUnread={assistantsUsesUnread}/>}
  <AccountChoices theme={theme}/>
  {/* The person's own Plan board choices (#3418), where this Company has the Plan board on. */}
  {planBoard&&<PlanBoardChoices slug={slug} person={userId}/>}
  <MemberNote company={company} note={memberNote}/>
  <PasswordSettings variant="overlay"/>
  <LeaveAccount/></>;
}

// The company's sections whose features come later (#29–#33): each keeps the reference's heading, its explanation and
// its parts in place, empty and marked "Soon", with no sample figures. Learning (#28) has its own section.
function SoonSection({t,section,ro,models}:{t:T,section:OverlaySection,ro:ReactNode,models:ReactNode}) {
 // The Company's Providers, list and details (#617), then the defaults every Agent starts with and speech-to-text below
 // the list, as the approved Providers layout puts them (spec #610).
 if(section==='models') return <><Head title={t('settingsModels')} info={t('settingsModelsSub')}/>{ro}
  {models}</>;
 return null;
}
