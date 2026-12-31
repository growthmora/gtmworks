import '@/app/log.css';
import '@/app/settings.css';
import '@/app/agents-place.css';
import type { ReactNode } from 'react';
import Link from '@/lib/link';
import { i18n } from '@/lib/i18n.mjs';
import { drawnFrom } from '@/lib/screen-read';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { agentPageHref } from '@/lib/agent-page.mjs';
import { capabilities, heldAnchor } from '@/lib/engine-capabilities.mjs';
import { settingsHref, pageReadAt, agentToolsAnchor } from '@/lib/settings-sections.mjs';
import Page from '@/app/page-frame';
import { SharedFace, SharedState } from '@/app/sidebar-live';
import { AgentAboutText } from '@/app/agent-about-text';
import { DetailsFace } from '@/app/agent-look-window';
import { MadeLine, OpenedMark } from '@/app/agent-made';
import { AgentMissingNote } from '@/app/agent-missing';
import { agentDetailsParts } from '@/app/agent-details-drawn';
import { Empty } from '@/app/agent-details-tabs';
import { AgentPageTabs } from '@/app/agents-place-tabs';
import { AgentMemoryWorks } from '@/app/agent-memory-works';
import { AgentLearning } from '@/app/agent-learning';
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
import { AgentTiles } from './agent-tiles';
import { agentScreen, agentsScreen, type AgentScreen, type AgentsScreen } from './screen-read';

type T=import('@/lib/i18n.mjs').I18n['t'];

// The Agents place (#3707; design-reference-layout: app/agents.js): the rail's Agents opens the list of the Agents the
// reader works with, and each opens its page, with its nine tabs at their own addresses (lib/agent-page.mjs). Every part
// is the one gtmworks already draws in the details panel and in Settings, so each thing is shown and changed in one way
// wherever it appears; what the Engine keeps is read by the browser after the page is drawn (ADR 0030), and every change
// goes through the server action or route that checks the Role again. What each is drawn from is its screen's read
// (screen-read.ts, #5787), which GET /api/screens/agents and /api/screens/agent answer too.
export default async function AgentsPlace({params,searchParams}:{params:Promise<{slug:string,rest?:string[]}>,searchParams:Promise<{view?:string}>}) {
 const {slug,rest}=await params; const {view}=await searchParams;
 return rest?.length?<OneAgent slug={slug} read={drawnFrom(await agentScreen({slug,parts:rest,view}))}/>:<AllAgents slug={slug} {...drawnFrom(await agentsScreen({slug})).data}/>;
}

function AllAgents({slug,company,role,agents}:{slug:string}&AgentsScreen) {
 const {t}=i18n();
 const owner=roleAtLeast(role,'owner'), main=agents.find(agent=>agent.is_default);
 // Only an Administrator adds an Agent, by asking the main Agent for one (#1012).
 const ask=owner&&main?<Link className="ag-head-btn" href={`/c/${slug}/chat?new=agent`} aria-label={t('settingsAskLead',main.name)}><SettingsIcon name="chat"/><span className="ag-head-btn__t">{named(t,'settingsAskLead',main.name)}</span></Link>:undefined;
 // An Administrator imports an Agent exported from another Company (#3998); every other Role is offered no control.
 const listActions=owner?<><ImportAgent slug={slug} company={company}/>{ask}</>:undefined;
 // The head says how many Agents there are beside its title (design-reference-layout: agents.js head).
 const heading=<div className="heading m-0 min-w-0 flex items-center gap-1"><h1 className="page-title">{t('teamAgents')}</h1><span className="ag-head__count num">{agents.length}</span></div>;
 return <Page title={t('teamAgents')} holds={{agents:'list'}} heading={heading} actions={listActions}><main className="content ag-page"><div className="ag-in">
  <AgentTiles slug={slug} company={company} agents={agents} asked={pageReadAt()}/>
 </div></main></Page>;
}

