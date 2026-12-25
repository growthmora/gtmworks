import { pushAgentAnswer } from './agent-answer-push.mjs';
import { companyEngine } from './engine/handle.mjs';
import { holds, phase } from './holding.mjs';
import { keepMentions } from './team-chat-mentions.mjs';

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
// One process follows, the one that holds (lib/holding.mjs): its list goes in the takeover's record, and one that gave it
// follows no more, so a Turn that changes hands is told once. shortcut: the list is in memory, so a Turn that ran while gtmworks
// started again is told to nobody; the chat says it all the same, and a mention (#5084) that was not in the chat yet is drawn
// there and in no bell. So is a Run whose end the Engine cannot say, as after it started again itself (`lost`, `paused`): it may
// answer the message yet, and what a Turn became is never guessed.

/** How often the Runs are read, and how long one is followed, in ms: past any wait of the Engine's for a person. One that mentions
 * a Member is read each `soon` at first, so they are told, and the chat marks their name, while its Turn is still short. */
export const following={every:3000,most:24*60*60*1000,soon:700,soonFor:30_000};
// The Runs told last, so a send repeated with its key (the same Run) is not told again.
const toldMost=1000;
// How often a message a Run that ended had sent is still looked for in its chat, for the Members it mentions.
const looksMost=40;
/** @typedef {{run:string,company:string,agent:string,profile:string,person:string,since:number,asked:string[],mentions?:string[],delivery?:string,left?:number}} Followed
 * `asked`: the requests told; `mentions`: the Members its message mentions, until they are; `delivery`: the Engine's id of the send;
 * `left`: its end is told, and its message is looked for this many times more; a database that does not answer counts for none */
/** @type {{runs:Map<string,Followed>,over:Set<string>,timer:ReturnType<typeof setTimeout>|null,tell:typeof pushAgentAnswer,mention:typeof keepMentions}} */
const state=/** @type {any} */(globalThis)[Symbol.for('gtmworks.teamChatTold')]??={runs:new Map(),over:new Set(),timer:null,tell:pushAgentAnswer,mention:keepMentions};
/** For a test: what tells, in the push's place. @param {typeof pushAgentAnswer} tell */
export const tellWith=tell=>{ state.tell=tell; };
/** For a test: what keeps and tells the mentions. @param {typeof keepMentions} mention */
export const mentionWith=mention=>{ state.mention=mention; };

/** The message this Run carries is this person's, and they are told of its end. `mentions`: the Members it mentions, told of it.
 * @param {{run:string,company:string,agent:string,profile:string,person:string,mentions?:string[]}} sent */
export function followTeamRun({run,company,agent,profile,person,mentions}) {
 if(state.runs.has(run)||state.over.has(run)) return;
 state.runs.set(run,{run,company,agent,profile,person,since:Date.now(),asked:[],...(mentions?.length?{mentions}:{})});
 later();
}
function later() {
 if(state.timer||!state.runs.size) return;
 state.timer=setTimeout(()=>{ void readRuns().finally(()=>{ state.timer=null; later(); }); },[...state.runs.values()].some(one=>one.mentions&&Date.now()-one.since<following.soonFor)?Math.min(following.soon,following.every):following.every);
 state.timer.unref?.();
}
/** @param {Followed} one @param {'answered'|'waits'|'failed'} what */
function tell({company,agent,person},what) {
 void state.tell({company,agent,person,what}).catch(failure=>console.error('An answer was not told to its person:',failure?.message||'unknown error'));
}
/** The Run ended. It is followed on while its message's mentions wait. @param {Followed} one */
function over(one) {
 const {run}=one;
 if(one.mentions&&one.delivery) one.left=looksMost; else state.runs.delete(run);
 state.over.add(run);
 if(state.over.size>toldMost) state.over.delete(/** @type {string} */(state.over.keys().next().value));
}
async function readRuns() {
 // Another process follows them now; one that is being settled waits for its turn.
 if(!holds()) { if(['follower','taking','page'].includes(phase())) state.runs.clear(); return; }
 /** @type {Map<string,Followed[]>} */
 const byAgent=new Map();
 for(const one of state.runs.values()) byAgent.set(one.agent,[...byAgent.get(one.agent)??[],one]);
 await Promise.all([...byAgent.values()].map(runs=>readAgent(runs).catch(failure=>console.error('A Team chat\'s answers were not read:',failure?.message||'unknown error'))));
}
/** One Agent's Runs, read once. @param {Followed[]} runs */
async function readAgent(runs) {
 const [{company,profile}]=runs;
 const engine=(await companyEngine(company))?.on(profile);
 const read=engine?await Promise.all(runs.filter(one=>one.left===undefined).map(async one=>({one,...await engine.runs.read(one.run)}))):[];
 const working=read.filter(({state:now,delivery})=>now==='running'&&delivery);
 const waiting=working.length?await engine?.botChat.waiting()??[]:[];
 // Given to another process while it was read: that one tells.
 if(!holds()) return;
 for(const {one,delivery} of read) if(delivery) one.delivery=delivery;
 for(const {one,state:now} of read) {
  if(!state.runs.has(one.run)||now==='running'||now==='unreachable') continue;
  over(one);
  if(now==='completed') tell(one,'answered'); else if(now==='failed') tell(one,'failed');
 }
 for(const {one,delivery} of working) for(const {prompt} of waiting.filter(each=>each.delivery===delivery&&!one.asked.includes(each.prompt))) { one.asked.push(prompt); tell(one,'waits'); }
 if(engine) await Promise.all(runs.map(one=>tellMentions(engine,one)));
 for(const one of runs) if(Date.now()-one.since>following.most) state.runs.delete(one.run);
}
/** The Members the message mentions, told once it is in the chat. @param {any} engine @param {Followed} one */
async function tellMentions(engine,one) {
 const {company,agent,person,delivery,mentions}=one;
 if(!mentions||!delivery||!state.runs.has(one.run)) return;
 const kept=await state.mention(engine,{company,agent,person,delivery,mentions}).catch(failure=>{ console.error('The Members a message mentions were not kept:',failure?.message||'unknown error'); return null; });
 // The message is there and its rows could not be written: it is tried until they are, for as long as a Run is followed.
 if(kept===null) return;
 if(kept) delete one.mentions; else if(one.left) one.left-=1;
 if(one.left!==undefined&&(kept||!one.left)) state.runs.delete(one.run);
}

/** What this process follows, for one that takes over; and what another followed, in the place of this one's own. */
export const giveTeamRuns=()=>({runs:state.runs,over:state.over});
/** @param {ReturnType<typeof giveTeamRuns>|undefined} given absent from a process of a build before it */
export function takeTeamRuns(given) {
 state.runs=given?.runs??new Map(); state.over=given?.over??new Set();
 later();
}
