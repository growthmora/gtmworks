import { pushAgentAnswer } from './agent-answer-push.mjs';
import { serviceDb } from './company-engine.mjs';
import { companyEngine } from './engine/handle.mjs';
import { holds, phase } from './holding.mjs';
import { readWhole } from './read-whole.mjs';
import { keepMentions } from './team-chat-mentions.mjs';
import { forgetTeamWaits, teamRun, teamWait } from './open-turns.mjs';

// Whose message in a Team chat is still to be answered (#5081): the Member who sent it is told once when its Turn ended or could
// not finish, and once for each question or Permission request it waits on (lib/agent-answer-push.mjs). A Team chat's message is
// one Run on the Engine (lib/team-chat.ts sendTeamChat), so the Run a send started is what is followed, and nobody else's: a
// Routine's result, another Agent's message and another Member's have a Run of their own or none here.
//
// The Engine tells nobody of a Run's end unless a page has the chat open (ADR 0041 item 4), so the Runs sent and not ended yet
// are read every few seconds, and nothing is read while there are none.
//
// The Members a message mentions (#5084, lib/team-chat-mentions.mjs) are told from here too, once its Run says the Engine's id of the
// send and the chat holds the message, which one waiting behind another Turn does only when its own starts.
//
// Each Run followed is a row while somebody is still to be told of it (#5132, public.team_chat_awaited): who wrote the message, whom it
// mentions and which requests were told, and no word of the chat. One process follows, the one that holds (lib/holding.mjs): it reads
// the rows as it starts, as it takes over and as it takes back, so a Turn that ran while gtmworks started again is told too. Whoever
// tells changes the row first, and one that finds it changed already tells nothing, so a Turn that changes hands is told once. A row
// that cannot be written stops no send: its Run is followed from memory, tried again with each read, and goes in the takeover's record.
// The record holds the others too, for a release from before the rows that takes over as a switch of the pages is undone. A process
// that dies between a row's change and its push tells nobody: a notification lost is better than one that comes twice.
//
// A Run whose end the Engine cannot say, as after it started again itself (`lost`, `paused`), is told to nobody: it may answer the
// message yet, and what a Turn became is never guessed.

/** How often the Runs are read, and how long one is followed, in ms: past any wait of the Engine's for a person. One that mentions
 * a Member is read each `soon` at first, so they are told, and the chat marks their name, while its Turn is still short. */
export const following={every:3000,most:24*60*60*1000,soon:700,soonFor:30_000};
// The Runs told last, so a send repeated with its key (the same Run) is not told again.
const toldMost=1000;
// How often a message a Run that ended had sent is still looked for in its chat, for the Members it mentions.
const looksMost=40;
// How long a row's read or write is waited for, in ms: a database that hangs holds up neither a send nor the next answer for longer.
const rowWait=3000;
const table='team_chat_awaited';
/** @typedef {{run:string,company:string,agent:string,profile:string,person:string,since:number,asked:string[],mentions?:string[],delivery?:string,left?:number,kept?:boolean,keeping?:boolean}} Followed
 * `asked`: the requests told; `mentions`: the Members its message mentions, until they are; `delivery`: the Engine's id of the send;
 * `left`: its end is told, and its message is looked for this many times more; a database that does not answer counts for none;
 * `kept`: it has its row; `keeping`: its row is being written, and it is not read until then */
/** @type {{runs:Map<string,Followed>,over:Set<string>,unread:boolean,timer:ReturnType<typeof setTimeout>|null,tell:typeof pushAgentAnswer,mention:typeof keepMentions}}
 * `unread`: the rows are still to be read here */
const state=/** @type {any} */(globalThis)[Symbol.for('gtmworks.teamChatTold')]??={runs:new Map(),over:new Set(),unread:false,timer:null,tell:pushAgentAnswer,mention:keepMentions};
/** For a test: what tells, in the push's place. @param {typeof pushAgentAnswer} tell */
export const tellWith=tell=>{ state.tell=tell; };
/** For a test: what keeps and tells the mentions. @param {typeof keepMentions} mention */
export const mentionWith=mention=>{ state.mention=mention; };

/** The message this Run carries is this person's, and they are told of its end. `mentions`: the Members it mentions, told of it.
 * Done once its row is written, or could not be: it never fails.
 * @param {{run:string,company:string,agent:string,profile:string,person:string,mentions?:string[]}} sent */
