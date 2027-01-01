import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { changed, enter, holderAddress, holds, phase, underWay } from './holding.mjs';
import { ownerKey, ownerKeyHeader, ownerKeyMatches } from './open-turns-read.mjs';
import { companyEngine } from './engine/handle.mjs';
import { followOnly, giveTurns, heldSessions, holdTurns, packRecord, recordFormat, settledValue, takeTurns, unpackRecord, warmTurns } from './engine/turns/handover.mjs';
import { forgetTurns, linkKey } from './engine/turns/socket.mjs';
import { stopTurn } from './engine/turns/stop.mjs';
import { forgetScreens, giveScreens, holdScreens, takeScreens } from './screen-stream.mjs';
import { giveTeamRuns, takeKeptRuns, takeTeamRuns } from './team-chat-told.mjs';
import { giveLooking, takeLooking } from './looking.mjs';
import { recordConversationWriter } from './conversation-writers.mjs';
import { logTurnFallback, turnSends } from './conversation-start.mjs';
import { commandRuns } from './conversation-commands.mjs';
import { resumeTurnsAtStart } from './conversation-turns-resume.mjs';
import { supabaseSettings } from './supabase-settings.mjs';
import { addressIn, setWebPlace, webPlace } from './web-place.mjs';
import { pagesServed } from './page-open.mjs';
import { endPassedOn } from './passed-on.mjs';

// One web process takes over from another what it holds while Agents work (#4494, ADR 0081): asked `{ask:'take'}`, the new
// process attaches to the running sessions beside the old one (`warm`), asks for the record (`give`) and says it has it
// (`took`). What makes one of them act and never both:
//
// - the old process stops before its record is made, so nothing in the record can be done twice;
// - the new one acts only once the old one answered `took` with yes, and the old one says yes only while its promise
//   stands: not told within `lease`, it holds again and answers no from then on;
// - after yes the old one acts again only when nothing listens at the new one's address, or it says that it does not hold.
//   One that is slow to answer may still act, so the old one goes on asking and stays still.
//
// The two talk on the install's own network with the key both derive from the service key (lib/open-turns-read.mjs), and
// the record is in one answer between them, never stored. The Updater asks for a takeover when the pages switch to a new
// release while Agents work (#4495, ADR 0088, scripts/pages-switch.sh). Each side writes down what it is from then on
// (lib/web-place.mjs), so a container Docker starts again is never a second holder (`startsAs`).
export const holdingPath='/api/holding';

/** How long the holder waits for the writes it began (`drain`) and for its record to be taken (`lease`), and how often a
 * process that gave looks at the one that took (`watch`), in ms. A person's write waits at most the first two together,
 * under the 2 seconds of spec #4489. `warm` bounds the attaching beforehand, `back` the giving back of a process that stops. */
export const limits={drain:800,lease:900,watch:250,warm:10000,pause:250,tries:60,back:4000};

/** @type {{id:string,to:string,until:number}|null} */
let lent=null;
/** The takeover this process answered yes to last, so the same question asked again gets the same answer. */
let gave='';
/** Whom this process took from, and its own address, while it holds. @type {{from:string,me:string}|null} */
let tookFrom=null;
/** The one look at the process that took: a later one replaces it. */
let watching={};

// The other process, asked.
/** Nothing listens at the address, so no process there acts: refused, or the container and its name are gone. */
const nobody=new Set(['ECONNREFUSED','ENOTFOUND','EHOSTUNREACH']);
/** @param {string} address @param {object} body @param {number} ms @returns {Promise<{state:'answered',status:number,body:any}|{state:'gone'|'silent'}>} */
async function askProcess(address,body,ms) {
 try {
  const answer=await fetch(`${address}${holdingPath}`,{method:'POST',headers:{'content-type':'application/json',[ownerKeyHeader]:await ownerKey()??''},body:JSON.stringify(body),signal:AbortSignal.timeout(ms)});
  const text=await answer.text();
  return {state:'answered',status:answer.status,body:text?unpackRecord(text):null};
 } catch(error) {
  const cause=/** @type {any} */(error)?.cause; const codes=[cause?.code,...(cause?.errors??[]).map((/** @type {any} */ each)=>each?.code)].filter(Boolean);
  return {state:codes.length>0&&codes.every(code=>nobody.has(code))?'gone':'silent'};
 }
}

