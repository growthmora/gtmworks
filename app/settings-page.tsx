import './tokens.css';
import './shell.css';
import './settings.css';
import type { ReactNode } from 'react';
import { i18n } from '@/lib/i18n.mjs';
import { settingsSections } from '@/lib/settings-sections.mjs';
import type { OpenedSection, SettingsFrameData, SettingsQuery, SettingsSectionData } from './c/[slug]/settings/screen-read';
import { SettingsChrome } from './settings-page-chrome';
import Page from './page-frame';
import { Head, Label, ReadOnlyNote } from './settings-page-parts';
import { SettingsBack } from './settings-page-frame';
import { ShellIcon } from '@/components/shell-icon';
import { OwnVoice, InviteLink, PendingInviteLinks, AddMember, SettingsTeamTable } from './settings-page-client';
import { CompanyName } from './settings-company-name';
import { CompanyProfile } from './settings-company-profile';
import { SettingsReadAgain } from './settings-read-again';
import { CompanyArchive } from './settings-company-archive';
import { LeaveCompany } from './settings-leave-company';
import { EndedInvitations } from './team-table';
import { MembersList } from './settings-members-list';
import { AgentsSection } from './settings-agents';
import { MemberChangeLog } from './member-change-log';
import { SettingsIcon } from './settings-icons';
import PasswordSettings from './password-settings';
import { MemberNote, VoiceSettings, SavedSignIns, ToolKeys, ModelsParts, EngineCapabilities, EngineOps } from './settings-lazy';
import { SandboxNote, UsagePart, LearningPart, SkillPagePart, RoutinesPart } from './settings-section-parts';
import { DrawnParts, PartsReader } from './settings-part-read';
import { roleAtLeast, roleDescription, roleOrder } from '@/lib/member-roles.mjs';
import AppsSection from './settings-apps';
import { CompanyKnowledge } from './company-knowledge';
import { BusinessLines } from './settings-business-lines';
import { BackupSection } from './settings-backup';
import { AddonsSection } from './settings-addons';
import { AboutSection } from './settings-about';
import { counted } from '@/lib/i18n.mjs';
import { AssistantsWithAccess, CompanyAssistants } from './settings-assistants';
import { YourProfile } from './settings-profile';
import { DensityChoice, DeviceAppSwitch, DeviceNotifications, PlanBoardChoices, LeaveAccount, BehaviourChoices } from './settings-account-parts';
import { PersonFace } from './person-face';

type T=import('@/lib/i18n.mjs').I18n['t'];
type Place={slug:string,person:string,frame:SettingsFrameData,query:SettingsQuery};

// Settings (#26, #3812; design-reference-layout: app/settings.js, a page of the frame). It is route-backed:
// /c/<slug>/settings opens it on the person's first section and ?section=…&agent=… opens any other state, so the rail,
// the account menu, links and tests all reach the same page. What it is drawn from is its frame's read and the open
// section's (app/c/[slug]/settings/screen-read.ts, #5786), and it reads nothing itself; every change goes through an
// existing server action or route that checks the role again.
export default function SettingsPage({opened,...place}:Place&{opened:OpenedSection}) {
 const {t}=i18n();
 const {slug,person,frame:{role,installOwner},query}=place;
 const {section}=opened;
 // A section asked for that this person may not open (a Viewer sent to Apps from Numbers, #3402) is named above the one
 // opened, never swapped for it silently.
 const refusedNote=opened.refused&&<p className="ro-note" role="status" id="sov-refused"><SettingsIcon name="shield"/><span>{t('settingsSectionNotYours',t(opened.refused))}</span></p>;
 // The page's head is the frame's (#3812): its gear and title, and Read only where the reader may only look. On a phone the bare
 // address is the list of sections, and any section or Agent has its own address (#3950).
 const list=!query.section&&!query.agent;
 const readOnly=!roleAtLeast(role,'manager')?<span className="badge sov-ro"><SettingsIcon name="eye"/>{t('settingsReadOnly')}</span>:undefined;
 // The browser tab names the section on screen (#5418); the phone's list of them is Settings.
 const named=list?undefined:settingsSections.find(([key])=>key===section)?.[1];
 return <Page title={t('settings')} tabName={named&&t(named)} heading={<><ShellIcon name="gear"/><div className="heading m-0 min-w-0"><h1 className="page-title">{t('settings')}</h1></div></>} actions={readOnly} back={<SettingsBack slug={slug} section={section} list={list}/>}><SettingsChrome t={t} slug={slug} role={role} installOwner={installOwner} section={section} list={list} initialFocus={section==='learning'&&skillAsked(query)?'sov-skill-back':undefined}><PartsReader person={person}/><DrawnParts kept={opened.kept}>{refusedNote}<Section {...place} data={opened}/></DrawnParts></SettingsChrome></Page>;
}

