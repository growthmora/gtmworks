import type { supabase } from '@/lib/supabase';
import { pickTab } from '@/lib/agent-details.mjs';
import { agentDetailsSeen, type AgentDetailsSeen } from '@/lib/agent-details-read';
import { ReadFailed } from '@/lib/read-failed';
import type { AgentDetailsView, DetailsOf } from '@/app/agent-details-drawn';

type Db=Awaited<ReturnType<typeof supabase>>;

/** What the details beside a chat are drawn from (AgentDetailsTab), as plain data, open on `tab`. */
export function agentDetailsView(of:DetailsOf,{state,unread,...read}:AgentDetailsSeen,tab?:string):AgentDetailsView {
 // A log that could not be read is not an empty one (#5801), as on the Agent's page.
 if(unread) throw new ReadFailed('the Agent\'s part of the Activity log');
 return {status:state,tab:pickTab(tab),of,...read};
}

// The Agent's name and the reader's role may still be on their way: a page can start the details' reads beside its own
// (the chat does) and they are awaited with the first of them.
type DetailsAsk=Omit<DetailsOf,'name'|'role'>&{name:string|PromiseLike<string>,role:string|PromiseLike<string>,tab?:string};
export async function agentDetails(db:Db,{name:named,role:roled,tab,...ask}:DetailsAsk):Promise<AgentDetailsView> {
 const {company,agent,me}=ask;
 const [seen,name,role]=await Promise.all([agentDetailsSeen(db,{company,agent,me}),named,roled]);
 return agentDetailsView({...ask,name,role},seen,tab);
}
