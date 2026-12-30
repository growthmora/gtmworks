import { maxCarried, carriedKey } from './carried-boards.mjs';
import { boardTab, tabBoard } from './chat-tabs.mjs';
import { planBoardAsked } from './plan-board-gate.mjs';
import { memberRole } from './shared-reads.mjs';
import { tabBoards } from './tab-boards.mjs';
import { isTaskId } from './task-id.mjs';
import { isUuid } from './uuid.mjs';
import { joinTask } from './whiteboards/joins.mjs';
import { worksOf } from './whiteboards/works.mjs';

// Which boards, Tasks and nodes a message may carry (#5173), asked as the person who sends it, each time, of what holds them: a
// board's name as their own tabs are told it (lib/tab-boards.mjs), a Task as a joined node reads it, a node of a whiteboard they may
// read. The page names them by ids alone and nothing of the answer is kept: it is written into the message (lib/carried-boards.mjs).
// A Plan board is named only while the chat's Agent is on it (ADR 0068), and in a chat other people read, a board only when every one
// of them may see it.
/** @typedef {import('./carried-boards.mjs').BoardRef} BoardRef @typedef {import('./carried-boards.mjs').BoardCarried} BoardCarried @typedef {import('./carried-boards.mjs').CarriedRef} CarriedRef */
/** What a board is to a chat. `agentOff`: a Plan board its Agent is not on, whether this person may add it there, and who may.
 * `closed`: somebody who reads the chat may not see it. `gone`: deleted, archived or not this person's to see.
 * @typedef {{state:'sees',name:string}|{state:'agentOff',name:string,mayAdd:boolean,admins:string[]}|{state:'closed'|'gone'|'unread'}} BoardSeen */
/** `everyone`: the ids of all who read the chat, null for a person's own private one. @typedef {{company:string,person:string,agent:string,everyone:string[]|null}} Chat */
/** @typedef {{names?:typeof tabBoards,plan?:typeof planBoardAsked,works?:typeof worksOf}} Reads */

/** What the ids of one message take in a request sent as JSON, at most. */
export const carriedJsonChars=(maxCarried+1)*300;
/** @param {unknown} value @returns {BoardRef|null} */
export function boardAsked(value) {
 const {kind,id}=/** @type {any} */(value)??{};
 if(typeof id!=='string'||!['whiteboard','kanban','plan'].includes(kind)) return null;
 const board=tabBoard(boardTab({kind,id:id.toLowerCase()})); return board;
}
/** What a page asks a message to carry, or null when it is not in that form: the board beside the chat at most once, and at most
 * five Tasks and nodes, none twice. A form sends it as text. @param {unknown} value @returns {CarriedRef[]|null} */
export function carriedAsked(value) {
 if(value===undefined||value===null) return [];
 if(typeof value==='string') try { value=JSON.parse(value); } catch { return null; }
 if(!Array.isArray(value)||value.length>maxCarried+1) return null;
 /** @type {CarriedRef[]} */ const refs=[];
 for(const one of value) {
  const board=boardAsked(one?.board), thing=one?.thing; if(!board) return null;
  if(thing===undefined) refs.push({board});
  else if(board.kind==='kanban'?isTaskId(thing):board.kind==='whiteboard'&&isUuid(thing)) refs.push({board,thing:board.kind==='kanban'?thing:thing.toLowerCase()});
  else return null;
 }
 return refs.filter(ref=>!ref.thing).length<=1&&refs.filter(ref=>ref.thing).length<=maxCarried&&new Set(refs.map(carriedKey)).size===refs.length?refs:null;
}

