import { drawnFrom } from '@/lib/screen-read';
import { TeamChatOpened } from './screen';
import { teamChatScreen } from './screen-read';

// An Agent's team chat (#1027, ADR 0037): the Engine's Bot Chat of its profile, opened by pressing the Agent's face in the
// sidebar or its row in the Agents list, and by "Chats" for the main Agent (ADR 0041, #2080); a pen in its head opens a new
// private Conversation with the Agent. The chat is made the first time a Member opens it and found on every later open.
// gtmworks keeps no message of it. What it is drawn from is its screen's read (screen-read.ts, #5785), which
// GET /api/screens/team-chat answers too.
export default async function TeamChatPageView({params}:{params:Promise<{slug:string,agent:string}>}) {
 const {slug,agent}=await params;
 const {data,rest}=drawnFrom(await teamChatScreen({slug,agent}));
 // The Agent's details stream in as the Conversation page's do (#4171): the chat is drawn beside them, never behind their reads.
 const details=data.agent?rest.then(read=>read.details!):null;
 details?.catch(()=>{});
 return <TeamChatOpened slug={slug} data={data} details={details}/>;
}
