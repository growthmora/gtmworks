import { agentEngine } from './engine/handle.mjs';

// An Agent's standing permissions for a whiteboard (#5427, ADR 0100): the Routines an Administrator picked may use one board. The
// database holds each one, with a print of what every picked Routine runs, and says at every call whether it stands
// (whiteboard_for_agent); who may give, allow again or take back is its own check too. The Engine is asked here for the Routines'
// names and for their prints as they are now, which are never kept but in a permission a person gives.
/**
 * @typedef {'holds'|'changed'|'gone'|'unread'} RoutineState `unread`: the Engine did not say
 * @typedef {{id:string,name:string|null,state:RoutineState,print?:string}} PermittedRoutine `print`: what it runs now, to allow it again
 * @typedef {{id:string,writes:boolean,given_by:string,given_at:string,last_used_at:string|null,mine:boolean,shared:boolean,board:string|null,title:string|null,words:string|null,routines:PermittedRoutine[]}} BoardPermission
 *  `board`, `title`: null on a private board that is not the reader's
 * @typedef {{boards:{id:string,title:string,shared:boolean}[],readers:string[],routines:{id:string,name:string,print:string}[]|null}} BoardChoices `routines`: null when the Engine did not say
 */

/** The Agent's Routines as they are now, by their ids, each with its print. @param {import('./engine/handle.mjs').ProfileEngine|null} engine @returns {Promise<Map<string,{name:string,print:string|null,event:boolean}>|null>} */
async function routinesNow(engine) {
 if(!engine) return null;
 const [listed,prints]=await Promise.all([engine.routines.read(),engine.routines.prints()]);
 if(listed.state!=='found'||!listed.routines||!prints.prints) return null;
 return new Map(listed.routines.map((/** @type {import('./engine.mjs').Routine} */ routine)=>[routine.id,{name:routine.name,print:prints.prints.get(routine.id)??null,event:routine.schedule.kind==='event'}]));
}

/**
 * The Agent's whiteboard permissions as the reader may see them; with `choices`, what an Administrator may give besides. `adds`: whether
 * one may be given at all, by the Agent's profile. An Engine that does not answer leaves each row standing, its Routines' state unread.
 * @param {any} db the reader's session @param {{company:string,agent:unknown,choices?:boolean}} request
 * @returns {Promise<{error:any}|{state:string}|{state:'found',adds:boolean,permissions:BoardPermission[],choices?:BoardChoices}>}
 */
export async function readBoardPermissions(db,{company,agent,choices=false}) {
 const target=await agentEngine(db,{company,agent});
 if(!target.agent) return {state:target.state};
 const [held,offered]=await Promise.all([db.rpc('agent_whiteboard_permissions',{c:company,agent}),choices?db.rpc('permission_choices',{c:company,agent}):null]);
 if(held.error||offered?.error) return {error:held.error??offered.error};
 // With nothing given and nothing being chosen there is nothing to ask the Engine.
 const now=held.data.length||choices?await routinesNow(target.engine):null;
 /** @type {BoardPermission[]} */
 const permissions=held.data.map((/** @type {any} */ row)=>({...row,routines:row.routines.map((/** @type {{id:string,print:string}} */ picked)=>{
  if(!now) return {id:picked.id,name:null,state:'unread'};
  const routine=now.get(picked.id);
  if(!routine) return {id:picked.id,name:null,state:'gone'};
  const state=routine.print===null?'unread':routine.print===picked.print?'holds':'changed';
  return {id:picked.id,name:routine.name,state,...state==='changed'&&row.mine?{print:routine.print}:{}};
 })}));
 return {state:'found',adds:target.agent.own===true,permissions,...offered?{choices:{...offered.data,
  // One made for a webhook alone always starts with the webhook's words, which no permission covers.
  routines:now&&[...now].flatMap(([id,{name,print,event}])=>print===null||event?[]:[{id,name,print}])}}:{}};
}

/** Whether each Routine still runs what the person was shown: what is kept is the print they saw, never a newer one they did not.
 * @param {any} db @param {string} company @param {unknown} agent @param {{id:string,print:string}[]} shown @returns {Promise<string|null>} why not */
async function moved(db,company,agent,shown) {
 const target=await agentEngine(db,{company,agent});
 if(!target.agent) return target.state==='missing'?'permissionNoAgent':'permissionFailed';
 const now=await routinesNow(target.engine);
 if(!now) return 'permissionRoutinesUnread';
 return shown.every(routine=>now.get(routine.id)?.print===routine.print)?null:'permissionRoutineMoved';
}

/** @param {any} db @param {{company:string,agent:unknown,board:unknown,writes:boolean,words:string,routines:{id:string,print:string}[]}} request
 * @returns {Promise<{refused:string}|{error:any}|{id:string}>} */
export async function giveBoardPermission(db,{company,agent,board,writes,words,routines}) {
 const not=await moved(db,company,agent,routines);
 if(not) return {refused:not};
 const {data,error}=await db.rpc('give_whiteboard_permission',{c:company,agent,board,writes,words,routines});
 return error?{error}:{id:data};
}
/** @param {any} db @param {{company:string,agent:unknown,permission:unknown,routine:{id:string,print:string}}} request
 * @returns {Promise<{refused:string}|{error:any}|{allowed:true}>} */
export async function allowRoutineAgain(db,{company,agent,permission,routine}) {
 const not=await moved(db,company,agent,[routine]);
 if(not) return {refused:not};
 const {error}=await db.rpc('allow_routine_again',{c:company,permission,routine:routine.id,print:routine.print});
 return error?{error}:{allowed:true};
}
/** Asks the Engine nothing: a permission is taken back also while it is away. @param {any} db @param {{company:string,permission:unknown}} request
 * @returns {Promise<{error:any}|{taken:boolean}>} */
export async function takeBackPermission(db,{company,permission}) {
 const {data,error}=await db.rpc('take_back_permission',{c:company,permission});
 return error?{error}:{taken:data===true};
}

/** The status of each word a call may be refused with; any other fault is a failure of ours. */
const refusals=/** @type {Record<string,number>} */({permissionNotAllowed:403,permissionNoAgent:404,permissionNoBoard:404,permissionGone:404,permissionInvalid:400,permissionThere:409,permissionRoutineMoved:409,permissionRoutinesUnread:503,permissionFailed:503});
/** @param {unknown} word @returns {{error:string,status:number}|null} */
export const permissionRefusal=word=>typeof word==='string'&&Object.hasOwn(refusals,word)?{error:word,status:refusals[word]}:null;
