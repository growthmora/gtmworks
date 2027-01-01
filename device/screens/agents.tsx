import type { AgentScreen, AgentsScreen } from '@/app/c/[slug]/agents/[[...rest]]/screen-read';
import { apart } from '../apart';
import type { Draws, Given } from '../screens';

const useCode=apart(['agent','agents'],()=>import('@/app/c/[slug]/agents/[[...rest]]/screen'));
function Agent({slug,person,data}:Given) { const {AgentView}=useCode(); return <AgentView slug={slug} person={person} data={data as AgentScreen}/>; }
function Agents({slug,data}:Given) { const {AgentsView}=useCode(); return <AgentsView slug={slug} data={data as AgentsScreen}/>; }
export const agents:Draws<'agents'>={agent:Agent,agents:Agents};
