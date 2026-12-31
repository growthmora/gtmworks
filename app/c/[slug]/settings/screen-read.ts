import { headers } from 'next/headers';
import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import { companyPageReads } from '@/lib/company-page-reads';
import { companyLooks, type CompanyLooks } from '@/lib/agent-looks';
import { agentFaceStates } from '@/lib/agent-face-states';
import { renderOf } from '@/lib/open-turns-read.mjs';
import { legacyAgentHref } from '@/lib/agent-page.mjs';
import { pageReadAt, pickSection, refusedSection, type SettingsSection } from '@/lib/settings-sections.mjs';
import { readOnlyNote } from '@/lib/settings-read-only.mjs';
import { keptForPage } from '@/lib/settings-kept-section.mjs';
import { orderAgents } from '@/lib/sidebar.mjs';
import { orderMembers, roleAtLeast } from '@/lib/member-roles.mjs';
import { membersToldApart } from '@/lib/same-name.mjs';
import { addablePeople } from '@/lib/addable-people.mjs';
import { mustRead } from '@/lib/read-failed';
import { readWhole } from '@/lib/read-whole.mjs';
import { pickPart } from '@/lib/company-knowledge.mjs';
import { readStoredLearning } from '@/lib/company-learning.mjs';
import { readCompanyEffort } from '@/lib/company-effort.mjs';
import { effortDefault } from '@/lib/engine-effort.mjs';
import { readProviderNames } from '@/lib/provider-names.mjs';
import { readProviderOrder } from '@/lib/provider-order.mjs';
import { engineOf } from '@/lib/company-engine.mjs';
import { companyProfile } from '@/lib/agent-toolsets.mjs';
import { companyLogoHref } from '@/lib/company-logo-href';
import { photoHref } from '@/lib/person-profile.mjs';
import { voicePreferencesRead } from '@/lib/voice-preferences.mjs';
import { outsideAssistantGrants, outsideAssistantUses, companyOutsideAssistants } from '@/lib/outside-assistant.mjs';
import { addonsBySource, type AddonRow } from '@/lib/addons.mjs';
import { planBoardOn, planBoardRuns } from '@/lib/plan-board-gate.mjs';
import { pushInstall } from '@/lib/push-devices.mjs';
import { shippedWhatsNew } from '@/lib/whats-new.mjs';
import { givenOnce, type ScreenRead } from '@/lib/screen-read';
import type { MemberAudit } from '@/app/member-change-log';
import type { TeamEndedInvitation, TeamLink, TeamMember } from '@/app/team-table';
import type { LiveJoin } from '@/app/members-live';

// What Settings is drawn from (#5786, docs/agents/screen-reads.md): one read of its frame, which stays while a person
// moves between its sections, and one of the section the address opens, which asks for that section alone. Both take the
// values of the page's address, so the page asks them together, and each has its route: GET /api/screens/settings and
// GET /api/screens/settings-section.
const names=['section','agent','period','part','app','signin','skill','tab','routine'] as const;
export type SettingsQuery={[name in typeof names[number]]?:string};
type Asked={slug:string,query:SettingsQuery};

/** The address's values, as both routes are asked with them and the page takes them. */
export const settingsAsked=(slug:string,asked:URLSearchParams):Asked=>({slug,query:Object.fromEntries(names.flatMap(name=>{ const value=givenOnce(asked,name); return value===undefined?[]:[[name,value]]; }))});

// The reader both reads are for, or where they are sent instead.
async function settingsReader({slug,query}:Asked) {
 // An Agent's settings live on its own page (#4130): an old address opens its Settings, Memory or Advanced settings there.
 const legacy=legacyAgentHref(slug,query);
 if(legacy) return {kind:'go' as const,to:legacy};
 const [db,reader]=await Promise.all([supabase(),companyReader(slug)]);
 // Signed out (a session that ran out while a page stayed open, a link): sign in, then back to these Settings with their
 // own state (section, agent, period) kept.
 if(!reader) {
  const kept=new URLSearchParams((['section','agent','period','routine','app','tab'] as const).flatMap(name=>query[name]===undefined?[]:[[name,query[name]]])).toString();
  return {kind:'go' as const,to:`/sign-in?next=${encodeURIComponent(`/c/${slug}/settings${kept?`?${kept}`:''}`)}`};
 }
 if(reader.removed) return {kind:'go' as const,to:removedHref(reader.removed)};
 if(!reader.company) return {kind:'missing' as const};
 return {kind:'reader' as const,db,reader,company:reader.company};
}