/** What a board is to a chat now, for this person. @param {any} db reads as them @param {Chat&{board:BoardRef}} at @param {Reads} [reads] @returns {Promise<BoardSeen>} */
export async function boardSeen(db,{company,person,agent,everyone,board},{names=tabBoards,plan=planBoardAsked}={}) {
 const {data:member}=await memberRole(db,company,person); if(!member?.role) return {state:'unread'};
 const tab=boardTab(board); const role=member.role;
 const [named,rest]=await Promise.all([names(db,{company,person,role},[tab]),
  board.kind==='plan'?planMembers(db,{company,person,role,board:board.id},plan):board.kind==='whiteboard'&&everyone?shared(db,company,board.id):null]);
 if(!Object.hasOwn(named,tab)) return {state:'unread'};
 const name=named[tab]; if(name===null) return {state:'gone'};
 if(board.kind!=='plan') return rest===null?{state:'sees',name}:rest===undefined?{state:'unread'}:rest?{state:'sees',name}:{state:'closed'};
 const on=/** @type {Awaited<ReturnType<typeof planMembers>>} */(rest); if(!on) return {state:'unread'};
 if(everyone&&on.visibility==='private') {
  const {data:owners,error}=await db.from('members').select('person_id').eq('company_id',company).eq('role','owner').is('removed_at',null); if(error||!Array.isArray(owners)) return {state:'unread'};
  // An Administrator reads every board of the Company, on it or not.
  const reads=new Set([...on.members.map(one=>one.id),...owners.map((/** @type {{person_id:string}} */ one)=>one.person_id)]);
  if(!everyone.every(one=>reads.has(one))) return {state:'closed'};
 }
 if(on.members.some(one=>one.agent&&one.id===agent)) return {state:'sees',name};
 return {state:'agentOff',name,mayAdd:on.you?.mayAdd===true,admins:on.members.filter(one=>!one.agent&&one.role==='admin'&&one.name).map(one=>one.name)};
}
/** @param {any} db @param {string} company @param {string} board @returns {Promise<boolean|undefined>} undefined when it could not be read */
async function shared(db,company,board) {
 const {data,error}=await db.from('whiteboards').select('shared').eq('id',board).eq('company_id',company).maybeSingle();
 return error?undefined:data?.shared===true;
}
/** @param {any} db @param {{company:string,person:string,role:string,board:string}} at @param {typeof planBoardAsked} plan
 * @returns {Promise<{visibility:string,members:{id:string,name:string,role:string,agent?:boolean}[],you?:{mayAdd?:boolean}}|null>} */
async function planMembers(db,{company,person,role,board},plan) {
 const {data:row}=await db.from('companies').select('id,slug,name').eq('id',company).maybeSingle(); if(!row) return null;
 const said=await plan(db,{company:row,role,person},{path:`/api/boards/${board}/members`});
 // One they may not read is told by its name's own read.
 return said.state!=='answered'?null:said.status===404?{visibility:'private',members:[]}:said.status===200&&Array.isArray(said.answer?.members)?said.answer:null;
}

/** Whether what a sent message carried is still there for this person, as a press on its chip asks. @typedef {'here'|'boardGone'|'thingGone'|'unread'} CarriedThere */
/** @param {any} db reads as them @param {{company:string,person:string,ref:CarriedRef}} at @param {Reads} [reads] @returns {Promise<CarriedThere>} */
export async function carriedThere(db,{company,person,ref:{board,thing}},{names=tabBoards,works=worksOf}={}) {
 const {data:member}=await memberRole(db,company,person); if(!member?.role) return 'unread';
 const tab=boardTab(board), join=board.kind==='kanban'&&thing?joinTask(board.id,thing):null;
 const [named,tasks,nodes]=await Promise.all([names(db,{company,person,role:member.role},[tab]),join?works(db,{company,person,joins:[join]}):null,
  board.kind==='whiteboard'&&thing?nodesOf(db,[{board:board.id,node:thing}]):null]);
 if(!Object.hasOwn(named,tab)) return 'unread';
 if(named[tab]===null) return 'boardGone';
 if(join) { const state=tasks?.works[join]?.state; return !state||state==='unread'?'unread':state==='found'?'here':'thingGone'; }
 return board.kind==='whiteboard'&&thing?!nodes?'unread':nodes.size?'here':'thingGone':'here';
}

/** Who reads a chat beside the person who writes in it: everyone who may read the Agent's Team chat, and in a private Conversation of
 * another person's (#3903) that person. Null for their own; undefined when it could not be read.
 * @param {any} db @param {{company:string,person:string,agent:string,conversation?:string}} chat @returns {Promise<string[]|null|undefined>} */
