// The timing check of #3078: a Conversation page's open beside its two first-page reads, on the pinned Engine with a team
// at work, timed through gtmworks's own driver (lib/engine/: the transport's call limit and slow-listener wait, the
// session read with its Turn-boundary reads, the profile list), in the order the read asked the Engine before #3078 and
// in the order it asks now. Run it through run.sh beside it; it reads the Engine over HTTP only and prints no message
// body, key or private identifier, only counts and times.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,makeProfile,startRun,waitRun,percentile,sleep,cores,loadCores} from '../engine-stack/engine.mjs';
import {readSessionList,readSessionMessages} from '../../../lib/engine/sessions.mjs';
import {listProfiles} from '../../../lib/engine/agents.mjs';
import {forgetListeners} from '../../../lib/engine/transport.mjs';

const OPENS=Number(process.env.PROBE_OPENS||24);
const PROFILES=Number(process.env.PROBE_PROFILES||40);
const TURNS=Number(process.env.PROBE_TURNS||14);
const BUSY=Number(process.env.PROBE_BUSY||4);
// PROBE_LOAD=1 keeps a busy loop on every core of the host while both orders are timed, as on a loaded server.
const LOAD=process.env.PROBE_LOAD==='1';
const PROFILE='conv';
const step='CALL skills_list {"category":"none"}';

// The Engine as gtmworks's driver reaches it: both listeners and the Engine's key, on the Conversation's profile.
const connection={address:engine.run,managementAddress:engine.manage,key:engine.key,profile:PROFILE};

// --- the seed: every message is one a Run stored -----------------------------------------------------------------
async function turn(profile,session,index) {
 const run=await startRun(profile,`Message ${index}.\n${step}\nREPLY Reply ${index}.`,{session_id:session});
 const done=await waitRun(profile,run.run_id);
 if(done.status!=='completed') fail(`seed turn ${index}`,done.status);
}
async function pool(items,width,work) {
 const queue=[...items];
 await Promise.all(Array.from({length:width},async()=>{ for(let item;(item=queue.shift())!==undefined;) await work(item); }));
}

// --- the team at work: Runs in sessions of their own the whole time a mode is timed --------------------------------
function busyTeam(profiles) {
 let on=true; let done=0;
 const workers=Array.from({length:BUSY},async(_,n)=>{
  const profile=profiles[n%profiles.length]; const session=`busy-${randomUUID()}`;
  for(let index=0;on;index++) { await turn(profile,session,index).catch(()=>{}); done++; }
 });
 return async()=>{ on=false; await Promise.all(workers); return done; };
}

// --- what is timed --------------------------------------------------------------------------------------------------
// When the head of each answer arrives (the transport's fetch resolves on it): the Engine's first byte of a message read.
const heads=new Map();
const realFetch=globalThis.fetch;
globalThis.fetch=async(url,init)=>{
 const response=await realFetch(url,init);
 const key=String(url); if(/\/api\/sessions\/[^/]+\/messages\?/.test(key)&&!heads.has(key)) heads.set(key,performance.now());
 return response;
};
// One first-page read as the page's read route asks the Engine. Before #3078: the Engine's whole profile list, then the
// session's page. Now: the session's page, and the list only when it found nothing (lib/conversation-messages.ts).
async function firstPage(mode,session) {
 if(mode==='before') await listProfiles(connection);
 const read=await readSessionMessages(connection,session,{offset:0,limit:50});
 if(mode==='after'&&read.state==='missing') await listProfiles(connection);
 return read;
}
// One open: the page's own Engine reads (the Agent's details read the profile list; the title, the Agent's session list)
// beside two first-page reads at once. Visible is when the first read with the session's messages lands.
async function open(mode,session) {
 heads.clear();
 const start=performance.now();
 const page=Promise.all([listProfiles(connection),readSessionList(connection,{offset:0,limit:50})]);
 const reads=await Promise.all([0,1].map(async()=>{ const read=await firstPage(mode,session); return {at:performance.now()-start,ok:read.state==='found'&&read.messages.length>0,state:read.state}; }));
 await page;
 const first=[...heads.values()].sort((a,b)=>a-b)[0];
 const landed=reads.filter(read=>read.ok).map(read=>read.at);
 return {visible:landed.length?Math.min(...landed):null,reads,firstByte:first===undefined?null:first-start};
}
const stats=values=>values.length?{n:values.length,median:Math.round(percentile(values,50)),p95:Math.round(percentile(values,95))}:{n:0,median:null,p95:null};
async function timeMode(mode,sessions,profiles) {
 forgetListeners();
 const stop=busyTeam(profiles);
 await sleep(2000);
 const opens=[];
 for(let n=0;n<OPENS;n++) opens.push(await open(mode,sessions[n%sessions.length]));
 const runs=await stop();
 const reads=opens.flatMap(one=>one.reads);
 return {mode,opens:opens.length,reads:reads.length,failed:reads.filter(read=>!read.ok).length,
  states:[...new Set(reads.filter(read=>!read.ok).map(read=>read.state))],
  visible:stats(opens.flatMap(one=>one.visible===null?[]:[one.visible])),read:stats(reads.map(read=>read.at)),
  firstByte:stats(opens.flatMap(one=>one.firstByte===null?[]:[one.firstByte])),runs};
}

main(async()=>{
 console.log(`image: ${engine.image}`);
 // The Engine of an install with many Companies: a profile each, and the Conversations' own profile.
 const others=Array.from({length:PROFILES},(_,n)=>`co-${String(n).padStart(4,'0')}`);
 await pool([PROFILE,...others],4,makeProfile);
 const listed=await must('list profiles',manage('/api/profiles'));
 if(listed.profiles.length<PROFILES+1) fail('every profile listed',String(listed.profiles.length));
 // Independent Conversations, each a nonempty session of its own: one per open, so no open reads another's page.
 const sessions=Array.from({length:OPENS},()=>`conv-${randomUUID()}`);
 await pool(sessions.flatMap(session=>Array.from({length:TURNS},(_,index)=>({session,index}))).sort((a,b)=>a.index-b.index),8,({session,index})=>turn(PROFILE,session,index));
 console.log(`seed: ${PROFILES+1} profiles, ${sessions.length} sessions of ${TURNS} turns (${TURNS*4}+ messages each), ${BUSY} Runs at once in the background while timed`);
 const results=[];
 const stopLoad=LOAD?await loadCores():()=>{};
 if(LOAD) console.log(`host: a busy loop on each of its ${cores()} cores while timed`);
 try { for(const mode of ['before','after']) results.push(await timeMode(mode,sessions,others)); } finally { stopLoad(); }
 console.log('\n| Order | Opens | Reads | Failed or timed out | Visible median / p95 | Each read median / p95 | Engine first byte median / p95 | Background Runs |');
 console.log('| --- | --- | --- | --- | --- | --- | --- | --- |');
 for(const r of results) console.log(`| ${r.mode==='before'?'before #3078: profile list, then the page':'#3078: the page alone'} | ${r.opens} | ${r.reads} | ${r.failed}${r.states.length?` (${r.states.join(', ')})`:''} | ${r.visible.median} / ${r.visible.p95} ms | ${r.read.median} / ${r.read.p95} ms | ${r.firstByte.median} / ${r.firstByte.p95} ms | ${r.runs} |`);
 const now=results.find(r=>r.mode==='after');
 if(now.failed) fail('every read lands','failed '+now.failed);
});
