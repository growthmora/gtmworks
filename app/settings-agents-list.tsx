'use client';
import type { ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { byText } from '@/lib/settings-list.mjs';
import { useAgentAbouts } from './agent-abouts';
import { useSettingsList } from './settings-list-bar';

// Settings › Agents' search, sort and filter (#3427, app/settings-list-bar.tsx). The server draws each row (a link to the
// Agent's page) and hands it in with what the row shows: the Agent's name, whether it is the main Agent, and its state in
// words; its About line is read here, as its row reads it. An Agent is found by its name, its About and its state; the
// list is in its own order (the main Agent first) or by name, and filtered by a state some Agent is in.
export type ListedAgent={id:string,name:string,main:boolean,state:string,stateWords:string,row:ReactNode};

export function AgentsList({agents,empty}:{agents:ListedAgent[],empty:ReactNode}) {
 const {t}=useI18n(); const abouts=useAgentAbouts();
 const states=[...new Map(agents.map(agent=>[agent.state,agent.stateWords])).entries()];
 const {shown,bar,none}=useSettingsList(agents,{id:'sov-ags',label:t('agentsSearch'),
  text:agent=>`${agent.name} ${abouts[agent.id]??''} ${agent.stateWords} ${agent.main?t('mainAgent'):''}`,
  sorts:[{key:'given',label:t('agentsSortMain'),compare:null},{key:'name',label:t('agentsSortName'),compare:byText(agent=>agent.name)}],
  filters:states.length>1?states.map(([state,words])=>({key:state,label:words,keep:(agent:ListedAgent)=>agent.state===state})):[]});
 return <>{agents.length>0&&bar}<div className="panel-card sov-ags">{!agents.length?empty:none??shown.map(agent=><AgentRow key={agent.id} row={agent.row}/>)}</div></>;
}
const AgentRow=({row}:{row:ReactNode})=><>{row}</>;