// The side that gives.
/** @param {string} id @param {string} to @returns {Promise<{status:number,body:object}>} */
async function give(id,to) {
 if(phase()!=='holder') return {status:409,body:{state:phase()}};
 // One process at most may take back what this one held, or two would once both see their holder gone. So the one this
 // took from stops waiting for it first; when it does not answer, it may still, and nothing is given.
 if(tookFrom&&tookFrom.from!==to) {
  const {from,me}=tookFrom;
  const told=await askProcess(from,{ask:'retire',to:me},1000);
  if(told.state==='silent') return {status:409,body:{state:'busy'}};
  tookFrom=null;
 }
 if(phase()!=='holder') return {status:409,body:{state:phase()}};
 enter('draining');
 for(const ends=Date.now()+limits.drain;underWay();) {
  if(Date.now()>=ends) { keep(); return {status:409,body:{state:'busy'}}; }
  await changed(ends-Date.now());
 }
 // From here on nobody acts. The promise is let go by its own time, whatever happens to this answer.
 enter('lent');
 lent={id,to,until:Date.now()+limits.lease};
 const mine=lent;
 setTimeout(()=>{ if(lent===mine) keep(); },limits.lease).unref?.();
 try { return {status:200,body:{format:recordFormat,turns:await giveTurns(),answers:await giveAnswers(),screens:giveScreens(),teamRuns:giveTeamRuns(),looking:giveLooking()}}; }
 catch(error) { console.error('A takeover was not answered:',error instanceof Error?error.message:error); if(lent===mine) keep(); return {status:500,body:{state:'failed'}}; }
}
/** This process goes on holding what it lent. */
function keep() { lent=null; enter('holder'); holdTurns('lent'); holdScreens(); }
/** @param {string} id */
function took(id) {
 if(gave===id) return {status:200,body:{state:'given'}};
 if(!lent||lent.id!==id||Date.now()>=lent.until) return {status:409,body:{state:phase()}};
 const to=lent.to; lent=null; gave=id;
 setWebPlace({as:'page',holder:to,from:null,beside:null});
 followOnly(); enter('follower',to);
 void watchHolder(to);
 return {status:200,body:{state:'given'}};
}
/** The process that took, looked at for as long as this one follows it. @param {string} at */
async function watchHolder(at) {
 const mine=watching={}; const still=()=>watching===mine&&phase()==='follower';
 while(still()) {
  const asked=await askProcess(at,{ask:'state'},2000);
  if(!still()) return;
  if(asked.state==='gone'||asked.state==='answered'&&asked.body?.phase==='page') { takeBack(); return; }
  await new Promise(resolve=>setTimeout(resolve,limits.watch).unref?.());
 }
}
/** This process follows on, and never takes back: another took over from the one it gave to. It passes requests to `to`, which
 * passes them on in its turn. @param {string} to */
function retire(to) {
 if(phase()!=='follower') return {status:409,body:{state:phase()}};
 watching={}; gave=''; setWebPlace({holder:to}); enter('follower',to);
 return {status:200,body:{state:'retired'}};
}
function takeBack() {
 gave='';
 console.error('The process that took over is gone: this one holds again.');
 setWebPlace({as:'owner',holder:null,from:null,beside:holderAddress()});
 tookFrom=null; enter('holder'); holdTurns('follower'); holdScreens();
 // The Turns that began there are found on their Engines, as they are when gtmworks starts, and whom to tell of an answer in its rows.
 resumeTurnsAtStart(); takeKeptRuns();
}

// The answers this process kept for a send or a command asked again, by its key (lib/conversation-start.mjs,
// lib/conversation-commands.mjs): with them, a message sent again after its answer was lost still starts no second Turn.
const keptBy=/** @type {Record<string,Map<string,{at:number,answer:Promise<any>}>>} */({sends:turnSends,commands:commandRuns});
async function giveAnswers() {
 /** @type {Record<string,[string,{at:number,done:any}][]>} */
 const given={};
 for(const [part,kept] of Object.entries(keptBy)) {
  given[part]=[];
  for(const [key,{at,answer}] of kept) { const done=await settledValue(answer); if(done!==undefined) given[part].push([key,{at,done}]); }
 }
 return given;
}
/** @param {Awaited<ReturnType<typeof giveAnswers>>} given */
function takeAnswers(given) {
 for(const [part,kept] of Object.entries(keptBy)) for(const [key,{at,done}] of given[part]??[]) kept.set(key,{at,answer:Promise.resolve(done)});
}

// The side that takes.
const serviceDb=()=>{ const {url}=supabaseSettings(); return createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY??'',{auth:{persistSession:false,autoRefreshToken:false}}); };
/** Every Company's Engine, by the key its socket is known by. @param {any} db */
async function enginePlaces(db) {
 const places=new Map(); const page=500;
 for(let from=0;;from+=page) {
  const {data,error}=await db.from('companies').select('id').order('id').range(from,from+page-1);
  if(error) throw new Error(error.message);
  await Promise.all(data.map(async(/** @type {{id:string}} */ {id})=>{ const place=(await companyEngine(id))?.place(); if(place) places.set(linkKey(place),place); }));
  if(data.length<page) return places;
 }
}
/** The sidebar's lists, read once by a page process that begins to take over, where its start left the reader
 * (lib/lists-at-start.ts, #5321): nobody waits for it, and one that fails fails nothing. */
