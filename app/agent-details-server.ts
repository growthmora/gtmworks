import { i18n } from '@/lib/i18n.mjs';
import type { supabase } from '@/lib/supabase';
import { feedSince } from '@/lib/numbers.mjs';
import { agentLogFilter, agentTurns, latestActivity, pickTab } from '@/lib/agent-details.mjs';
import { agentFaceStates } from '@/lib/agent-face-states';
import type { LogRow } from '@/lib/activity-log.mjs';
import { entryOf } from '@/lib/activity-log-line';
import { logColumns, logPeople } from '@/lib/activity-log-read';
import { formerMembers } from '@/lib/former-members';
import { mustRead } from '@/lib/read-failed';
import { openTurnsRead, renderOf } from '@/lib/open-turns-read.mjs';
import type { AgentDetailsView } from '@/app/agent-details-drawn';
import { headers } from 'next/headers';

type Db=Awaited<ReturnType<typeof supabase>>;
const logShown=50;

// What an Agent's details are drawn from (app/agent-details-drawn.tsx), as plain data; every part the Engine answers is read by the
// browser once the panel is drawn (ADR 0030).
// Opened from a Conversation (`conversation`), the Files tab lists that Conversation's files (#1331); the reader's `own` one
// is waited for in the Agent's Conversations, which list only the reader's (#4132).
// The Agent's name and the reader's role may still be on their way: a page can start the details' reads beside its own
// (the chat does) and they are awaited with the first of them.
type DetailsAsk={company:string,companyName:string,agent:string,name:string|PromiseLike<string>,slug:string,me:string,role:string|PromiseLike<string>,tab?:string,conversation?:string,own?:boolean};
export async function agentDetails(db:Db,{company,companyName,agent,name:named,slug,me,role:roled,tab,conversation,own=false}:DetailsAsk):Promise<AgentDetailsView> {
 // Each owner read carries the id of the render it is made for (#3591, lib/open-turns-read.mjs).
 const render=renderOf(await headers());
 // The Agent's state for the reader (#699), the sidebar's own read; the open Turn above says only what it is doing.
 const stateRead=agentFaceStates(db,company,undefined,render);
 // The Turns the owner holds open for the Agent on the Engine's socket (#1473, #1511), in anyone's Conversation, read
 // from the owner wherever this render runs (#3532); the rows read with the reader's session name only theirs, so a
 // teammate's Turn says only that it is a teammate's.
 const {privateOpen,run:runOf}=agentTurns(await openTurnsRead(company,{render}),agent);
 const [{t},name,role,logged,mine]=await Promise.all([i18n(),named,roled,
  db.from('company_log').select(logColumns,{count:'exact'}).eq('company_id',company).or(agentLogFilter(agent)).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(logShown),
  privateOpen.length?db.from('conversations').select('id').eq('company_id',company).eq('person_id',me).in('id',privateOpen):Promise.resolve({data:[],error:null}),
 ]);
 const rows=(mustRead(logged,'the Agent\'s part of the Activity log')||[]) as LogRow[];
 // The earliest of its open Turns gives the row its start (#1606).
 const run=runOf(!!mustRead(mine,'whose Conversation the Agent works in')?.length);
 // The panel is drawn without the names of who left when they could not be read: a row says the name written in it.
 const [{of:faceOf},people]=await Promise.all([stateRead,logPeople(db,company,formerMembers(db,company).catch(()=>[]))]);
 const said=(row:LogRow)=>entryOf(row,people,t,{me,slug,role});
 return {status:faceOf(agent).state,tab:pickTab(tab),company,companyName,slug,agent,name,me,role,conversation:conversation??null,own,
  run:run?{mine:run.mine,...(run.startedAt?{startedAt:run.startedAt}:{})}:null,recent:latestActivity(rows,feedSince()).map(said),log:rows.map(said),logCount:logged.count??rows.length};
}
