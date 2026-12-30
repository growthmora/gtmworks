export function readSession(connection:import('../engine.mjs').EngineConnection,session:string):Promise<import('../engine.mjs').SessionRead>;
export function readSessionMessages(connection:import('../engine.mjs').EngineConnection,session:string,page?:{offset?:number,limit?:number}):Promise<import('../engine.mjs').SessionMessagesRead>;
export function strayedTo(connection:import('../engine.mjs').EngineConnection,asked:string,answered:string):Promise<boolean|null>;
export function readSessionUsage(connection:import('../engine.mjs').EngineConnection,session:string):Promise<import('../engine.mjs').SessionUsage|null>;
// The Engine's own row of a session: the source it was made under and its start (#2009).
export type SessionRecord={state:'found',source:string|null,startedAt:number|null}|{state:'missing'|'unreachable'};
export function readSessionRecord(connection:import('../engine.mjs').EngineConnection,session:string):Promise<SessionRecord>;
export function stepsBetween(messages:import('../engine.mjs').SessionMessage[],from:number,to:number,options?:{details?:boolean,profile?:string}):{list:import('../engine.mjs').RunStep[],seconds:number}|null;
export type UsageModel={model:string,input:number,output:number,sessions:number,cost:number|null};
export type UsageDay={day:string,sessions:number,cost:number|null,input:number,output:number,apiCalls:number};
export type UsageSkill={skill:string,views:number,edits:number,total:number,lastUsed:string|null};
export type UsageTool={tool:string,count:number,percentage:number|null};
export type UsageKind='conversations'|'teamChat'|'tasks'|'routines'|'other';
export type UsageByKind=Record<UsageKind,number>;
export type ProfileUsage={state:'found',older?:true,input:number,output:number,sessions:number,cost:number|null,actual:number|null,apiCalls:number|null,daily:UsageDay[],models:UsageModel[],skills:UsageSkill[]|null,tools:UsageTool[]|null,byKind:UsageByKind|null,hours:number[]|null,streak:number|null,failedRun:boolean|null}|{state:'refused'|'unreachable'|'missing',input:null,output:null,sessions:null,cost:null,actual:null,apiCalls:null,daily:null,models:null,skills:null,tools:null,byKind:null,hours:null,streak:null,failedRun:null};
export const usageKinds:UsageKind[];
export function usageKindOf(row:unknown):UsageKind;
export function readUsage(connection:import('../engine.mjs').EngineConnection,days:number):Promise<ProfileUsage>;
export function isSilentReply(reply:unknown):boolean;
export function titleSession(connection:{address:string,profile:string,key:string},session:string,title:string):Promise<'marked'|'missing'|'invalid'|'refused'|'unreachable'>;
export function readSessionList(connection:import('../engine.mjs').EngineConnection,page?:{offset?:number,limit?:number}):Promise<import('../engine.mjs').SessionListRead>;
export type SessionSearchHit={session:string,root:string,snippet:string};
/** A message of a Bot Chat the words are said in, as a page reads it, and the words of it the Engine matched (#5082). */
export type SaidInChat={message:import('../engine.mjs').SessionMessage,matched:string[]};
export type SessionSearchRead={state:'found',hits:SessionSearchHit[],said?:SaidInChat[]|'unread'|null}|{state:'missing'|'refused'|'unreachable',hits:null};
export function searchSessions(connection:import('../engine.mjs').EngineConnection,text:string,sessions?:string[],also?:{chat?:boolean}):Promise<SessionSearchRead>;
/** The same search of many profiles in one request, by each one's name. */
export function searchProfiles(connection:Omit<import('../engine.mjs').EngineConnection,'profile'>,text:string,asked:{profile:string,sessions:string[],chat?:boolean}[]):Promise<Map<string,SessionSearchRead>>;
export function sessionHeld(connection:import('../engine.mjs').EngineConnection,session:string):Promise<'found'|'missing'|'unreachable'>;
export function findSessionMessage(connection:import('../engine.mjs').EngineConnection,session:string,matches:(message:import('../engine.mjs').SessionMessage)=>boolean,named?:{message?:number,below?:number,row?:number}):Promise<{state:'found',message:import('../engine.mjs').SessionMessage,offset:number}|{state:'missing'|'refused'|'unreachable'}>;
export function readSessionImage(connection:import('../engine.mjs').EngineConnection,session:string,matches:(message:import('../engine.mjs').SessionMessage)=>boolean,n:number):Promise<{state:'found',type:string,body:Uint8Array<ArrayBuffer>}|{state:'missing'|'refused'|'unreachable'|'tooLarge'}>;
export function deleteSession(connection:import('../engine.mjs').EngineConnection,session:string):Promise<'deleted'|'busy'|'refused'|'unreachable'>;
export function exportSession(connection:import('../engine.mjs').EngineConnection,session:string):Promise<{state:'found',body:Uint8Array<ArrayBuffer>}|{state:'missing'|'refused'|'unreachable'|'tooLarge'}>;
export function importSessions(connection:import('../engine.mjs').EngineConnection,payload:{requestId:string,expectedRevision?:number,sessions:object[]}):Promise<{state:'imported',session:string,imported:number,skipped:number}|{state:'refused',detail:string}|{state:'failed'|'unreachable'}>;
export const bridgeCall:string;
export function callsInside(raw:unknown):{tool:string,args:unknown,position:number}[];