export type SettingsFrameData={
 company:{id:string,name:string},role:string,installOwner:boolean,
 /** The Company's looks, for the faces Settings draws (#697). */
 looks:CompanyLooks,
};

/** What Settings' frame is drawn from, whichever section is open. */
export async function settingsFrame(asked:Asked):Promise<ScreenRead<SettingsFrameData>> {
 const of=await settingsReader(asked);
 if(of.kind!=='reader') return of;
 const {db,reader,company}=of;
 const looks=await companyLooks(db,company.id,(await companyPageReads(db,company.id))?.looks);
 return {kind:'screen',person:reader.user.id,data:{company:{id:company.id,name:company.name},role:reader.role,installOwner:reader.installOwner,looks}};
}

type Db=Awaited<ReturnType<typeof supabase>>;
// Who asks for a section, and what their Role lets them do in it. `solo`: the Company is worked alone (#10).
type SectionReader={db:Db,company:string,person:string,personName:string,role:string,owner:boolean,canManage:boolean,canWrite:boolean,solo:boolean,query:SettingsQuery};

// A read that fails leaves its part of Settings empty, and says so in the server's log.
const failed=<T,>(company:string,what:string,fallback:T)=>(failure:unknown):T=>{ console.error(`Settings: ${what} not read:`,company,(failure as {message?:string})?.message||'unknown error'); return fallback; };
type AgentRow={id:string,name:string,is_default:boolean};
// The Agents as a list draws them, the main Agent first; the caller says what a failed read is.
const agentRows=(db:Db,company:string)=>db.from('hermes_agents').select('id,name,is_default').eq('company_id',company).order('name');
const agentsOf=(rows:AgentRow[]|null):AgentRow[]=>orderAgents(rows||[]).map(({id,name,is_default}:AgentRow)=>({id,name,is_default}));
// Whether this Company has the Plan board on; a read that fails is a Company without it.
const hasPlanBoard=async(db:Db,company:string)=>planBoardRuns()&&await planBoardOn(db,company).catch(()=>false);

/** How many changes the Members' change log shows. A list cut here says so, and the Activity log holds every one of them. */
const changeLogShown=200;
// A row with the values named and no other: what a database function gives is chosen here, as a select chooses columns.
const only=<Row extends object,Key extends keyof Row>(row:Row,...keys:Key[])=>Object.fromEntries(keys.filter(key=>row[key]!==undefined).map(key=>[key,row[key]])) as Pick<Row,Key>;
// What a line of the change log says of a Member's row (app/member-change-log.tsx).
const auditShown=(row:Record<string,unknown>|null)=>row&&only(row,'role','agent_role','agent_name');

