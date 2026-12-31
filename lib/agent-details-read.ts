import { headers } from 'next/headers';
import type { supabase } from './supabase';
import { i18n } from './i18n.mjs';
import { feedSince } from './numbers.mjs';
import { agentLogFilter, agentTurns, latestActivity } from './agent-details.mjs';
import type { LogRow } from './activity-log.mjs';
import { entryOf, logColumns, logPeople } from './activity-log-read';
import type { LogEntryData } from './log-entry';
import { formerMembers } from './former-members';
import { openTurnsRead, renderOf } from './open-turns-read.mjs';
import { mustRead } from './read-failed';
import { agentFaceStates, type AgentFaceState } from './agent-face-states';

type Db=Awaited<ReturnType<typeof supabase>>;
const logShown=50;

// The open Turn the server held when it read the details: when it began (none for a send the Engine has not begun), and
// whether it is of the reader's own Conversation.
export type OpenRun={startedAt?:string,mine:boolean};
// What the database and the open Turns say of the Agent, as plain values (#5787): its open Run, what it did this week and
// its newest log lines with how many there are; `unread` when the log could not be read, which is no empty log. Everything
// else in the details is read by the browser once they are drawn (app/agent-details-drawn.tsx).
export type AgentDetailsRead={run:OpenRun|null,recent:LogEntryData[],log:{entries:LogEntryData[],count:number},unread:boolean};
type DetailsOfReader={company:string,agent:string,me:string};
export async function agentDetailsRead(db:Db,{company,agent,me}:DetailsOfReader):Promise<AgentDetailsRead> {
 // Each owner read carries the id of the render it is made for (#3591, lib/open-turns-read.mjs).
 const render=renderOf(await headers());
 // The Turns the owner holds open for the Agent on the Engine's socket (#1473, #1511), in anyone's Conversation, read
 // from the owner wherever this render runs (#3532); the rows read with the reader's session name only theirs, so a
 // teammate's Turn says only that it is a teammate's.
 const {privateOpen,run:runOf}=agentTurns(await openTurnsRead(company,{render}),agent);
 const [{data:logRows,count,error},own]=await Promise.all([
  db.from('company_log').select(logColumns,{count:'exact'}).eq('company_id',company).or(agentLogFilter(agent)).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(logShown),
  privateOpen.length?db.from('conversations').select('id').eq('company_id',company).eq('person_id',me).in('id',privateOpen):Promise.resolve({data:[],error:null}),
 ]);
 const rows=(logRows||[]) as LogRow[];
 const mine=mustRead(own,'whose Conversation the Agent works in');
 // The details are drawn without the names of who left when they could not be read: a row says the name written in it.
 const people=await logPeople(db,company,formerMembers(db,company).catch(()=>[]));
 const {t}=i18n();
 const entry=(row:LogRow)=>entryOf(row,people,t);
 // The earliest of its open Turns gives the row its start (#1606).
 return {run:runOf(!!mine?.length)??null,recent:latestActivity(rows,feedSince()).map(entry),log:{entries:rows.map(entry),count:count??rows.length},unread:!!error};
}

/** All that the details beside a chat are drawn from: that read, and the Agent's state for the reader (#699), the sidebar's own read. */
export type AgentDetailsSeen=AgentDetailsRead&{state:AgentFaceState};
export async function agentDetailsSeen(db:Db,asked:DetailsOfReader):Promise<AgentDetailsSeen> {
 const [read,faces]=await Promise.all([agentDetailsRead(db,asked),headers().then(given=>agentFaceStates(db,asked.company,undefined,renderOf(given)))]);
 return {...read,state:faces.of(asked.agent).state};
}