export async function readersOf(db,{company,person,agent,conversation}) {
 if(!conversation) {
  const {data,error}=await db.rpc('team_chat_readers',{c:company,agent});
  return error||!Array.isArray(data)?undefined:data.map((/** @type {{person:string}} */ one)=>one.person);
 }
 const {data,error}=await db.from('conversations').select('person_id').eq('id',conversation).eq('company_id',company).maybeSingle();
 return error?undefined:!data?.person_id||data.person_id===person?null:[person,data.person_id];
}

/** @type {Record<string,{error:string,status:number}>} */
const refusals={agentOff:{error:'carriedAgentOff',status:409},closed:{error:'carriedNotEveryone',status:409},gone:{error:'carriedGone',status:409},unread:{error:'carriedUnread',status:503}};
/** What a message carries, with its names and words as they are now, or why it may not: one of them refused sends nothing.
 * `again`: of a message already in the chat, asked for again (Regenerate, an edit, Send again), which has no box to take a chip out of:
 * what may no longer be named is left out, and the message goes with the rest.
 * @param {any} db the sender's session @param {{company:string,person:string,agent:string,conversation?:string,refs:readonly CarriedRef[],again?:boolean}} send without `conversation`, the Agent's Team chat
 * @param {Reads} [reads] @returns {Promise<{state:'ok',carries:BoardCarried[]}|{state:'refused',error:string,status:number}>} */
export async function carriedFor(db,{company,person,agent,conversation,refs,again=false},reads={}) {
 if(!refs.length) return {state:'ok',carries:[]};
 const refused=(/** @type {string} */ why)=>({state:/** @type {const} */('refused'),...refusals[why]});
 const everyone=await readersOf(db,{company,person,agent,conversation}); if(everyone===undefined) return refused('unread');
 const boards=new Map(refs.map(({board})=>[carriedKey({board}),board]));
 const tasks=refs.flatMap(({board,thing})=>board.kind==='kanban'&&thing?[/** @type {string} */(joinTask(board.id,thing))]:[]);
 const [seen,works,nodes]=await Promise.all([
  Promise.all([...boards].map(async([key,board])=>/** @type {const} */([key,await boardSeen(db,{company,person,agent,everyone,board},reads)]))).then(all=>new Map(all)),
  tasks.length?(reads.works??worksOf)(db,{company,person,joins:tasks}):null,
  nodesOf(db,refs.flatMap(({board,thing})=>board.kind==='whiteboard'&&thing?[{board:board.id,node:thing}]:[]))]);
 /** @type {BoardCarried[]} */ const carries=[];
 for(const {board,thing} of refs) {
  const at=/** @type {BoardSeen} */(seen.get(carriedKey({board}))); if(at.state!=='sees') { if(again&&at.state!=='unread') continue; return refused(at.state); }
  const named={...board,name:at.name}; if(!thing) { carries.push({board:named}); continue; }
  if(board.kind==='kanban') {
   const work=works?.works[/** @type {string} */(joinTask(board.id,thing))]; if(work?.state!=='found') { if(again&&work&&work.state!=='unread') continue; return refused(!work||work.state==='unread'?'unread':'gone'); }
   carries.push({board:named,thing:{id:thing,words:work.title}}); continue;
  }
  const words=nodes?.get(`${board.id}/${thing}`); if(words===undefined) { if(again&&nodes) continue; return refused(nodes?'gone':'unread'); }
  carries.push({board:named,thing:{id:thing,words}});
 }
 return {state:'ok',carries};
}
/** The words of nodes, of the whiteboards the reader may read, by board and node; null when they could not be read.
 * @param {any} db @param {{board:string,node:string}[]} asked @returns {Promise<Map<string,string>|null>} */
async function nodesOf(db,asked) {
 if(!asked.length) return new Map();
 const {data,error}=await db.from('whiteboard_items').select('board_id,id,data').in('board_id',[...new Set(asked.map(one=>one.board))]).in('id',asked.map(one=>one.node)).eq('removed',false);
 return error||!Array.isArray(data)?null:new Map(data.map((/** @type {{board_id:string,id:string,data:{title?:unknown}}} */ row)=>[`${row.board_id}/${row.id}`,typeof row.data?.title==='string'?row.data.title:'']));
}
