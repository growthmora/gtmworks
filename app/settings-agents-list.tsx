'use client';
import { Fragment, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { byText } from '@/lib/settings-list.mjs';
import { useAgentAbouts } from './agent-abouts';
import { useAgentStates } from './sidebar-live';
import { faceStateWords } from '@/lib/agent-face-states';
import { useSettingsList } from './settings-list-bar';

// Settings › Agents' search, sort and filter (#3427, app/settings-list-bar.tsx). The server draws each row (a link to the
// Agent's page) and hands it in with what the row shows: the Agent's name, whether it is the main Agent, and its state in
// words; its About line is read here, as its row reads it. An Agent is found by its name, its About and its state; the
// list is in its own order (the main Agent first) or by name, and filtered by a state some Agent is in.
export type ListedAgent={id:string,name:string,main:boolean,state:string,stateWords:string,row:ReactNode};

// The Agents place draws the same bar over its tiles (#3804, design-reference-layout: the list's .ag-listbar): `id` names
// its bar apart from Settings', and `grid` names the list of tiles the rows are laid in (.ag-grid); the empty and
// no-match lines stay outside it.
export function AgentsList({agents:drawn,empty,id='sov-ags',grid}:{agents:ListedAgent[],empty:ReactNode,id?:string,grid?:string}) {
 const {t}=useI18n(); const abouts=useAgentAbouts(); const live=useAgentStates();
 // Searched and filtered by the state its row shows now, which follows the sidebar's read.
 const agents=drawn.map(agent=>{const state=live(agent.id); return state&&state!==agent.state?{...agent,state,stateWords:t(faceStateWords[state])}:agent;});
 const states=[...new Map(agents.map(agent=>[agent.state,agent.stateWords])).entries()];
 const {shown,bar,none}=useSettingsList(agents,{id,label:t('agentsSearch'),
  text:agent=>`${agent.name} ${abouts[agent.id]??''} ${agent.stateWords} ${agent.main?t('mainAgent'):''}`,
  sorts:[{key:'given',label:t('agentsSortMain'),compare:null},{key:'name',label:t('agentsSortName'),compare:byText(agent=>agent.name)}],
  // The Agents place's bar is the design's search and sort only (design-reference-layout: .ag-listbar).
  filters:!grid&&states.length>1?states.map(([state,words])=>({key:state,label:words,keep:(agent:ListedAgent)=>agent.state===state})):[]});
 const rows=shown.map(agent=><Fragment key={agent.id}>{agent.row}</Fragment>);
 if(grid) return <>{agents.length>0&&bar}{!agents.length?empty:none??<ul className="ag-grid" aria-label={grid}>{rows}</ul>}</>;
 return <>{agents.length>0&&bar}<div className="panel-card sov-ags">{!agents.length?empty:none??rows}</div></>;
}