// The Members (#612). Each part only some Roles have is null for the others: alone (#10), an
// Administrator's first invitation is all there is.
async function membersSection({db,company,owner,canManage,canWrite,solo}:SectionReader) {
 const invites=solo?owner:canManage, logs=!solo&&canWrite;
 const [memberRows,agents,access,ended,links,joined,candidates,assistants,audit,lastActive,boards]=await Promise.all([
  // The Members and Agents this page lists: a read of them that failed is the error page with Try again, never a team of
  // nobody or Agents nobody sees (lib/read-failed.ts, #777).
  solo?null:db.from('members').select('person_id,role,people(name,username)').eq('company_id',company).is('removed_at',null).then(read=>membersToldApart(mustRead(read,'the Members')||[])),
  invites?agentRows(db,company).then(read=>agentsOf(mustRead(read,'the Agents'))):null,
  // Which Agents each Member sees (#15): every Member's switches, read by an Owner or a Manager to the last one: a switch
  // left out is drawn off for a Member who has the Agent.
  invites&&!solo?readWhole<{person_id:string,agent_id:string}>(()=>db.from('member_agent_access').select('person_id,agent_id').eq('company_id',company).order('person_id').order('agent_id')).then(read=>(mustRead(read,'the Agents each Member sees')||[]).map(row=>`${row.person_id}:${row.agent_id}`)):null,
  // Email invitations ended by the Invite link release (#953): listed as ended, never claimed, for an Administrator or a
  // Manager to read and make a link for that person instead.
  invites?db.from('member_invitations').select('id,email,role').eq('company_id',company).is('claimed_at',null).not('ended_at','is',null).order('created_at').then(({data})=>(data||[]) as TeamEndedInvitation[]):null,
  // Invite links still waiting for their Person (#951), read only for an Administrator: pending_invite_links checks that
  // Role again, and another Role asks for none.
  owner?db.rpc('pending_invite_links',{c:company}).then(({data})=>((data||[]) as unknown as TeamLink[]).map(link=>only(link,'id','label','role','made_by_name','ends_at','agents'))):null,
  // The links this Administrator made that a Person has joined with (#3993): read for the Members table's live update,
  // to tell them who arrived without a reload. A failed read leaves none; the next poll asks again.
  owner?db.rpc('invite_link_joins',{c:company}).then(({data})=>((data||[]) as unknown as LiveJoin[]).map(join=>only(join,'link','label','role','person_name'))):null,
  // The People an Administrator may add from another Company they administer (#952), for the Team table's add section.
  owner?addablePeople(db,company).catch(failed(company,'people from other Companies',[])) as Promise<{person_id:string,name:string,company:string}[]>:null,
  // The Members' Outside assistants (#2140, ADR 0051): read by an Administrator alone through a function that checks
  // that Role again. A failed read draws the panel as unread, never as "none".
  owner?companyOutsideAssistants(db,company).then(all=>({all:all&&all.map(one=>only(one,'person_id','person_name','client_id','assistant_name','granted_at','last_used_at'))})):null,
  // The Members' change log (#1351), the newest of it and how many there are, for a Contributor and up in a Company with a team, as row-level security
  // allows (#3995). A read that fails is null, said as unread rather than as an empty history, and logged.
  logs?db.from('member_audit').select('id,actor_id,actor_name,person_id,person_name,action,created_at,before_data,after_data',{count:'exact'}).eq('company_id',company).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(changeLogShown).then(({data,count,error})=>{
   if(error) return failed(company,'the Members\' change log',{entries:null,count:0})(error);
   const entries=((data||[]) as MemberAudit[]).map(entry=>({...entry,before_data:auditShown(entry.before_data),after_data:auditShown(entry.after_data)}));
   return {entries,count:count??entries.length};
  }):null,
  // When each Member was last active (#3704, public.member_activity): a read that fails leaves the times unknown ("not yet").
  solo?null:db.rpc('company_last_active',{c:company}).then(({data,error})=>new Map(error||!Array.isArray(data)?[]:(data as {person_id:string,last_active_at:string}[]).map(row=>[row.person_id,row.last_active_at]))),
  // How many Plan boards each Member is on (#3704): the Add-on's own table, read through public.company_board_counts, and only while the
  // Plan board is on for this Company; null draws no count at all, as a Company with no Plan board has no board to count.
  solo?null:hasPlanBoard(db,company).then(async on=>{
   if(!on) return null;
   const {data,error}=await db.rpc('company_board_counts',{c:company});
   return error||!Array.isArray(data)?null:new Map((data as {person_id:string,boards:number}[]).map(row=>[row.person_id,row.boards]));
  }),
 ]);
 const members=memberRows&&(orderMembers(memberRows as unknown as TeamMember[]) as TeamMember[]).map(({person_id,role,people})=>({person_id,role,people:people&&{name:people.name},last_active_at:lastActive?.get(person_id)??null,boards:boards?boards.get(person_id)??0:null}));
 return {solo,members,agents,access,ended,links,joined,candidates,assistants,audit};
}

// Your account (#612): the person's own rows alone.
async function accountSection({db,company,person,personName}:SectionReader) {
 const [note,grants,uses,planBoard,choices]=await Promise.all([
  // The person's own note for the Agents in this Company (RLS: nobody else reads it). Unread is null, never an empty note
  // whose save would replace the one they wrote.
  db.from('member_notes').select('note').eq('company_id',company).eq('person_id',person).maybeSingle().then(({data,error})=>error?null:String(data?.note||'')),
  // The person's Outside assistants (#2134, ADR 0051): the grants from Supabase Auth, and when each last acted from
  // gtmworks's own row. A failed read of the grants draws the section as unread, never as "none"; a failed last-use read
  // still lists them, so Revoke stays available, and says the last use is unknown.
  outsideAssistantGrants(db),
  outsideAssistantUses(db,person),
  hasPlanBoard(db,company),
  // The person's own Reduce motion, Show suggested actions (#3704) and When an Agent answers (#5081); a read that fails draws the part as unread.
  db.from('people').select('reduce_motion,show_suggestions,answers_told').eq('id',person).maybeSingle().then(({data,error})=>error||!data?null:{reduceMotion:data.reduce_motion===true,showSuggestions:data.show_suggestions!==false,answersTold:data.answers_told!==false}),
 ]);
 return {personName,note,planBoard,choices,push:pushInstall()!==null,
  assistants:grants&&grants.map(grant=>({id:grant.client.id,name:grant.client.name,granted_at:grant.granted_at,last_used_at:uses?.get(grant.client.id)||null})),usesUnread:grants!==null&&uses===null};
}