export function readListsAtTakeover() {
 const slot=Symbol.for('gtmworks.listsAtTakeover'), left=/** @type {any} */(globalThis);
 const read=left[slot]; delete left[slot];
 try { read?.(); } catch(error) { console.error('The lists were not read at a takeover:',error instanceof Error?error.message:error); }
}
/** @typedef {'took'|'holds'|'busy'|'refused'|'gone'|'failed'} Outcome took: this process holds now; holds: it did already;
 * busy: the other never stood still long enough; refused: it cannot give (an earlier release, or no longer the holder);
 * gone: nothing listens there; failed: this process could not take. In all but the first two, nothing changed. */
/** @param {{from:string,me:string,db?:any}} asked the address of the process that holds, and this one's own @returns {Promise<Outcome>} */
async function takeOver({from,me,db=serviceDb()}) {
 const before=phase(), knew=holderAddress();
 if(holds()) return 'holds';
 if(before!=='page'&&before!=='follower') return 'failed';
 watching={}; enter('taking',from);
 /** @param {Outcome} outcome */
 const leave=outcome=>{
  if(before==='page') { forgetTurns(); forgetScreens(); enter('page',knew); } else { followOnly(); enter('follower',from); void watchHolder(from); }
  return outcome;
 };
 try {
  const places=await enginePlaces(db);
  const warm=await askProcess(from,{ask:'warm'},limits.warm);
  if(warm.state!=='answered') return leave(warm.state==='gone'?'gone':'failed');
  if(warm.status!==200||warm.body?.format!==recordFormat) return leave('refused');
  readListsAtTakeover();
  await Promise.race([warmTurns(places,warm.body.sessions),new Promise(resolve=>setTimeout(resolve,limits.warm).unref?.())]);
  for(let tries=0;tries<limits.tries;tries++) {
   // Longer each time: a try holds people's writes for a moment.
   if(tries) await new Promise(resolve=>setTimeout(resolve,limits.pause*Math.min(tries,8)));
   const id=randomUUID();
   enter('claiming',from);
   const given=await askProcess(from,{ask:'give',id,to:me},limits.drain+limits.lease);
   if(given.state==='answered'&&given.status===409&&given.body?.state==='busy') { enter('taking',from); continue; }
   if(given.state!=='answered'||given.status!==200) return leave(given.state==='gone'?'gone':given.state==='answered'?'refused':'failed');
   takeAnswers(given.body.answers); takeScreens(given.body.screens);
   // Who is to be told of an answer in a Team chat, and who is looking at which chat (#5081).
   takeTeamRuns(given.body.teamRuns); takeLooking(given.body.looking);
   const {unplaced,caught}=takeTurns(places,given.body.turns,writer=>(row,uid)=>recordConversationWriter(db,{...writer,row,uid}));
   // An Engine slow to say what was missed holds nobody up: its Turns are held meanwhile as after a dropped socket.
   await Promise.race([caught,new Promise(resolve=>setTimeout(resolve,limits.lease/2))]);
   if(!await claimed(from,id)) { enter('taking',from); continue; }
   if(unplaced) console.error(`A takeover left ${unplaced} Conversations whose Engine is not known here.`);
   setWebPlace({as:'owner',holder:null,from});
   gave=''; tookFrom={from,me}; enter('holder'); holdTurns('claiming'); holdScreens();
   for(const {conversation,of,chat} of given.body.turns.chats) if(of&&chat.turn) void followFallback(db,{company:of.company,conversation,turn:chat.turn,profile:chat.profile});
   resumeTurnsAtStart();
   return 'took';
  }
  return leave('busy');
 } catch(error) {
  console.error('A takeover failed:',error instanceof Error?error.message:error);
  return leave('failed');
 }
}
/** Whether the process that gave said yes. One that no longer listens acts no more, so its record is this one's; one that is
 * silent is asked again, since it may have said yes. @param {string} from @param {string} id */
async function claimed(from,id) {
 for(;;) {
  const answer=await askProcess(from,{ask:'took',id},1000);
  if(answer.state==='answered') return answer.status===200;
  if(answer.state==='gone') return true;
  await new Promise(resolve=>setTimeout(resolve,50));
 }
}
/** The Company's Activity line for a Turn its Fallback model answered (#1485), which the process that sent it was waiting to
 * write; the database keeps one for a Turn. @param {any} db @param {{company:string,conversation:string,turn:string,profile:string}} turn */
