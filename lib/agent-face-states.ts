import { cache } from 'react';
import type { supabase } from './supabase';
import { heldRoutines } from './running-routines.mjs';
import { openWorkRead } from './open-turns-read.mjs';
import type { FaceState } from '@/components/face-life';

type Database=Awaited<ReturnType<typeof supabase>>;
// The state an Agent's face carries for the reader (#699, spec #694), one of them, in this order: something of it waits
// on the reader, it works on anything, its last Run the reader can see failed, it has done nothing for 7 days, or none.
export type AgentFaceState='waiting'|'working'|'stuck'|'asleep'|'idle';
// The words beside a face for each state it may carry (design-reference-orb: ST): what a screen reader hears after the
// Agent's name, and the line under it. Listening, thinking, waiting on a usage limit and done are the open chat's own
// (#700, #3194, lib/live-runs).
export const faceStateWords={waiting:'agentStatusWaiting',working:'agentStatusWorking',stuck:'agentStatusStuck',asleep:'agentStatusAsleep',
 idle:'agentStatusIdle',done:'agentStatusDone',listening:'agentStatusListening',thinking:'agentStatusThinking',limited:'agentStatusLimited'} as const satisfies Record<FaceState,string>;
// Where a stuck Agent failed, so opening there clears it (seeAgentFailure): a Conversation. A failure in a Channel or on a
// Card is a row of a switched-off feature and names no place (#996, #1092), and gtmworks keeps no end of a Conversation's
// Run, so the database names none today.
export type FailurePlace={conversation:string};
// One Agent's face for the reader: its state, whether it also works under a waiting state, its failure (when and where)
// while it is stuck, and the times asleep is read from: its newest work of any kind, when it was made, and when the
// reader last opened its chat.
export type AgentFace={state:AgentFaceState,working:boolean,waiting:boolean,failedAt:string|null,failedIn:FailurePlace|null,
 lastWorkAt:string|null,createdAt:string|null,wokenAt:string|null};
type Row={agent:string,state:AgentFaceState,working:boolean,waiting:boolean,failed_at:string|null,failed_conversation:string|null,
 last_work_at:string|null,created_at:string|null,woken_at:string|null};

const idle:AgentFace={state:'idle',working:false,waiting:false,failedAt:null,failedIn:null,lastWorkAt:null,createdAt:null,wokenAt:null};
const placeOf=(row:Row):FailurePlace|null=>row.failed_conversation?{conversation:row.failed_conversation}:null;

// Every Agent the reader sees, from one agent_face_states call as the signed-in reader: the sidebar's poll and every page
// that draws a face ask it. An Agent the read did not answer for (one hidden from the reader, or a read that failed,
// `available` false) is idle, never a guess. `states` is each answered Agent's state alone, by id: all the browser is
// given (app/sidebar-live). The Routines each Agent's profile runs now (#1035) are the web server's held answer for the
// Company, merged in: an Agent whose Routine runs is working unless something waits on the reader, and the database's
// state says everything else. An answer older than two minutes counts as none (lib/running-routines.mjs).
// A private Conversation's Turn on the Engine's socket (#1485, ADR 0046) is work as a Conversation's Run is: its row holds
// no Run, so the Turns the owner holds open on the Company's Engine (lib/open-turns-read.mjs, read from the owner in a
// page process, #3532) make their Agents working, whoever's Conversation it is, as the database counts every Conversation's Run.
// The database's answer, read once per server render for its client and Company (React's cache; a route handler reads it
// each call): the Shell's sidebar and an Agent's Settings page under it share one read (#1565). `render` is the id of the
// render it is read for (renderOf in lib/open-turns-read.mjs), from the server caller's own request headers: this module
// is in the browser's bundle too, so it reads no request itself (#3591).
const faceRows=cache(async(db:Database,company:string)=>db.rpc('agent_face_states',{c:company}));
export async function agentFaceStates(db:Database,company:string,given?:Record<string,unknown>,render?:string|null,rows?:unknown[]):Promise<{available:boolean,asks:Record<string,boolean>,of:(agent:string)=>AgentFace,states:Record<string,AgentFaceState>}> {
 const workRead=openWorkRead(company,{render:render??null});
 // `rows` is the database's answer a read beside it already gave (lib/company-page-reads, #3672).
 const {data,error}=rows?{data:rows,error:null}:await faceRows(db,company);
 // Read after the database answers, so an answer that aged out while it read is not counted.
 const routines=given??heldRoutines(company);
 const open=await workRead;
 // A Team chat's message running on the Engine is work too, though no page holds its Turn open (lib/team-chat-told.mjs).
 const turns=new Set([...open.turns.map(turn=>turn.agent),...open.works]);
 // A Team chat's question or Permission request is answered by any Member who may write (ADR 0041), so it waits on each
 // of them who sees the Agent; a Viewer reads it only, and their face of the Agent says what it said without it.
 const asked=new Set(open.waits);
 const answers=asked.size>0&&(await db.rpc('conversation_can_write',{c:company})).data===true;
 // Each Agent whose Team chat waits on the reader, and whether it also has a Turn open that a stop reaches.
 const asks:Record<string,boolean>={};
 const faces=new Map(((error?null:data) as Row[]|null||[]).map(row=>{
  const running=Boolean(routines[row.agent])||turns.has(row.agent);
  const asking=answers&&asked.has(row.agent); if(asking) asks[row.agent]=turns.has(row.agent);
  const state:AgentFaceState=asking?'waiting':running&&row.state!=='waiting'?'working':row.state;
  return [row.agent,{state,working:running||row.working,waiting:row.waiting||asking,
   failedAt:row.failed_at,failedIn:placeOf(row),lastWorkAt:row.last_work_at,createdAt:row.created_at,wokenAt:row.woken_at} satisfies AgentFace];
 }));
 return {available:!error,asks,of:agent=>faces.get(agent)??idle,states:Object.fromEntries([...faces].map(([agent,face])=>[agent,face.state]))};
}

// The reader opened a Conversation: a failure of an Agent there is seen by them, and its face stops
// looking stuck for them until it fails again. Answers how many Agents it cleared, or null when the call failed.
export async function seeAgentFailure(db:Database,company:string,place:FailurePlace):Promise<number|null> {
 const {data,error}=await db.rpc('see_agent_failure',{c:company,...place});
 return error?null:data as number;
}

// The reader opened an Agent's chat: it is awake for them, on every device, for 7 days. False for an Agent they do not
// see, or when the call failed.
export async function wakeAgent(db:Database,company:string,agent:string):Promise<boolean> {
 const {data,error}=await db.rpc('wake_agent',{c:company,agent});
 return !error&&data===true;
}
