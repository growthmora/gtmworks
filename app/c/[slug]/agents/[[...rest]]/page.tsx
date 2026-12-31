import '@/app/log.css';
import '@/app/settings.css';
import '@/app/agents-place.css';
import type { ReactNode } from 'react';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import Link from '@/lib/link';
import { i18n } from '@/lib/i18n.mjs';
import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import { mustRead } from '@/lib/read-failed';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { agentFaceStates, faceStateWords } from '@/lib/agent-face-states';
import { renderOf } from '@/lib/open-turns-read.mjs';
import { agentPageAddress, agentPageHref, type AgentPageTab } from '@/lib/agent-page.mjs';
import { capabilities, heldAnchor } from '@/lib/engine-capabilities.mjs';
import { orderAgents } from '@/lib/sidebar.mjs';
import { settingsHref, pageReadAt, agentToolsAnchor } from '@/lib/settings-sections.mjs';
import { madeColumns, madeOf } from '@/lib/agent-made';
import { isNewFor } from '@/lib/sidebar.mjs';
import Page from '@/app/page-frame';
import { SharedFace, SharedState } from '@/app/sidebar-live';
import { AgentAboutLine, AgentAboutText } from '@/app/agent-about-text';
import { DetailsFace } from '@/app/agent-look-window';
import { MadeLine, OpenedMark } from '@/app/agent-made';
import { AgentMissingMeta, AgentMissingNote } from '@/app/agent-missing';
import { agentDetails } from '@/app/agent-details-server';
import { detailsParts } from '@/app/agent-details-drawn';
import { Empty } from '@/app/agent-details-tabs';
import { AgentPageTabs } from '@/app/agents-place-tabs';
import { AgentsList } from '@/app/settings-agents-list';
import { AgentMemoryWorks } from '@/app/agent-memory-works';
import { AgentLearning } from '@/app/agent-learning';
import { lastChatWith } from '@/lib/last-chat';
import { AgentSettingsGroups } from '@/app/agent-settings-groups';
import { AdvancedSettingsPart } from '@/app/settings-agent-advanced';
import { AgentPlugins } from '@/app/agent-plugins';
import { AgentToolsetsPart } from '@/app/settings-agent-tools';
import { AgentSafety } from '@/app/agent-safety';
import { AgentWebhooks } from '@/app/agent-webhooks';
import { PermissionsPart, SkillsPart } from '@/app/settings-agent-parts';
import { AgentSaveBar } from '@/app/settings-lazy';
import { AgentStop } from '@/app/agent-stop';
import { AgentDraftGuard } from '@/app/agent-draft-guard';
import { SettingsIcon } from '@/app/settings-icons';
import { ReadRegion } from '@/app/settled';
import { PageIcon } from '@/app/c/[slug]/log/icons';
import { ExportAgent, ImportAgent } from '@/app/agent-copy';
import { named } from '@/lib/bidi';

type Agent={id:string,connection_id:string,name:string,is_default:boolean,created_at:string|null,requested_by:string|null,requester_opened_at:string|null,requester:unknown};
type T=import('@/lib/i18n.mjs').I18n['t'];