export async function followTeamRun({run,company,agent,profile,person,mentions}) {
 if(state.runs.has(run)||state.over.has(run)) return;
 /** @type {Followed} */
 const one={run,company,agent,profile,person,since:Date.now(),asked:[],...(mentions?.length?{mentions}:{}),keeping:true};
 state.runs.set(run,one);
 later();
 const failure=await keep(one); one.keeping=false;
 if(failure) console.error('Who waits for a Team chat\'s answer was not kept:',failure);
}
/** What the database answers, or why it did not in time. @param {any} query @returns {Promise<{data:any,error:string|null}>} */
const asks=query=>Promise.resolve(query.abortSignal(AbortSignal.timeout(rowWait))).catch(failure=>({data:null,error:failure})).then(({data,error})=>({data,error:error?error.message||'unknown error':null}));
/** Writes the Run's row, unless it is there. Answers why it could not. @param {Followed} one @returns {Promise<string|null>} */
async function keep(one) {
 const db=serviceDb(); if(!db) return null;
 const {error}=await asks(db.from(table).upsert({company_id:one.company,agent_id:one.agent,run_id:one.run,person_id:one.person,delivery_id:one.delivery??null,mentions:one.mentions??[],
  asked:one.asked,told_at:one.left===undefined?null:new Date().toISOString(),since:new Date(one.since).toISOString()},{onConflict:'agent_id,run_id',ignoreDuplicates:true}));
 if(error) return error;
 one.kept=true; return null;
}
/** Changes the Run's row, or removes it with no `values`. False when it is no longer as `where` asks: another process told what this
 * one was about to. One with no row is this process's own. Throws when the database does not answer for a row it has, so it is tried again.
 * @param {Followed} one @param {object|null} values @param {(rows:any)=>any} [where] @returns {Promise<boolean>} */
async function change(one,values,where=rows=>rows) {
 const db=serviceDb(); if(!db) return true;
 const rows=values?db.from(table).update(values):db.from(table).delete();
 const {data,error}=await asks(where(rows.eq('company_id',one.company).eq('agent_id',one.agent).eq('run_id',one.run)).select('run_id'));
 if(!one.kept) return true;
 if(error) throw new Error(`${table}: ${error}`);
 return data.length>0;
}
/** The rows, as the process that now holds takes them up; read again with the next Runs while the database does not answer. One older
 * than a Run is followed for is let go: its answer was read long ago. */
