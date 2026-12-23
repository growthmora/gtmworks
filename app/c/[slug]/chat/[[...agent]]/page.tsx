import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { i18n } from '@/lib/i18n.mjs';
import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import Page from '@/app/page-frame';
import { isNewFor, orderAgents } from '@/lib/sidebar.mjs';
import { madeColumns, madeOf } from '@/lib/agent-made';
import { isRoleId, newAgentStart, readyRoleLooks, readyRoleNames, readyRoles } from '@/lib/ready-roles';
import { readyRoleMarks } from '@/lib/ready-role-marks';
import { emptyChatFacts, type EmptyChatFacts } from '@/lib/empty-chat.mjs';
import { agentDetails } from '@/app/agent-details-server';
import { panelCookies } from '@/lib/panel-cookies';
import { companyHasModel } from '@/lib/provider-keys.mjs';
import { readCompanyProviderLimits } from '@/lib/provider-limit';
import { openOnVisit } from '@/lib/lead-opening.mjs';
import { createClient } from '@supabase/supabase-js';
import { supabaseConfig } from '@/lib/supabase-config';
import AgentChat from './agent-chat';
import type { EmptyChat } from '@/app/agent-empty-chat';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// One of the Company's Agents as this page reads it, the details' `made` columns included.
type AgentRow={id:string,connection_id:string,name:string,is_default:boolean,created_at?:string|null,requested_by?:string|null,requester?:unknown};

