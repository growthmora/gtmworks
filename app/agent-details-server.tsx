import type { ReactNode } from 'react';
import { i18n } from '@/lib/i18n.mjs';
import type { supabase } from '@/lib/supabase';
import { pickTab, type DetailsTab } from '@/lib/agent-details.mjs';
import { agentDetailsRead } from '@/lib/agent-details-read';
import { agentFaceStates, type AgentFaceState } from '@/lib/agent-face-states';
import { detailsTabs } from '@/app/agent-details-tabs';
import { agentDetailsParts, type DetailsOf } from '@/app/agent-details-drawn';
import { renderOf } from '@/lib/open-turns-read.mjs';
import { headers } from 'next/headers';

type Db=Awaited<ReturnType<typeof supabase>>;
export type AgentDetailsView={status:AgentFaceState,tab:DetailsTab,tabs:Record<DetailsTab,ReactNode>};

// The Agent's name and the reader's role may still be on their way: a page can start the details' reads beside its own
// (the chat does) and they are awaited with the first of them.
type DetailsAsk=Omit<DetailsOf,'name'|'role'>&{name:string|PromiseLike<string>,role:string|PromiseLike<string>,tab?:string};
export async function agentDetails(db:Db,{name:named,role:roled,tab,...ask}:DetailsAsk):Promise<AgentDetailsView> {
 const {company,agent,slug,me}=ask;
 const [read,faces,name,role]=await Promise.all([
  agentDetailsRead(db,{company,agent,slug,me,role:roled}),
  // The Agent's state for the reader (#699), the sidebar's own read; its open Turn says only what it is doing.
  headers().then(given=>agentFaceStates(db,company,undefined,renderOf(given))),
  named,roled]);
 const status=faces.of(agent).state;
 return {status,tab:pickTab(tab),tabs:detailsTabs(agentDetailsParts(i18n().t,{...ask,name,role},{state:status,...read}))};
}
