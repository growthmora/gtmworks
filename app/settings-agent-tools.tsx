'use client';
import { type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { overlayHref } from '@/lib/settings-overlay.mjs';
import { AppTile } from '@/components/app-tile';
import { ShellIcon } from '@/components/shell-icon';
import { SubLabel } from './settings-overlay-parts';
import { GuardedSectionLink } from './settings-guard-link';
import { useAgentToolsRead, settledState, toolStateWords, toolStatesWaiting } from './agent-tools-read';
import type { Toolset } from '@/lib/engine/toolsets.mjs';
import { partUrl, useSettingsPart, foundRead, firstReading, PartReading } from './settings-part-read';

// Everything an Agent can use, in one place on its page (#2514): its Apps, then the Engine's own tools it runs with, above
// the Skills it has. Two reads, each its own and each failing on its own line, so the rest of the page still draws: the Apps
// as the Engine's profile holds them, with the states Connect apps computes (app/agent-tools-read.ts, lib/company-apps.mjs),
// and the Engine's toolsets for the profile (GET /api/tools/toolsets, lib/agent-engine-tools.mjs). Both are views: nothing
// here switches an App or a toolset (ADR 0020), and gtmworks keeps none of it (ADR 0033).
type Toolsets={state:string,toolsets:Toolset[]|null}|null;

const Group=({id,label,note,children}:{id:string,label:string,note:string,children:ReactNode})=>
 <section className="dp-sec" aria-labelledby={id}><SubLabel id={id}>{label}</SubLabel><p className="set-hint">{note}</p>{children}</section>;
const Line=({children}:{children:ReactNode})=><div className="panel-card"><p className="panel-empty">{children}</p></div>;

// The Agent's Apps, each with its state and a link to its own page for a Role that may open Apps.
export function AgentAppsPart({company,agent,name,slug,canOpen}:{company:string,agent:string,name:string,slug:string,canOpen:boolean}) {
 const {t}=useI18n();
 const {tools,tested}=useAgentToolsRead({company,agent,tests:true});
 const body=tools===undefined?<PartReading/>
  :tools===null?<Line>{t('agentToolsUnreadable')}</Line>
  :!tools.length?<Line>{t('settingsAgentAppsNone',name)}</Line>
  :<ul className="panel-card">{tools.map(tool=>{
   const state=settledState(tool,tested);
   return <li key={tool.key} className="panel-row set-app" id={`set-app-${tool.key}`}><AppTile app={tool}/><span className="panel-row__text">
    <span className="panel-row__t">{canOpen
     ?<GuardedSectionLink className="link-btn" id={`set-app-open-${tool.key}`} href={overlayHref(slug,'apps',{app:tool.key})} current={false}><bdi>{tool.name}</bdi></GuardedSectionLink>
     :<bdi>{tool.name}</bdi>}</span>
    <span className="panel-row__d">{tool.use}</span>
    <span className={toolStatesWaiting.has(state)?'panel-row__meta panel-row__meta--wait':'panel-row__meta'}>{state==='connected'&&<ShellIcon name="check"/>}{t(toolStateWords[state])}</span>
   </span></li>; })}</ul>;
 return <Group id="set-h-settingsApps" label={t('settingsApps')} note={t('settingsAgentAppsNote',name)}>{body}</Group>;
}

// The Engine's toolsets for the Agent's profile, On first and then Off, in the Engine's own words.
export function AgentToolsetsPart({company,agent,name,asked}:{company:string,agent:string,name:string,asked:number}) {
 const {t}=useI18n();
 const read=useSettingsPart<Toolsets>(partUrl(company,'toolsets',{agent}),asked,foundRead as (data:Toolsets)=>boolean);
 const toolsets=read.data?.state==='found'?read.data.toolsets:null;
 const body=firstReading(read)?<PartReading/>
  :!toolsets?<Line>{t('settingsAgentToolsUnread')}</Line>
  :!toolsets.length?<Line>{t('settingsAgentToolsNone',name)}</Line>
  :<ul className="panel-card">{toolsets.map(toolset=><li key={toolset.name} className="panel-row set-toolset" data-toolset={toolset.name} data-on={toolset.enabled}>
   <span className="panel-row__text"><span className="panel-row__t" dir="auto">{toolset.label}</span>
    {toolset.description&&<span className="panel-row__d" dir="auto">{toolset.description}</span>}</span>
   <span className="panel-row__meta">{toolset.enabled&&<ShellIcon name="check"/>}{t(toolset.enabled?'settingsAgentToolOn':'settingsAgentToolOff')}</span>
  </li>)}</ul>;
 return <Group id="set-h-settingsTools" label={t('settingsTools')} note={t('settingsAgentToolsNote',name)}>{body}</Group>;
}