// The Agents place (#3707; design-reference-layout: app/agents.js): the rail's Agents opens the list of the Agents the
// reader works with, and each opens its page, with its nine tabs at their own addresses (lib/agent-page.mjs). Every part
// is the one gtmworks already draws in the details panel and in Settings, so each thing is shown and changed in one way
// wherever it appears; what the Engine keeps is read by the browser after the page is drawn (ADR 0030), and every change
// goes through the server action or route that checks the Role again. Row-level security gives a Viewer only the Agents
// they work with (public.can_see_agent), so an Agent they do not see has no page.
export default async function AgentsPlace({params,searchParams}:{params:Promise<{slug:string,rest?:string[]}>,searchParams:Promise<{view?:string}>}) {
 const {slug,rest}=await params; const asked=await searchParams;
 const address=agentPageAddress(rest);
 if(!address) notFound();
 const reader=await companyReader(slug);
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(agentPageHref(slug,address.agent,address.tab))}`);
 const {user,company,role}=reader; if(reader.removed) redirect(removedHref(reader.removed)); if(!company) notFound();
 const {t}=i18n();
 const db=await supabase();
 const [rows,faces]=await Promise.all([
  db.from('hermes_agents').select(`id,connection_id,name,is_default,${madeColumns}`).eq('company_id',company.id).order('name').then(read=>mustRead(read,'the Agents')),
  headers().then(given=>agentFaceStates(db,company.id,undefined,renderOf(given))),
 ]);
 const agents=orderAgents((rows||[]) as Agent[]);
 const owner=roleAtLeast(role,'owner'), canManage=roleAtLeast(role,'manager'), canWrite=roleAtLeast(role,'contributor');
 const main=agents.find(agent=>agent.is_default);
 if(!address.agent) {
  // One time for every tile, so they share one read of the Agents' profiles.
  const readAt=pageReadAt();
  // Only an Administrator adds an Agent, by asking the main Agent for one (#1012).
  const ask=owner&&main?<Link className="ag-head-btn" href={`/c/${slug}/chat?new=agent`} aria-label={t('settingsAskLead',main.name)}><SettingsIcon name="chat"/><span className="ag-head-btn__t">{named(t,'settingsAskLead',main.name)}</span></Link>:undefined;
  // An Administrator imports an Agent exported from another Company (#3998); every other Role is offered no control.
  const listActions=owner?<><ImportAgent slug={slug} company={company.id}/>{ask}</>:undefined;
  // The head says how many Agents there are beside its title (design-reference-layout: agents.js head).
  const heading=<div className="heading m-0 min-w-0 flex items-center gap-1"><h1 className="page-title">{t('teamAgents')}</h1><span className="ag-head__count num">{agents.length}</span></div>;
  return <Page title={t('teamAgents')} holds={{agents:'list'}} heading={heading} actions={listActions}><main className="content ag-page"><div className="ag-in">
   <AgentsList id="ag-list" empty={<Empty text={t('conversationNoAgent')}/>} grid={t('teamAgents')}
    agents={agents.map(agent=>{const state=faces.of(agent.id).state; return {id:agent.id,name:agent.name,main:!!agent.is_default,state,stateWords:t(faceStateWords[state]),row:<li>
    <Link className="ag-tile" href={agentPageHref(slug,agent.id)}>
     <SharedFace agent={agent.id} size={40} drawn={state} dot/>
     <span className="ag-tile__t"><span className="ag-tile__name"><bdi>{agent.name}</bdi>{agent.is_default&&<span className="badge">{t('mainAgent')}</span>}</span>
      <span className="ag-tile__about"><AgentAboutLine agent={agent.id}/></span>
      {/* Idle is what an Agent is when nothing is said (#4459): a tile names any other state. */}
      <AgentMissingMeta company={company.id} agent={agent.id} asked={readAt}><SharedState agent={agent.id} drawn={state} quietIdle className="ag-tile__state"/></AgentMissingMeta></span>
    </Link></li>};})}/>
  </div></main></Page>;
 }
 const agent=agents.find(item=>item.id===address.agent);
 if(!agent) notFound();
 const tab=address.tab;
 const readAt=pageReadAt();
 const state=faces.of(agent.id).state;
 const made=madeOf(agent,user.id);
 const talkHref=agent.is_default?`/c/${slug}/team/${agent.id}`:`/c/${slug}/chat/${agent.id}`;
 // An Administrator also exports the Agent as a file for another Company (#3998).
 const actions=owner||canWrite||canManage?<>{canWrite&&<Link className="ag-head-btn" href={talkHref} aria-label={t('agentsPlaceTalkTo',agent.name)}><SettingsIcon name="chat"/><span className="ag-head-btn__t">{t('agentsPlaceTalk')}</span></Link>}{owner&&<ExportAgent company={company.id} agent={{id:agent.id,name:agent.name}}/>}{canManage&&<AgentStop company={company.id} agent={agent.id} name={agent.name} state={state}/>}</>:undefined;
 const panel=await agentTab({t,tab,slug,company:company.id,companyName:company.name,agent,userId:user.id,personName:reader.person?.name||user.email||'',role,readAt,owner,canManage,canWrite,advanced:asked.view==='advanced'});
 // The head names the Agent with its face, after a way back to all Agents (design-reference-layout: agents.js head); its Main
 // mark and its state are the hero's, once (#4459).
 const heading=<div className="heading m-0 min-w-0 ag-head">
  <Link className="ag-back" href={agentPageHref(slug)} aria-label={t('agentsPlaceAllAgents')}><SettingsIcon name="back"/></Link>
  <SharedFace agent={agent.id} size={20} drawn={state}/>
  <h1 className="page-title"><bdi>{agent.name}</bdi></h1>
 </div>;
 return <AgentDraftGuard><Page title={agent.name} agent={agent.id} holds={{agents:'one'}} heading={heading} actions={actions}><main className="content ag-page"><div className="ag-in">
  {isNewFor(agent,user.id)&&<OpenedMark company={company.id} agent={agent.id}/>}
  <div className="ag-hero">
   <DetailsFace agent={{id:agent.id,name:agent.name}}><SharedFace agent={agent.id} size={72} drawn={state} dot/></DetailsFace>
   <div className="ag-hero__t">
    <h2 className="ag-hero__name"><bdi>{agent.name}</bdi>{agent.is_default&&<span className="badge">{t('mainAgent')}</span>}</h2>
    {/* The Engine's one read fills it after the page is drawn (ADR 0030): its line is kept for it, so the tabs under it stay put. */}
    <p className="ag-hero__about"><AgentAboutText agent={agent.id}/></p>
    <p className="ag-hero__state" id="ag-state"><SharedState agent={agent.id} drawn={state}/></p>
    {made&&<MadeLine made={made} where="sov"/>}
   </div>
  </div>
  <AgentMissingNote company={company.id} agent={agent.id} asked={readAt}/>
  <AgentPageTabs slug={slug} agent={agent.id} tab={tab} name={agent.name}/>
  <ReadRegion id="agp" className="ag-panel" role="tabpanel" aria-labelledby={`agt-${tab}`}>{panel}</ReadRegion>
  {(tab==='settings'||tab==='learning')&&canManage&&<AgentSaveBar company={company.id} agent={agent.id} name={agent.name}/>}
 </div></main></Page></AgentDraftGuard>;
}

// The parts one tab shows. Activity, Tasks, Files, Memory, Routines and Log are the details panel's own parts
// (app/agent-details-drawn.tsx); Tools gathers the Agent's Apps, the Engine's tools it runs with, its standing
// permissions, how it asks first and what it keeps away from (app/agent-safety.tsx), and what is held for every Agent with
// why; Learning is its Skills; Settings is the
// Settings page's own groups (app/agent-settings-groups.tsx), with the Engine's every setting for an Administrator.
async function agentTab({t,tab,slug,company,companyName,agent,userId,personName,role,readAt,owner,canManage,canWrite,advanced}:{t:T,tab:AgentPageTab,slug:string,company:string,companyName:string,agent:Agent,userId:string,personName:string,role:string,readAt:number,owner:boolean,canManage:boolean,canWrite:boolean,advanced:boolean}):Promise<ReactNode> {
 if(tab==='settings') {
  if(advanced&&owner) return <><Link className="link-btn sov-back" href={agentPageHref(slug,agent.id,'settings')}><SettingsIcon name="back"/><span>{t('agentsPlaceTabSettings')}</span></Link>
   <AdvancedSettingsPart company={company} agent={agent.id} asked={readAt}/></>;
  return <>
   <AgentSettingsGroups t={t} slug={slug} company={company} personName={personName} agent={agent} readAt={readAt} owner={owner} canManage={canManage} afterDelete={agentPageHref(slug)}/>
   {owner&&<p className="ag-more"><Link className="link-btn" id="ag-advanced" href={`${agentPageHref(slug,agent.id,'settings')}?view=advanced`}>{t('agentsPlaceAdvancedOpen',agent.name)}</Link></p>}
  </>;
 }
 if(tab==='learning') {
  // /refine reviews the chat it is sent in: the person's own last chat with this Agent, read with their session.
  const last=canWrite?await lastChatWith(await supabase(),{company,agent:agent.id,person:userId}):null;
  return <>
   <div className="dp-sections"><AgentLearning company={company} agent={agent.id} name={agent.name} chatHref={`/c/${slug}/chat/${agent.id}`} lastChatHref={last?`/c/${slug}/conversations/${last}`:null} writer={canWrite} manager={canManage}>
    <SkillsPart key={agent.id} company={company} agent={agent.id} name={agent.name} slug={slug} learning={canWrite} canManage={canManage} asked={readAt}/>
   </AgentLearning></div>
   {canWrite&&<p className="ag-more"><Link className="link-btn" href={settingsHref(slug,'learning')}>{t('agentsPlaceLearningAll')}</Link></p>}
  </>;
 }
 const db=await supabase();
 const parts=detailsParts(await agentDetails(db,{company,companyName,agent:agent.id,name:agent.name,slug,me:userId,role}),{tests:tab==='tools',asked:readAt,memoryAsHelp:tab==='memory',appLinks:tab==='tools'});
 if(tab==='activity') return <>{parts.screen}{parts.needs}<section className="dp-sec"><h3 className="dp-label"><span>{t('agentLatestActivity')}</span></h3>{parts.activity??<Empty text={t('agentActivityEmpty')}/>}</section>{parts.conversations}{parts.usage}</>;
 if(tab==='tasks') return parts.tasks??<Empty text={t('agentTasksEmpty')}/>;
 if(tab==='files') return <>{parts.library??<Empty text={t('agentsPlaceFilesNot',agent.name)}/>}<p className="ag-note"><Link className="link-btn" href={`/c/${slug}/library`}>{t('agentsPlaceOpenLibrary')}</Link></p></>;
 if(tab==='memory') return <>{parts.memory}<AgentMemoryWorks company={company} agent={agent.id} name={agent.name} owner={owner} toolKeysHref={owner?`${settingsHref(slug,'tools')}#tk-group-memory`:undefined}/></>;
 if(tab==='routines') return parts.routines;
 if(tab==='tools') return <div id={agentToolsAnchor} className="ag-tools" tabIndex={-1}>
  {parts.tools}
  <div className="dp-sections"><AgentToolsetsPart company={company} agent={agent.id} name={agent.name} asked={readAt}/>
   <AgentPlugins key={`plugins-${agent.id}`} company={company} agent={agent.id} name={agent.name} owner={owner}/></div>
  <PermissionsPart key={`permissions-${agent.id}`} company={company} slug={slug} agent={agent.id} name={agent.name} owner={owner} canRevoke={canManage} asked={readAt}/>
  <AgentSafety company={company} agent={agent.id} name={agent.name} owner={owner}/>
  <AgentWebhooks company={company} agent={agent.id} owner={owner}/>
  <section className="dp-sec" aria-labelledby="ag-held-h"><h3 className="dp-label" id="ag-held-h"><span>{t('agentsPlaceToolsHeld')}</span></h3>
   <div className="panel-card">{heldList(t,heldRows.filter(row=>row.why!=='engine'))}</div>
   <h4 className="dp-label" id="ag-waiting-h"><span>{t('agentsPlaceToolsWaiting')}</span></h4>
   <div className="panel-card">{heldList(t,heldRows.filter(row=>row.why==='engine'),'ag-waiting-h')}</div></section>
 </div>;
 return <section className="dp-sec"><h3 className="dp-label"><span>{t('chatTabLog')} <span className="muted num">{parts.logCount}</span></span><Link className="link-btn" href={`/c/${slug}/log?who=t:${agent.id}`}>{t('agentOpenLog')}</Link></h3>
  {parts.log??<Empty text={t('agentLogEmpty')}/>}
  <p className="lg-forever"><PageIcon name="lock"/><span>{t('logForever')}</span></p></section>;
}

// What is held for every Agent, each with why: the held rows of Everything the Engine can do (lib/engine-capabilities.mjs),
// whose "See why" opens this tab at the row. What only waits on the Engine is a list of its own, so its reason is said once.
const heldRows=capabilities.filter(row=>row.state==='held');
const heldList=(t:T,rows:typeof heldRows,labelled='ag-held-h')=><ul className="ag-held" aria-labelledby={labelled}>
 {rows.map(({id})=><li key={id} id={heldAnchor(id)} className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t(`agentsPlaceHeld.${id}`)}</span></span></li>)}
</ul>;