// The Company knowledge's chosen part as gtmworks stores it (#27): its last edit (`false` when it could not be read) and
// the Agents the reader sees; the text is the Engine's.
async function knowledgeSection({db,company,query}:SectionReader) {
 const part=pickPart(query.part);
 const [{data:edit,error},{data:agents}]=await Promise.all([
  db.from('company_log').select('actor_id,actor_name,created_at').eq('company_id',company).eq('action','company_knowledge_changed').eq('details->>part',part).order('id',{ascending:false}).limit(1).maybeSingle(),
  agentRows(db,company)]);
 if(error) console.error('Company knowledge: last edit not read:',company,error.message);
 // Who edited it is named as they are named now, so a name changed on Your profile shows here too (#3418); the log's
 // own name stays for a person the reader no longer sees.
 const actor=edit?.actor_id as string|null|undefined;
 const {data:now}=actor?await db.from('people').select('name').eq('id',actor).maybeSingle():{data:null};
 return {part,edit:error?false as const:edit?{actor_id:actor??null,actor_name:(now?.name as string|undefined)||edit.actor_name as string|null,created_at:edit.created_at as string}:null,agents:agentsOf(agents)};
}

// How many of the release notes About shows; the earlier ones open from one row below them.
const shownNotes=5;
// A section whose every value is the frame's, or the Engine's.
const nothingStored=async()=>({});