// A learned Skill's page (#181) at ?agent=…&skill=…; one this person has no page for opens Learning once read.
const skillAsked=(query:SettingsQuery):query is SettingsQuery&{agent:string,skill:string}=>!!(query.agent&&query.skill);

// The open section. Which one opens for whom is its read's (lib/settings-sections.mjs pickSection): a section some Roles do
// not have never comes here for them.
function Section({slug,person,frame:{company,role,installOwner},query,data}:Place&{data:OpenedSection}) {
 const {t,locale}=i18n();
 const owner=roleAtLeast(role,'owner'), canManage=roleAtLeast(role,'manager'), canWrite=roleAtLeast(role,'contributor');
 const {readAt}=data;
 // The note names who changes the section (#3404): Administrators and Managers, or Administrators alone.
 const ro=data.readOnly&&<ReadOnlyNote text={t(data.readOnly)}/>;
 switch(data.section) {
  case 'company': return <CompanySection t={t} company={company} person={person} owner={owner} ro={ro} data={data}/>;
  case 'members': return <MembersSection t={t} company={company} data={data} slug={slug} userId={person} owner={owner} ro={ro}/>;
  case 'agents': return <AgentsSection slug={slug} company={company.id} agents={data.agents} asked={readAt} canManage={canManage} owner={owner}/>;
  case 'apps': return <AppsSection slug={slug} company={company.id} owner={owner} app={query.app} failed={query.signin==='failed'} engineApi={data.engineApi}/>;
  // Voice is the Owner's and the Managers' (#863), and only the Owner changes it.
  case 'voice': return <><Head title={t('settingsVoicePage')} info={t('settingsVoicePageSub')}/><VoiceSettings company={company.id} slug={slug} owner={owner}/></>;
  case 'capabilities': return <><Head title={t('settingsCapabilities')} info={t('settingsCapabilitiesSub')}/><EngineCapabilities slug={slug} role={role} installOwner={installOwner} main={data.main}/></>;
  case 'hermes': return <><Head title={t('settingsEngineDashboard')} info={t('settingsEngineDashboardSub')}/><EngineOps slug={slug} company={company.id}/></>;
  case 'usage': return <UsagePart slug={slug} company={company.id} period={query.period==='90'?90:query.period==='30'?30:7} asked={readAt}/>;
  case 'learning': return skillAsked(query)?<SkillPagePart slug={slug} company={company.id} agent={query.agent} skill={query.skill} canManage={canManage} stored={data.stored} asked={readAt}/>
   :<LearningPart slug={slug} company={company.id} canManage={canManage} stored={data.stored} asked={readAt} readOnly={data.readOnly??undefined}/>;
  case 'profile': return <><Head title={t('settingsProfile')} info={t('settingsProfileSub')}/>{data.profile?<YourProfile profile={data.profile}/>:<div className="panel-card"><p className="panel-empty" role="alert">{t('profileUnread')}</p></div>}</>;
  case 'account': return <AccountSection t={t} slug={slug} userId={person} company={company} role={role} data={data}/>;
  case 'your-voice': return <><Head title={t('settingsYourVoice')} info={t('settingsYourVoiceSub')}/>{data.preferences?<OwnVoice preferences={data.preferences} asked={readAt}/>:<div className="panel-card"><p className="panel-empty" role="alert">{t('yourVoiceUnread')}</p></div>}</>;
  case 'routines': return <>{ro}<RoutinesPart company={company.id} person={person} canManage={canManage} canWrite={canWrite} asked={readAt} agent={query.agent} routine={query.routine}/></>;
  case 'knowledge': return <><Head title={t('settingsKnowledge')} info={t('settingsKnowledgeSub')}/>{ro}<CompanyKnowledge slug={slug} company={company.id} canManage={canManage} person={person} stored={data} asked={readAt}/></>;
  // The Business lines (#1157) are every Role's to read and an Administrator's alone to add; the lines are the Engine's,
  // read by the browser after the page is drawn (ADR 0030).
  case 'lines': return <><Head title={t('settingsLines')} info={t('settingsLinesSub')}/><BusinessLines company={company.id} owner={owner} asked={readAt}/></>;
  // The saved sign-ins are an Administrator's alone (#5403).
  case 'sign-ins': return <><Head title={t('settingsSignIns')} info={t('settingsSignInsSub')}/><SavedSignIns company={company.id} asked={readAt}/></>;
  // The tools' keys are an Administrator's alone (#1132).
  case 'tools': return <><Head title={t('settingsToolKeys')} info={t('settingsToolKeysSub')}/><ToolKeys company={company.id} asked={readAt}/></>;
  // The Add-ons are an Administrator's alone (#1367).
  case 'addons': return <><Head title={t('settingsAddons')} info={t('settingsAddonsSub')}/><AddonsSection company={company.id} companyName={company.name} initial={data.rows} available={data.available} installOwner={installOwner} bySource={data.bySource}/></>;
  // Backup is the install owner's alone (#33, #917).
  case 'backup': return <BackupSection t={t}/>;
  // About (#616) is every Role's: the version this image was built as, and the notes and licenses it ships.
  case 'about': return <AboutSection t={t} locale={locale} version={data.version??undefined} entries={data.notes} inAll={data.notesInAll} writer={canWrite}/>;
  // The Company's Providers, list and details (#617), then the defaults every Agent starts with and speech-to-text below
  // the list, as the approved Providers layout puts them (spec #610).
  case 'models': return <><Head title={t('settingsModels')} info={t('settingsModelsSub')}/>{ro}
   <ModelsParts company={company.id} companyName={company.name} owner={owner} names={data.names} order={data.order} defaultEffort={data.defaultEffort} asked={readAt}/></>;
 }
}

