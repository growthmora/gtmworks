import { randomUUID } from 'node:crypto';
import { agentRole } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { accessOf, notFound } from './access.mjs';
import { reviewerOf } from './reviewer.mjs';

// The reasons a board's reviewer may choose for an answer (#5838): the ready-made ones until its Admin or its reviewer
// changes the list, which is then the board's own (plan_board.boards.content_reasons). An answer keeps the words of the
// reasons it was given with (content.mjs), so nothing here reaches an answer already given.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** @typedef {{id:string,words:string}} Reason */
/** @typedef {{id:string,words?:string}} Kept a reason as the board holds it: a ready-made one has no words until it is renamed */

/** The ready-made reasons, in the order they are offered, each with the message its words are in (messages/content.en.json). */
const ready=/** @type {Record<string,string>} */(Object.freeze({wording:'contentReasonWording',tone:'contentReasonTone',facts:'contentReasonFacts',length:'contentReasonLength',
 picture:'contentReasonPicture',video:'contentReasonVideo',brand:'contentReasonBrand'}));
/** The most reasons a board has, and the characters of one. */
const most=Object.freeze({reasons:30,words:60});

/** The words of a ready-made reason, or null for another. @param {Connection} db @param {string} id */
export const readyWords=(db,id)=>Object.hasOwn(ready,id)?db.words()(ready[id]):null;
/** @param {Connection} db @param {Kept[]} kept @returns {Reason[]} */
const said=(db,kept)=>kept.map(one=>({id:one.id,words:one.words??readyWords(db,one.id)??one.id}));
/** @param {Connection} db @param {string} board @returns {Promise<Kept[]>} */
const keptOn=async(db,board)=>(await db.query('select content_reasons as kept from plan_board.boards where id=$1',[board]))[0]?.kept??Object.keys(ready).map(id=>({id}));
/** A board's reasons in the order they are offered, each with its words. @param {Connection} db @param {string} board */
export const reasonsOf=async(db,board)=>said(db,await keptOn(db,board));

/** How two reasons are compared: the same words in another case or another form of a letter are the same reason. @param {string} words */
const alike=words=>words.normalize('NFKC').toLowerCase();
/** A reason's words as a person wrote them, on one line. @param {unknown} value */
function wordsWritten(value) {
 const words=typeof value==='string'?value.replace(/\s+/g,' ').trim():'';
 if(!words||[...words].length>most.words||words.includes('\0')||!words.isWellFormed()) throw new Refused(400,'contentReasonWords');
 return words;
}
/** The refusal of a change made on a list that is not what the person saw: it says the list as it is now. @param {Reason[]} now */
export const reasonsChanged=now=>new Refused(409,'contentReasonsChanged',{reasons:now});

/**
 * The reasons an answer was sent with, each by its id: with its words as the reviewer saw them, or by its id alone (an
 * older page). One that is no longer on the board's list, or reads otherwise now, refuses the answer with the list.
 * @param {unknown} given @returns {{id:string,words?:string}[]}
 */
export function reasonsGiven(given) {
 const listed=given??[];
 if(!Array.isArray(listed)||listed.length>most.reasons) throw new Refused(400,'contentAnswerInvalid');
 const chosen=listed.map(one=>{
  if(typeof one==='string'&&Object.hasOwn(ready,one)) return {id:one};
  if(typeof one?.id!=='string'||typeof one.words!=='string') throw new Refused(400,'contentAnswerInvalid');
  return {id:one.id,words:one.words};
 });
 if(new Set(chosen.map(one=>one.id)).size!==chosen.length) throw new Refused(400,'contentAnswerInvalid');
 return chosen;
}
/** The reasons chosen as the board's list has them, in its order. @param {Connection} db @param {string} board @param {{id:string,words?:string}[]} given @returns {Promise<Reason[]>} */
export async function reasonsChosen(db,board,given) {
 if(!given.length) return [];
 const now=await reasonsOf(db,board), chosen=now.filter(one=>given.some(asked=>asked.id===one.id&&(asked.words??one.words)===one.words));
 if(chosen.length!==given.length) throw reasonsChanged(now);
 return chosen;
}