async function readRows() {
 const db=serviceDb(); state.unread=false; if(!db) return;
 try {
  const {error:old}=await asks(db.from(table).delete().lt('since',new Date(Date.now()-following.most).toISOString()));
  const {data,error}=old?{data:null,error:{message:old}}:await readWhole(()=>db.from(table).select('company_id,agent_id,run_id,person_id,delivery_id,mentions,asked,told_at,since,hermes_agents!inner(profile)').order('agent_id').order('run_id').abortSignal(AbortSignal.timeout(rowWait)));
  if(!data) throw new Error(error?.message||'unknown error');
  for(const row of /** @type {any[]} */(data)) {
   const run=row.run_id, profile=row.hermes_agents.profile, here=state.runs.get(run);
   if(!profile) continue;
   /** @type {Followed} */
   const one={run,company:row.company_id,agent:row.agent_id,profile,person:row.person_id,since:Date.parse(row.since),kept:true,
    asked:[...new Set([...row.asked,...here?.asked??[]])],
    ...(row.mentions.length?{mentions:row.mentions}:{}),...(row.delivery_id??here?.delivery?{delivery:row.delivery_id??here?.delivery}:{}),...(row.told_at||here?.left!==undefined?{left:looksMost}:{})};
   // Told by a release from before the rows, which left it.
   if(!here&&!row.told_at&&state.over.has(run)) { await change(one,null); continue; }
   state.runs.set(run,one);
   if(row.told_at) state.over.add(run);
  }
 } catch(failure) { state.unread=true; throw failure; }
}
function later() {
 if(state.timer||!state.runs.size&&!state.unread) return;
 state.timer=setTimeout(()=>{ void readRuns().finally(()=>{ state.timer=null; later(); }); },[...state.runs.values()].some(one=>one.mentions&&Date.now()-one.since<following.soonFor)?Math.min(following.soon,following.every):following.every);
 state.timer.unref?.();
}
/** @param {Followed} one @param {'answered'|'waits'|'failed'} what */
function tell({company,agent,person},what) {
 void state.tell({company,agent,person,what}).catch(failure=>console.error('An answer was not told to its person:',failure?.message||'unknown error'));
}
/** The Run ended. It is followed on while its message's mentions wait. False when another process told it. @param {Followed} one */
async function over(one) {
 const {run}=one; const waits=Boolean(one.mentions&&one.delivery);
 const mine=await change(one,waits?{told_at:new Date().toISOString()}:null,waits?rows=>rows.is('told_at',null):undefined);
 if(waits) one.left=looksMost; else state.runs.delete(run);
 state.over.add(run);
 if(state.over.size>toldMost) state.over.delete(/** @type {string} */(state.over.keys().next().value));
 return mine;
}
async function readRuns() {
 // Another process follows them now; one that is being settled waits for its turn.
 if(!holds()) { if(['follower','taking','page'].includes(phase())) { state.runs.clear(); state.unread=false; forgetTeamWaits(); } return; }
 if(state.unread) await readRows().catch(failure=>console.error('Who waits for a Team chat\'s answer was not read:',failure?.message||'unknown error'));
 /** @type {Map<string,Followed[]>} */
 const byAgent=new Map();
 for(const one of state.runs.values()) if(!one.keeping) byAgent.set(one.agent,[...byAgent.get(one.agent)??[],one]);
 await Promise.all([...byAgent.values()].map(runs=>readAgent(runs).catch(failure=>console.error('A Team chat\'s answers were not read:',failure?.message||'unknown error'))));
}
/** One Agent's Runs, read once. @param {Followed[]} runs */
async function readAgent(runs) {
 const [{company,agent,profile}]=runs;
 await Promise.all(runs.filter(one=>!one.kept).map(keep));
 const engine=(await companyEngine(company))?.on(profile);
 const read=engine?await Promise.all(runs.filter(one=>one.left===undefined).map(async one=>({one,...await engine.runs.read(one.run)}))):[];
 const working=read.filter(({state:now,delivery})=>now==='running'&&delivery);
 const asks=working.length?await engine?.botChat.waiting()??null:[];
 const waiting=asks??[];
 // Given to another process while it was read: that one tells.
 if(!holds()) return;
 // The Agent's face says its chat works while a message sent here runs, and that it waits while that Turn does. Both are
 // taken back only on a read that answered: with no Engine, a Run that could not be read or a list that did not come, what
 // was said stands.
 if(read.some(({state:now})=>now==='running')) teamRun(agent,company,true);
 else if(engine&&!read.some(({state:now})=>now==='unreachable')) teamRun(agent,company,false);
 if(asks?.some(each=>working.some(({delivery})=>delivery===each.delivery))) teamWait(agent,company,true);
 else if(asks&&engine&&!read.some(({state:now})=>now==='unreachable')) teamWait(agent,company,false);
 for(const {one,delivery} of read) if(delivery&&one.delivery!==delivery) { if(one.mentions) await change(one,{delivery_id:delivery}); one.delivery=delivery; }
 for(const {one,state:now} of read) {
  if(!state.runs.has(one.run)||now==='running'||now==='unreachable') continue;
  if(!holds()) return;
  if(!await over(one)) continue;
  if(now==='completed') tell(one,'answered'); else if(now==='failed') tell(one,'failed');
 }
 for(const {one,delivery} of working) for(const {prompt} of waiting.filter(each=>each.delivery===delivery&&!one.asked.includes(each.prompt))) {
  if(!holds()) return;
  const mine=await change(one,{asked:[...one.asked,prompt]},rows=>rows.not('asked','cs',`{${JSON.stringify(prompt)}}`));
  one.asked.push(prompt); if(mine) tell(one,'waits');
 }
 if(engine) await Promise.all(runs.map(one=>tellMentions(engine,one)));
 for(const one of runs) if(Date.now()-one.since>following.most&&state.runs.delete(one.run)) { teamWait(agent,company,false); teamRun(agent,company,false); await change(one,null); }
}
/** The Members the message mentions, told once it is in the chat. @param {any} engine @param {Followed} one */
async function tellMentions(engine,one) {
 const {company,agent,person,delivery,mentions}=one;
 if(!mentions||!delivery||!state.runs.has(one.run)) return;
 const stored=await state.mention(engine,{company,agent,person,delivery,mentions}).catch(failure=>{ console.error('The Members a message mentions were not kept:',failure?.message||'unknown error'); return null; });
 // The message is there and its rows could not be written: it is tried until they are, for as long as a Run is followed.
 if(stored===null) return;
 const last=one.left!==undefined&&(stored||one.left<=1);
 if(last) await change(one,null); else if(stored) await change(one,{mentions:[]});
 if(stored) delete one.mentions; else if(one.left) one.left-=1;
 if(last) state.runs.delete(one.run);
}

/** What this process says to one that takes over. */
export const giveTeamRuns=()=>({runs:new Map([...state.runs].map(([run,one])=>[run,{...one,keeping:false}])),over:state.over});
/** This process holds from now on, as it starts or takes back: it follows the Runs whose rows are kept, in the place of its own.
 * @param {Map<string,Followed>} [others] those with no row */
export function takeKeptRuns(others=new Map()) { state.runs=others; state.unread=true; later(); }
/** The same as it takes over, with what the other process said: of its Runs, those with no row, which is every one of a release from
 * before the rows (#5132). @param {ReturnType<typeof giveTeamRuns>|undefined} given absent from a process of a build before it */
export function takeTeamRuns(given) {
 state.over=given?.over??new Set();
 takeKeptRuns(new Map([...given?.runs??[]].filter(([,one])=>!one.kept)));
}