function CompanySection({t,company,person,owner,ro,data:{solo,count,details,readAt}}:{t:T,company:{id:string,name:string},person:string,owner:boolean,ro:ReactNode,data:SettingsSectionData<'company'>}) {
 const name=<section className="dp-sec" aria-labelledby="co-h-name"><Label id="co-h-name">{t('settingsCompanyName')}</Label>
  <div className="panel-card set-card">{owner?<div className="set-field"><label className="sr-only" htmlFor="co-name">{t('settingsCompanyName')}</label>
   {/* Only the Owner renames the Company (#26); the server checks it again. Other Roles read the name. */}
   <CompanyName key={company.id} company={company.id} name={company.name}/></div>
   :<p className="ro-text"><bdi>{company.name}</bdi></p>}</div></section>;
 const mode=<section className="dp-sec" aria-labelledby="co-h-mode"><Label id="co-h-mode">{t('settingsMode')}</Label>
  <div className="panel-card"><div className="panel-row"><span className="panel-row__icon"><SettingsIcon name={solo?'user':'team'}/></span><span className="panel-row__text">
   <span className="panel-row__t">{solo?t('settingsModeAlone'):t(...counted('settingsModeTeam',count))}</span></span></div></div></section>;
 // Every Agent gets one fixed set of tools (ADR 0018): what they are, and that publishing and spending still wait for a
 // person, is the section's read-only value, not help (#614).
 const tools=<section className="dp-sec" aria-labelledby="co-h-tools"><Label id="co-h-tools">{t('agentToolsTitle')}</Label>
  <div className="panel-card"><div className="panel-row"><span className="panel-row__icon"><SettingsIcon name="cpu"/></span><span className="panel-row__text"><span className="panel-row__t" id="co-tools">{t('agentToolsHint')}</span></span></div></div>
  {/* The Company's work sandbox not answering (#398), read by the browser from its own Engine (#898). */}
  <SandboxNote company={company.id} asked={readAt}/>
 </section>;
 // The Company's details and its AI switch (#3704): every Member reads them, only the Administrator changes them.
 const detailed=details?<CompanyProfile key={company.id} company={company.id} person={person} companyName={company.name} details={details} owner={owner}/>:<section className="dp-sec" aria-labelledby="co-h-details"><Label id="co-h-details">{t('companyDetails')}</Label><div className="panel-card"><p className="panel-empty" role="alert">{t('companyDetailsUnread')} <SettingsReadAgain/></p></div></section>;
 return <><Head title={t('settingsCompany')} info={t('settingsCompanySub')}/>{ro}{name}{detailed}<CompanyArchive company={company.id} owner={owner} asked={readAt}/>{mode}{tools}</>;
}