/** Whether a person asks in their own session: no Agent, no rule and nobody signed out. @param {Asker} by */
export const inPerson=by=>Boolean(by.person&&!by.agent&&!by.rule&&by.role!==agentRole);
/** Whether the person may change a board's reasons: its Admin or its reviewer, in their own session. @param {Connection} db @param {Asker} by @param {import('./access.mjs').Access} access */
async function mayChange(db,by,access) {
 if(!inPerson(by)) return false;
 return access.role==='admin'||(await reviewerOf(db,access.id))?.id===by.person;
}
/** The board, locked for a change of its list by whoever may make it, or refused. @param {Connection} db @param {Asker} by @param {string} board @param {{lock?:boolean}} [options] */
async function listFor(db,by,board,{lock=true}={}) {
 const access=await accessOf(db,by,board,{lock});
 if(!access.reads) throw notFound();
 if(!await mayChange(db,by,access)) throw new Refused(403,'contentReasonsWho');
 if(lock&&access.closed) throw new Refused(409,'boardClosed');
 return access;
}

/** @param {StoreFrame} frame */
export const contentReasonsStore=({inCompany})=>{
 /**
  * One change of a board's list, made under its lock on the list as it is then, so two people's changes are both kept.
  * It answers the whole list. @param {Asker} by @param {string} boardId @param {(kept:Kept[],now:Reason[])=>Kept[]} change
  */
 const changed=(by,boardId,change)=>inCompany(by,async db=>{
  const board=await listFor(db,by,boardId), kept=await keptOn(db,board.id), next=change(kept,said(db,kept));
  if(next!==kept) await db.query('update plan_board.boards set content_reasons=$2::jsonb where id=$1',[board.id,JSON.stringify(next)]);
  return {reasons:said(db,next)};
 });
 /** Refuses words another reason of the list has. @param {Reason[]} now @param {string} words @param {string} [itself] */
 const once=(now,words,itself)=>{ if(now.some(one=>one.id!==itself&&alike(one.words)===alike(words))) throw new Refused(400,'contentReasonTwice',{reasons:now}); };
 return {
  /** A board's reasons, for whoever may change them. @param {Asker} by @param {string} boardId */
  contentReasons:(by,boardId)=>inCompany(by,async db=>({reasons:await reasonsOf(db,(await listFor(db,by,boardId,{lock:false})).id)}),{snapshot:true}),

  /** A reason added at the end. @param {Asker} by @param {string} boardId @param {{words?:unknown}} body */
  addContentReason:async(by,boardId,body)=>{
   const words=wordsWritten(body.words);
   return changed(by,boardId,(kept,now)=>{
    once(now,words);
    if(kept.length>=most.reasons) throw new Refused(400,'contentReasonsMany',{reasons:now});
    return [...kept,{id:randomUUID(),words}];
   });
  },

  /**
   * A reason (`reason`, its id) renamed (`words`, with `was`, the words the person saw) or moved before another (`before` its id, null the
   * end). One renamed or removed by someone meanwhile is left as it is, and the person is told what the list says now.
   * @param {Asker} by @param {string} boardId @param {{reason?:unknown,words?:unknown,was?:unknown,before?:unknown}} body
   */
  changeContentReason:async(by,boardId,body)=>{
   const reason=String(body.reason), words=body.words===undefined?null:wordsWritten(body.words);
   return changed(by,boardId,(kept,now)=>{
    const at=now.findIndex(one=>one.id===reason);
    if(words!==null) {
     if(now[at]?.words===words) return kept;
     if(at<0||now[at].words!==body.was) throw reasonsChanged(now);
     once(now,words,reason);
     return kept.map(one=>one.id===reason?{id:one.id,words}:one);
    }
    if(body.before!==null&&typeof body.before!=='string') throw new Refused(400,'contentAnswerInvalid');
    const rest=kept.filter(one=>one.id!==reason), to=body.before===null?rest.length:rest.findIndex(one=>one.id===body.before);
    if(at<0||to<0) throw reasonsChanged(now);
    return [...rest.slice(0,to),kept[at],...rest.slice(to)];
   });
  },

  /** A reason taken off the list, unless someone renamed it since the person saw it (`was`); gone already, nothing changes. @param {Asker} by @param {string} boardId @param {{reason?:unknown,was?:unknown}} body */
  removeContentReason:(by,boardId,{reason,was})=>changed(by,boardId,(kept,now)=>{
   const there=now.find(one=>one.id===reason);
   if(!there) return kept;
   if(there.words!==was) throw reasonsChanged(now);
   return kept.filter(one=>one.id!==reason);
  }),
 };
};