// What gtmworks stores of each section, each read on its own. Every read here is the database's (ADR 0030), and those of
// one section start at once, so the page waits for its slowest and never for the sum of them (#1565). Every part the
// Engine backs (usage, learning, Routines, the work sandbox, the voice, the apps, the models, the keys) is read by the
// browser after the page is drawn (#898, app/settings-part-read.tsx): no section waits on the Engine.
const sections={
 company:async({db,company,solo}:SectionReader)=>{
  const [count,details]=await Promise.all([
   // The team's size, for the page's way of working line; the people themselves are on Members (#612).
   solo?0:db.from('members').select('person_id',{count:'exact',head:true}).eq('company_id',company).is('removed_at',null).then(({count})=>count??0),
   // The Company's short name, website, description, logo and AI switch (#3704); a read that fails draws the part as unread.
   db.from('companies').select('short_name,website,description,logo,ai_enabled').eq('id',company).maybeSingle().then(({data,error})=>error||!data?null:{shortName:(data.short_name as string|null)??'',website:(data.website as string|null)??'',description:(data.description as string|null)??'',logo:companyLogoHref(company,data.logo as string|null),ai:data.ai_enabled!==false}),
  ]);
  return {solo,count,details};
 },
 members:membersSection,
 knowledge:knowledgeSection,
 lines:nothingStored,
 // The Add-ons page (#1367): the catalogue as the database reads it for this Company, null when unread.
 addons:async({db,company}:SectionReader)=>({rows:await db.rpc('company_addons',{c:company}).then(({data,error})=>error||!Array.isArray(data)?null:(data as AddonRow[]).map(row=>only(row,'addon','on','removed','erasing','version','state','changedAt'))),available:planBoardRuns(),bySource:addonsBySource(process.env.GTMWORKS_VERSION)}),
 // The Agents the page lists, each with its state for this reader, read in one call as the sidebar reads it (#699).
 agents:async({db,company}:SectionReader)=>{
  const [agents,faces]=await Promise.all([agentRows(db,company).then(read=>agentsOf(mustRead(read,'the Agents'))),headers().then(given=>agentFaceStates(db,company,undefined,renderOf(given)))]);
  return {agents:agents.map(agent=>({...agent,state:faces.of(agent.id).state}))};
 },
 // What the database holds of Learning (#28): its Agents, drawn before the Engine's learned Skills arrive (#898). A read that fails leaves the section's own unread lines.
 learning:async({db,company}:SectionReader)=>({stored:await readStoredLearning(db,{company}).catch(()=>({state:'failed' as const,agents:null}))}),
 routines:nothingStored,
 // The Engine's API address for the section's Editors and the API (#3707): the address alone, never its key.
 apps:async({company}:SectionReader)=>{ const engine=await engineOf(company).catch(()=>null); return {engineApi:engine?`${engine.address.replace(/\/$/,'')}/p/${companyProfile(company)}/v1`:null}; },
 'sign-ins':nothingStored,
 // What gtmworks stores of the Providers: their names, the Owner's order of them and which are switched off (#619, null
 // when unread), and the default thinking level for a new Agent (#3986; one unread shows the reference's Medium).
 models:async({db,company}:SectionReader)=>{
  const [names,order,effort]=await Promise.all([readProviderNames(db,company),readProviderOrder(db,company),readCompanyEffort(db,company)]);
  return {names,order,defaultEffort:effort??effortDefault};
 },
 voice:nothingStored,
 tools:nothingStored,
 usage:nothingStored,
 // The main Agent, whose page the list of capabilities opens; every Member sees it.
 capabilities:async({db,company}:SectionReader)=>{ const main=agentsOf((await agentRows(db,company)).data).find(agent=>agent.is_default); return {main:main?{id:main.id,name:main.name}:null}; },
 hermes:nothingStored,
 backup:nothingStored,
 // The person's own name, username, bio and photo (#3418), their own row alone. A read that fails draws the section as
 // unread, never as an empty name a save would then send.
 profile:async({db,person}:SectionReader)=>({profile:await db.from('people').select('name,username,bio,photo').eq('id',person).maybeSingle().then(({data,error})=>error||!data?null:{person,name:String(data.name||''),username:data.username as string|null,bio:data.bio as string|null,photo:photoHref(person,data.photo as string|null)})}),
 account:accountSection,
 // A Member's own voice preferences (#1481): their own row's three overrides, none until they choose.
 // A read that fails draws no choices: a save sends all three, so one made over values never read would clear the others.
 'your-voice':async({db,person}:SectionReader)=>({preferences:voicePreferencesRead(await db.from('people').select('voice_longest_recording,voice_turn_end,voice_thinking_sound').eq('id',person).maybeSingle())}),
 // The version this image was built as, and the newest notes it ships with how many there are.
 about:async()=>{ const notes=shippedWhatsNew(); return {version:process.env.GTMWORKS_VERSION??null,notes:notes.slice(0,shownNotes),notesInAll:notes.length}; },
} satisfies Record<SettingsSection,(reader:SectionReader)=>Promise<object>>;

/** What one section stores and draws, by its name. */
export type SettingsSectionData<Name extends SettingsSection>={
 section:Name,
 /** The message key of the section the address asked for, when it is not this person's (#3402): named above the one opened. */
 refused:string|null,
 /** The message key of the note on who changes this section (#3404), for a reader who only looks; null for the others. */
 readOnly:string|null,
 /** When these reads started: a part the Engine backs, and a save, are each set against it. */
 readAt:number,
 /** What the web process kept of this section's parts for this reader (#2477): drawn with the page, never fetched after it. */
 kept:Awaited<ReturnType<typeof keptForPage>>,
}&Awaited<ReturnType<typeof sections[Name]>>;
export type OpenedSection={[Name in SettingsSection]:SettingsSectionData<Name>}[SettingsSection];

/** What the section the address opens is drawn from: the one it names when this person may open it, else their first. */
export async function settingsSection(asked:Asked):Promise<ScreenRead<OpenedSection>> {
 const readAt=pageReadAt();
 const of=await settingsReader(asked);
 if(of.kind!=='reader') return of;
 const {db,company,reader:{user,person,role,installOwner,manage,canWrite}}=of; const {query}=asked;
 const section=pickSection(query.section,role,installOwner);
 const reads:SectionReader={db,company:company.id,person:user.id,personName:person?.name||user.email||'',role,owner:roleAtLeast(role,'owner'),canManage:manage,canWrite,solo:company.work_mode==='alone',query};
 const [kept,own]=await Promise.all([keptForPage(db,{company:company.id,person:user.id,role,section}),sections[section](reads)]);
 return {kind:'screen',person:user.id,data:{section,refused:refusedSection(query.section,role,installOwner),readOnly:manage?null:readOnlyNote(section),readAt,kept,...own} as OpenedSection};
}