// Opening an Agent: its empty Conversation (design-reference: emptyChatHTML). Without an id it is the main Agent, Lead.
// The first message starts the Conversation and the page moves to it. "New agent" opens it as ?new=agent (#13): for
// the Owner, Lead's chat ready to type, with a hint line; no form. ?new=ready opens the ready-made gallery over it (#14).
// Only the Owner adds an Agent (decision 0074, point 8): any other Member at either address gets Lead's ordinary chat,
// with no hint line and no gallery (#1012). The server decides it, as the database decides who may write.
// ?tab=<key> opens the details on that tab.
export default async function AgentChatPage({params,searchParams}:{params:Promise<{slug:string,agent?:string[]}>,searchParams:Promise<{new?:string,tab?:string,first?:string,invites?:string,project?:string,role?:string,back?:string,say?:string,q?:string,cat?:string}>}) {
 const {t}=i18n(); const {slug,agent:parts}=await params; const {new:mode,tab,first,invites,project,role:pickedRole,back,say,q:askedQuery,cat:askedCategory}=await searchParams;
 const db=await supabase(); const reader=await companyReader(slug);
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/chat${parts?.length?`/${parts.join('/')}`:''}`)}`);
 const {user,company,person,role}=reader;
 if(reader.removed) redirect(removedHref(reader.removed));
 // A new Conversation in one of the opened Agent's projects (#1497): the Engine's own id, checked again on the send.
 const inProject=parts&&typeof project==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(project)?project:null;
 if(!company||(parts&&(parts.length!==1||!isUuid(parts[0])))) notFound();
 const {data:agents}=await db.from('hermes_agents').select(`id,connection_id,name,is_default,${madeColumns}`).eq('company_id',company.id).order('name');
 const visible=orderAgents((agents||[]) as AgentRow[]);
 const agent=parts?visible.find(a=>a.id===parts[0]):visible.find(a=>a.is_default)||visible[0];
 if(parts&&!agent) notFound();
 // Any Member but a Viewer may write (#287); the database decides, as it does for every send.
 const writer=reader.canWrite;
 const owner=roleAtLeast(role,'owner');
 // Only the Owner opens Lead's chat for a new Agent and the gallery: no other Member asks for one (#1012).
 const newAgent=(mode==='agent'||mode==='ready')&&!!agent?.is_default&&!!writer&&owner;
 const alone=company.work_mode==='alone';
 // Which empty chat an Agent shows this reader (#170; lib/empty-chat.mjs reads it): the active Owners are read once, for
 // a Member told whom to ask for an Agent on a fresh Lead's chat, or reading the main Agent's empty chat, and a refused read fails the page.
 // The details are started beside it, since either may be drawn first.
 const main=!!agent?.is_default, fresh=main&&visible.length===1;
 const asks=!owner&&fresh&&!!writer;
 const factsRead=agent?emptyChatFacts(db,{company:company.id,agent:agent.id,me:user.id,main,fresh,alone,owner,asks}):Promise.resolve(null);
 const detailsRead=agent?agentDetails(db,{company:company.id,companyName:company.name,agent:agent.id,name:agent.name,slug,me:user.id,role,tab}):Promise.resolve(null);
 // A Company with no model at all says so above the composer before anyone writes (#422); only a writer has a composer,
 // and only a read that tells "none" for certain draws the line.
 const modelRead=agent&&writer?companyHasModel(db,{company:company.id}).catch(()=>null):Promise.resolve(null);
 // The provider limit and reset the Engine reports, so the gallery and the composer say it before a press (#3997).
 const limitsRead=agent&&writer?readCompanyProviderLimits(db,{company:company.id}).catch(()=>null):Promise.resolve(null);
 // #434: on a Company with a model and no Conversation yet, the Owner opening Lead finds the first Conversation, which
 // Lead opened with its questions (lib/lead-opening.mjs). The database opens it once per Company; any later visit draws
 // the empty chat. Without a model the #422 notice shows instead, and the opening waits for one. The Owner's empty
 // Conversation from first run is opened the same way (app/c/[slug]/conversations/[id]/page.tsx). Until anyone writes,
 // a visit goes back to the opening, so one written by a link's prefetch (which renders this page too) is still found.
 // A visit asking for a project is for a new Conversation there, so it never moves to the opening.
 // A visit that brings a learning command to write (#3707, lib/said-command.mjs) is for a new Conversation too.
 if(agent&&owner&&main&&!mode&&!inProject&&!say) {
  const opened=await openOnVisit(createClient(supabaseConfig.url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}}),
   {model:modelRead,company:company.id,person:user.id,owner:person?.name||'',lead:agent.name,companyName:company.name});
  // The reads already on their way are not awaited once the page moves.
  if(opened) { factsRead.catch(()=>{}); detailsRead.catch(()=>{}); limitsRead.catch(()=>{}); redirect(`/c/${slug}/conversations/${opened}${first?`?first=${encodeURIComponent(first)}${invites?`&invites=${encodeURIComponent(invites)}`:''}`:''}`); }
 }
 const facts=await factsRead;
 const askOf=asks?facts?.owners??[]:null;
 const emptyOf=(own:EmptyChatFacts,row:AgentRow):EmptyChat=>own.state==='known'?{state:'known',example:null}
  :own.state==='fresh'?{state:'fresh'}
  :own.state==='main'?{state:'main',reader:own.reader,owners:own.owners}
  :{state:'new',works:own.works,...newAgentStart(),made:madeOf(row,user.id)};
 const empty:EmptyChat=!agent||!facts?{state:'known',example:null}:emptyOf(facts,agent);
 // The picker offers every Agent this reader sees (#171; design-reference: visibleAgents), so an Agent's empty chat can
 // become any of theirs with no navigation: each one's state is read beside the opened Agent's and handed to the client,
 // and its details when it is picked (#769). Only an Agent this reader already writes to shows the picker, so the others are read only then.
 const pickers=empty.state==='known'?await Promise.all(visible.map(async row=>{
  const opened=row.id===agent?.id;
  const own=opened&&facts?facts:await emptyChatFacts(db,{company:company.id,agent:row.id,me:user.id,main:!!row.is_default,fresh:false,alone,owner,asks:false});
  return {agent:{id:row.id,connection_id:row.connection_id,name:row.name,main:row.is_default,made:madeOf(row,user.id)},
   // Only the opened Agent's details are read here; another Agent's are read when it is picked (#769).
   empty:opened?empty:emptyOf(own,row),details:opened?await detailsRead:null};
 })):null;
 const details=pickers?pickers.find(choice=>choice.agent.id===agent?.id)?.details??null:await detailsRead;
 // The roles the reader already asked Lead for, or had an Agent made from, as the Engine holds them (#2983).
 const [looks,marks]=mode==='ready'&&newAgent&&agent?await Promise.all([readyRoleLooks(db,company.id),readyRoleMarks(db,{company:company.id,lead:agent.id,person:user.id})]):[{},{}];
 // The search box opens the gallery on one role (?role=, #3075). A card a new chat's "@" named (`back=chat`, #3238)
 // closes back to that chat, whose box still holds its words.
 const query=typeof askedQuery==='string'?askedQuery.slice(0,200):null;
 const category=askedCategory==='ads'||askedCategory==='content'||askedCategory==='numbers'||askedCategory==='code'?askedCategory:null;
 const gallery=mode==='ready'&&newAgent?{company:company.name,person:user.id,alone,roles:readyRoles(alone,looks),marks,picked:isRoleId(pickedRole)?pickedRole:null,back:back==='chat',query,category}:null;
 const detailsOpen=(await cookies()).get(panelCookies.details)?.value!=='0';
 // Another project, or none, is another new Conversation: the chat starts again, with no Agent picked from its chips and
 // no Conversation id kept from a send that failed in the one before.
 return <Page title={t('chats')} agent={agent?.id}>
  <main className="convo-page h-full"><AgentChat key={inProject??''} project={inProject} slug={slug} lead={visible.find(row=>row.is_default)?.id??null} company={company.id} agent={agent?{id:agent.id,connection_id:agent.connection_id,name:agent.name,main:agent.is_default,made:madeOf(agent,user.id)}:null} details={details} writer={!!writer} team={company.work_mode==='team'} empty={empty} newAgent={newAgent} askOf={askOf} gallery={gallery} isNew={!!agent&&isNewFor(agent,user.id)} agents={pickers??[]} roles={!inProject&&owner&&writer&&agent?.is_default?readyRoleNames():undefined} first={first==='alone'||first==='team'?first:undefined} invites={Number.parseInt(invites||'0',10)||0} noModel={await modelRead===false?{owner}:null} providerLimit={await limitsRead.then(limits=>limits?{limits,owner}:null)} importable={!inProject} detailsOpen={detailsOpen}/></main>
 </Page>;
}