async function followFallback(db,{company,conversation,turn,profile}) {
 const engine=(await companyEngine(company))?.on(profile);
 if(engine) await logTurnFallback(db,{company,conversation,turn,engine});
}

/** Before this process stops: what it holds goes back to the process it took it from, while that one still follows. The
 * requests still being answered here then never act beside it. With no such process, nothing is waited for. */
export async function handBack() {
 if(!holds()||!tookFrom) return;
 const {from,me}=tookFrom;
 await askProcess(from,{ask:'take',from:me,me:from},limits.back);
 // Not taken in time: what is still being answered here acts no more, as the other takes back once nothing listens here.
 if(holds()) { followOnly(); enter('follower',from); }
}

/**
 * What this process is as it starts, by the place it had before Docker started it again (lib/web-place.mjs): the role for
 * its settings (GTMWORKS_WEB_ROLE), or undefined for the one they name. One that took over is a page process again while
 * the one it took from is there: that one holds again, or is about to, as it sees this one hold nothing. Two that both
 * start again after the server did find one page process between them, and the one that took holds.
 * @returns {Promise<'owner'|'page'|undefined>}
 */
export async function startsAs() {
 const {as,holder,from}=webPlace();
 if(from) {
  const asked=await askProcess(from,{ask:'state'},limits.warm);
  if(asked.state==='silent'||asked.state==='answered'&&asked.body?.phase!=='page') { setWebPlace({as:'page',holder:from,from:null}); enter('page',from); return 'page'; }
  // Whether its container is there still, only the Updater says, as the switch is over (`settled`).
  setWebPlace({from:null,beside:from});
 }
 if(as==='page') enter('page',holder??null);
 return as;
}
/** What this process answers another web process of the install; a caller without the install's key is answered nothing.
 * @param {string|null} key @param {()=>Promise<any>} read the question, read only once the key is right
 * @returns {Promise<{status:number,text:string}>} */
export async function holdingAnswer(key,read) {
 const say=(/** @type {number} */ status,/** @type {unknown} */ body)=>({status,text:packRecord(body)});
 if(!await ownerKeyMatches(key)) return say(403,{error:'Not allowed'});
 const asked=await read().catch(()=>null);
 const from=addressIn(asked?.from), me=addressIn(asked?.me), to=addressIn(asked?.to), id=typeof asked?.id==='string'?asked.id:'';
 if(asked?.ask==='state') return say(200,{phase:phase(),holder:holderAddress()});
 // Which Plan board Add-on is this version's, while two run (lib/web-place.mjs); none, the install's own name for it.
 if(asked?.ask==='place'&&'planBoard' in asked) { setWebPlace({planBoard:addressIn(asked.planBoard)}); return say(200,{place:webPlace()}); }
 // The process this one took from is gone for good (scripts/pages-switch.sh): nothing goes back to it.
 if(asked?.ask==='settled'&&holds()) { tookFrom=null; setWebPlace({from:null,beside:null,planBoard:null}); pagesServed(null); return say(200,{phase:phase()}); }
 // The build that cannot go back by itself any more, for the open pages of another (lib/page-open.mjs).
 if(asked?.ask==='serves'&&typeof asked.build==='string'&&/^[\w-]{4,128}$/.test(asked.build)) { pagesServed(asked.build); return say(200,{serves:asked.build}); }
 // The gateway sends nobody here any more (scripts/pages-switch.sh): what is passed on and stays open is opened again there.
 if(asked?.ask==='routed') return say(200,{ended:endPassedOn()});
 if(asked?.ask==='warm') return holds()?say(200,{format:recordFormat,sessions:heldSessions()}):say(409,{state:phase()});
 if(asked?.ask==='give'&&id&&to) { const {status,body}=await give(id,to); return say(status,body); }
 if(asked?.ask==='retire'&&to) { const {status,body}=retire(to); return say(status,body); }
 if(asked?.ask==='took'&&id) { const {status,body}=took(id); return say(status,body); }
 // A stop pressed on a page whose Server Actions another process answers (lib/engine/turns/stop.mjs).
 if(asked?.ask==='stop'&&typeof asked.conversation==='string') return say(200,{answer:await stopTurn({conversation:asked.conversation,turn:typeof asked.turn==='string'?asked.turn:undefined})});
 if(asked?.ask==='take'&&from&&me) return say(200,{outcome:await takeOver({from,me})});
 return say(400,{error:'Invalid request'});
}
