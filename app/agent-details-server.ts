import { headers } from 'next/headers';
import type { supabase } from '@/lib/supabase';
import { pickTab } from '@/lib/agent-details.mjs';
import { agentDetailsRead } from '@/lib/agent-details-read';
import { agentFaceStates } from '@/lib/agent-face-states';
import { renderOf } from '@/lib/open-turns-read.mjs';
import { ReadFailed } from '@/lib/read-failed';
import type { AgentDetailsView, DetailsOf } from '@/app/agent-details-drawn';

type Db=Awaited<ReturnType<typeof supabase>>;

// What the details beside a chat are drawn from (AgentDetailsTab), as plain data.
// The Agent's name and the reader's role may still be on their way: a page can start the details' reads beside its own
// (the chat does) and they are awaited with the first of them.
type DetailsAsk=Omit<DetailsOf,'name'|'role'>&{name:string|PromiseLike<string>,role:string|PromiseLike<string>,tab?:string};
export async function agentDetails(db:Db,{name:named,role:roled,tab,...ask}:DetailsAsk):Promise<AgentDetailsView> {
 const {company,agent,me}=ask;
 const [{unread,...read},faces,name,role]=await Promise.all([
  agentDetailsRead(db,{company,agent,me}),
  // The Agent's state for the reader (#699), the sidebar's own read; its open Turn says only what it is doing.
  headers().then(given=>agentFaceStates(db,company,undefined,renderOf(given))),
  named,roled]);
 // A log that could not be read is not an empty one (#5801), as on the Agent's page.
 if(unread) throw new ReadFailed('the Agent\'s part of the Activity log');
 return {status:faces.of(agent).state,tab:pickTab(tab),of:{...ask,name,role},...read};
}