function OneAgent({slug,read:{person,data}}:{slug:string,read:{person:string,data:AgentScreen}}) {
 const {t}=i18n();
 const {company,role,agent,state,made,tab}=data;
 const owner=roleAtLeast(role,'owner'), canManage=roleAtLeast(role,'manager'), canWrite=roleAtLeast(role,'contributor');
 const readAt=pageReadAt();
 const talkHref=agent.is_default?`/c/${slug}/team/${agent.id}`:`/c/${slug}/chat/${agent.id}`;
 // An Administrator also exports the Agent as a file for another Company (#3998).
 const actions=owner||canWrite||canManage?<>{canWrite&&<Link className="ag-head-btn" href={talkHref} aria-label={t('agentsPlaceTalkTo',agent.name)}><SettingsIcon name="chat"/><span className="ag-head-btn__t">{t('agentsPlaceTalk')}</span></Link>}{owner&&<ExportAgent company={company.id} agent={{id:agent.id,name:agent.name}}/>}{canManage&&<AgentStop company={company.id} agent={agent.id} name={agent.name} state={state}/>}</>:undefined;
 const panel=agentTab({t,slug,me:person,read:data,readAt,owner,canManage,canWrite});
 // The head names the Agent with its face, after a way back to all Agents (design-reference-layout: agents.js head); its Main
 // mark and its state are the hero's, once (#4459).
 const heading=<div className="heading m-0 min-w-0 ag-head">
  <Link className="ag-back" href={agentPageHref(slug)} aria-label={t('agentsPlaceAllAgents')}><SettingsIcon name="back"/></Link>
  <SharedFace agent={agent.id} size={20} drawn={state}/>
  <h1 className="page-title"><bdi>{agent.name}</bdi></h1>
 </div>;
 return <AgentDraftGuard><Page title={agent.name} agent={agent.id} holds={{agents:'one'}} heading={heading} actions={actions}><main className="content ag-page"><div className="ag-in">
  {data.isNew&&<OpenedMark company={company.id} agent={agent.id}/>}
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
function agentTab({t,slug,me,read,readAt,owner,canManage,canWrite}:{t:T,slug:string,me:string,read:AgentScreen,readAt:number,owner:boolean,canManage:boolean,canWrite:boolean}):ReactNode {
 const {company:{id:company,name:companyName},role,personName,agent,state,tab,advanced,activity,log,lastChat}=read;
 if(tab==='settings') {
  if(advanced) return <><Link className="link-btn sov-back" href={agentPageHref(slug,agent.id,'settings')}><SettingsIcon name="back"/><span>{t('agentsPlaceTabSettings')}</span></Link>
   <AdvancedSettingsPart company={company} agent={agent.id} asked={readAt}/></>;
  return <>
   <AgentSettingsGroups t={t} slug={slug} company={company} personName={personName} agent={agent} readAt={readAt} owner={owner} canManage={canManage} afterDelete={agentPageHref(slug)}/>
   {owner&&<p className="ag-more"><Link className="link-btn" id="ag-advanced" href={`${agentPageHref(slug,agent.id,'settings')}?view=advanced`}>{t('agentsPlaceAdvancedOpen',agent.name)}</Link></p>}
  </>;
 }
 if(tab==='learning') {
  return <>
   <div className="dp-sections"><AgentLearning company={company} agent={agent.id} name={agent.name} chatHref={`/c/${slug}/chat/${agent.id}`} lastChatHref={lastChat?`/c/${slug}/conversations/${lastChat}`:null} writer={canWrite} manager={canManage}>
    <SkillsPart key={agent.id} company={company} agent={agent.id} name={agent.name} slug={slug} learning={canWrite} canManage={canManage} asked={readAt}/>
   </AgentLearning></div>
   {canWrite&&<p className="ag-more"><Link className="link-btn" href={settingsHref(slug,'learning')}>{t('agentsPlaceLearningAll')}</Link></p>}
  </>;
 }
 const parts=agentDetailsParts(t,{company,companyName,agent:agent.id,name:agent.name,slug,me,role,tests:tab==='tools',asked:readAt,memoryAsHelp:tab==='memory',appLinks:tab==='tools'},{state,...activity,...log&&{log}});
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
