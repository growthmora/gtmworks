import { drawnFrom } from '@/lib/screen-read';
import { agentScreen, agentsScreen } from './screen-read';
import { AgentView, AgentsView } from './screen';

// The Agents place (#3707): the list of the Agents, and each one's page at the address of its tab. What each is drawn from is
// its screen's read (screen-read.ts, #5787), which GET /api/screens/agents and /api/screens/agent answer too.
export default async function AgentsPlace({params,searchParams}:{params:Promise<{slug:string,rest?:string[]}>,searchParams:Promise<{view?:string}>}) {
 const {slug,rest}=await params; const {view}=await searchParams;
 if(!rest?.length) return <AgentsView slug={slug} data={drawnFrom(await agentsScreen({slug})).data}/>;
 const {person,data}=drawnFrom(await agentScreen({slug,parts:rest,view}));
 return <AgentView slug={slug} person={person} data={data}/>;
}
