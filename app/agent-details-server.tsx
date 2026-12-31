import type { ReactNode } from 'react';
import { i18n } from '@/lib/i18n.mjs';
import type { supabase } from '@/lib/supabase';
import type { DetailsTab } from '@/lib/agent-details.mjs';
import { agentDetailsSeen } from '@/lib/agent-details-read';
import type { AgentFaceState } from '@/lib/agent-face-states';
import { agentDetailsView, type DetailsOf } from '@/app/agent-details-drawn';

type Db=Awaited<ReturnType<typeof supabase>>;
export type AgentDetailsView={status:AgentFaceState,tab:DetailsTab,tabs:Record<DetailsTab,ReactNode>};

// The Agent's name and the reader's role may still be on their way: a page can start the details' reads beside its own
// (the chat does) and they are awaited with the first of them.
type DetailsAsk=Omit<DetailsOf,'name'|'role'>&{name:string|PromiseLike<string>,role:string|PromiseLike<string>,tab?:string};
export async function agentDetails(db:Db,{name:named,role:roled,tab,...ask}:DetailsAsk):Promise<AgentDetailsView> {
 const {company,agent,me}=ask;
 const [seen,name,role]=await Promise.all([agentDetailsSeen(db,{company,agent,me}),named,roled]);
 return agentDetailsView(i18n().t,{...ask,name,role},seen,tab);
}
