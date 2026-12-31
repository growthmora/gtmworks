import { headers } from 'next/headers';
import type { supabase } from './supabase';
import { i18n } from './i18n.mjs';
import { feedSince } from './numbers.mjs';
import { agentLogFilter, agentTurns, latestActivity } from './agent-details.mjs';
import type { LogRow } from './activity-log.mjs';
import { entrySaid, logColumns, logPeople, type EntrySaid } from './activity-log-read';
import { openTurnsRead, renderOf } from './open-turns-read.mjs';
import type { OpenRun } from '@/app/agent-activity';

type Db=Awaited<ReturnType<typeof supabase>>;
const logShown=50;

// What the database and the open Turns say of the Agent, as plain values (#5787): its open Run, what it did this week and
// its newest log lines with how many there are. Everything else in the details is read by the
// browser once they are drawn (app/agent-details-drawn.tsx).
export type AgentDetailsRead={run:OpenRun|null,recent:EntrySaid[],log:{entries:EntrySaid[],count:number}};
export async function agentDetailsRead(db:Db,{company,agent,slug,me,role:roled}:{company:string,agent:string,slug:string,me:string,role:string|PromiseLike<string>}):Promise<AgentDetailsRead> {
 // Each owner read carries the id of the render it is made for (#3591, lib/open-turns-read.mjs).
 const render=renderOf(await headers());
 // The Turns the owner holds open for the Agent on the Engine's socket (#1473, #1511), in anyone's Conversation, read
 // from the owner wherever this render runs (#3532); the rows read with the reader's session name only theirs, so a
 // teammate's Turn says only that it is a teammate's.
 const {privateOpen,run:runOf}=agentTurns(await openTurnsRead(company,{render}),agent);
 const [role,{data:logRows,count},{data:mine}]=await Promise.all([roled,
  db.from('company_log').select(logColumns,{count:'exact'}).eq('company_id',company).or(agentLogFilter(agent)).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(logShown),
  privateOpen.length?db.from('conversations').select('id').eq('company_id',company).eq('person_id',me).in('id',privateOpen):Promise.resolve({data:[]}),
 ]);
 const rows=(logRows||[]) as LogRow[];
 const people=await logPeople(db,company);
 const {t}=i18n();
 const said=(row:LogRow)=>entrySaid(row,people,t,{slug,role});
 // The earliest of its open Turns gives the row its start (#1606).
 return {run:runOf(!!mine?.length)??null,recent:latestActivity(rows,feedSince()).map(said),log:{entries:rows.map(said),count:count??rows.length}};
}