// The Company's Members on their own page (#612): who is in the team, which Agents each one sees, and each one's Role and
// removal (#1351), for an Administrator or a Manager; the names and Roles for anyone else; the change log of the Members for
// a Contributor and up in a team (#3995); and, for a Company worked alone, the Owner's invitation to the first one.
function MembersSection({t,company,data,slug,userId,owner,ro}:{t:T,company:{id:string,name:string},data:SettingsSectionData<'members'>,slug:string,userId:string,owner:boolean,ro:ReactNode}) {
 const members=data.members??[], agents=data.agents??[], ended=data.ended??[], links=data.links??[], joined=data.joined??[], candidates=data.candidates??[];
 const count=members.length;
 const table=<section className="dp-sec" aria-labelledby="co-h-mem"><Label id="co-h-mem" info={t('settingsTeamHint')}>{t('settingsMembersAgents')}</Label><div className="ta sov-ta">
  <SettingsTeamTable company={company.id} members={members} ended={ended} links={links} joined={joined} agents={agents} allowed={new Set(data.access)} userId={userId} owner={owner} candidates={candidates}/>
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
 const assistantsPanel=data.assistants&&<CompanyAssistants company={company.id} assistants={data.assistants.all}/>;
 return <><Head title={t('members')}/>{ro}{data.solo?<>{invite}{assistantsPanel}</>:<>{data.access?table:list}{assistantsPanel}{data.audit&&<MemberChangeLog t={t} audit={data.audit.entries} count={data.audit.count} slug={slug} names={names}/>}<LeaveCompany company={company.id} companyName={company.name} lastAdministrator={members.filter(member=>roleAtLeast(member.role,'owner')).length<=1&&members.some(member=>member.person_id===userId&&roleAtLeast(member.role,'owner'))}/></>}</>;
}

function AccountSection({t,slug,userId,company,role,data:{personName,note,choices,planBoard,push,assistants,usesUnread}}:{t:T,slug:string,userId:string,company:{id:string,name:string},role:string,data:SettingsSectionData<'account'>}) {
 const roleName=roleOrder.some(name=>name===role)?t(role):'', canWrite=roleAtLeast(role,'contributor');
 const administrator=roleAtLeast(role,'owner');
 return <><Head title={t('settingsAccount')} info={t('settingsAccountSub')}/>
  <div className="panel-card">
   <div className="panel-row"><PersonFace person={userId} name={personName} className="me__av sov-av"/><span className="panel-row__text"><span className="panel-row__t"><bdi>{personName}</bdi></span><span className="panel-row__d">{roleName} · <bdi>{company.name}</bdi></span></span></div>
   <div className="panel-row"><span className="panel-row__icon"><SettingsIcon name="shield"/></span><span className="panel-row__text"><span className="panel-row__t">{t('settingsYourRole',roleName)}</span>{roleDescription[role]&&<span className="panel-row__d">{t(roleDescription[role])}</span>}</span></div>
  </div>
  {assistants===null
   ?canWrite&&<section className="dp-sec" aria-labelledby="sov-assistants"><h4 className="dp-label" id="sov-assistants">{t('settingsAssistants')}</h4><div className="panel-card"><p className="panel-empty" role="alert">{t('settingsAssistantsUnread')} <SettingsReadAgain/></p></div></section>
   :<AssistantsWithAccess assistants={assistants} usesUnread={usesUnread} canSetUp={canWrite}/>}
  <DensityChoice/>
  <DeviceAppSwitch slug={slug}/>
  <BehaviourChoices person={userId} initial={choices}/>
  {/* This browser's notifications (#4439): the Plan board's, an Administrator's alerts, and an Agent's answers (#5081) to anyone. */}
  {(planBoard||push)&&<DeviceNotifications slug={slug} alerts={administrator} person={userId} answers={push?choices?.answersTold??null:undefined}/>}
  {/* The person's own Plan board choices (#3418), where this Company has the Plan board on. */}
  {planBoard&&<PlanBoardChoices slug={slug} person={userId}/>}
  <MemberNote company={company.id} person={userId} note={note}/>
  <PasswordSettings variant="page"/>
  <LeaveAccount/></>;
}
