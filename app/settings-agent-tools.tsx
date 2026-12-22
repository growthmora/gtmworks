'use client';
import { type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { SubLabel } from './settings-page-parts';
import type { Toolset } from '@/lib/engine/toolsets.mjs';
import { partUrl, useSettingsPart, foundRead, firstReading, PartReading } from './settings-part-read';

// The Engine's own tools for an Agent's profile (#2514): a view only, nothing here switches a toolset (ADR 0020), and
// gtmworks keeps none of it (ADR 0033).
type Toolsets={state:string,toolsets:Toolset[]|null}|null;

const Group=({id,label,note,children}:{id:string,label:string,note:string,children:ReactNode})=>
 <section className="dp-sec" aria-labelledby={id}><SubLabel id={id}>{label}</SubLabel><p className="set-hint">{note}</p>{children}</section>;
const Line=({children}:{children:ReactNode})=><div className="panel-card"><p className="panel-empty">{children}</p></div>;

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
