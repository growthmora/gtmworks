// The check of #1098 (spec #1089): marking and unmarking a session archived on the pinned Engine, one and twenty in one
// act, answers within the budget a save in Settings is held to: its confirmed state back within 2 s (#661). Run it
// through run.sh beside it. The writes go through gtmworks's own driver (lib/engine/sessions.mjs, markSession), on the
// listener and route an archive takes, so its limit of open calls to one listener (lib/engine/transport.mjs,
// callLimit) is part of what is timed; every answer is then read back from the Engine's own session list.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,makeProfile,startRun,waitRun,percentile,timed,ms,loadCores,loadAverage,cores} from '../engine-stack/engine.mjs';
import {markSession,readSessionList} from '../../../lib/engine/sessions.mjs';

const ROUNDS=Number(process.env.PROBE_ROUNDS??20);
// A round count that times nothing would pass with no time at all.
if(!Number.isSafeInteger(ROUNDS)||ROUNDS<1) { console.error(`PROBE_ROUNDS is a whole number of rounds above 0, not ${process.env.PROBE_ROUNDS}`); process.exit(2); }
const MANY=20;
const BUDGET=2; // seconds (#661: the confirmed state is back within 2 s)
const profile='alpha';
const connection={address:engine.run,managementAddress:engine.manage,profile,key:engine.key};

// Each session is one a Run made, as a Conversation's is: its first message stored by the Engine itself.
async function seed(count) {
 const sessions=[];
 for(let index=0;index<count;index++) {
  const session=`gtmworks-${randomUUID()}`;
  const run=await startRun(profile,`Message ${index}.\nREPLY Reply ${index}.`,{session_id:session});
  const done=await waitRun(profile,run.run_id);
  if(done.status!=='completed') fail(`seed session ${index}`,JSON.stringify(done).slice(0,400));
  sessions.push(session);
 }
 return sessions;
}
// The Engine's own list, every session with its archived mark, read on the management listener.
async function marks() {
 const read=await readSessionList({...connection,address:engine.manage});
 if(read.state!=='found') fail('read the session list',read.state);
 return new Map(read.sessions.map(session=>[session.id,session.archived]));
}
async function write(sessions,archived) {
 const {seconds,value}=await timed(()=>Promise.all(sessions.map(session=>markSession(connection,session,archived))));
 const refused=value.filter(answer=>answer!=='marked');
 if(refused.length) fail(`mark ${sessions.length} archived=${archived}`,value.join(', '));
 const held=await marks();
 for(const session of sessions) if(held.get(session)!==archived) fail(`read back ${session} archived=${archived}`,String(held.get(session)));
 return seconds;
}

main(async()=>{
 console.log(`engine: ${engine.image}`);
 await makeProfile(profile);
 const sessions=await seed(MANY+1);
 const one=sessions[MANY], many=sessions.slice(0,MANY);
 // The answers that are not a mark: a session the Engine does not hold, and a profile it does not know.
 const unknown=await markSession(connection,`gtmworks-${randomUUID()}`,true);
 const noProfile=await markSession({...connection,profile:'nobody'},one,true);
 // Quiet, then with every core of the host busy (a load average of its core count), as a busy install's server is.
 const lines=[];
 for(const busy of [false,true]) {
  const stop=busy?await loadCores({timeout:480000}):null;
  try {
   const times={oneArchive:[],oneRestore:[],manyArchive:[],manyRestore:[]};
   for(let round=0;round<ROUNDS;round++) {
    times.oneArchive.push(await write([one],true));
    times.oneRestore.push(await write([one],false));
    times.manyArchive.push(await write(many,true));
    times.manyRestore.push(await write(many,false));
   }
   const label=busy?`busy (load ${loadAverage().toFixed(1)} on ${cores()} cores)`:'quiet';
   for(const [name,values] of Object.entries(times)) {
    const line={name:`${label} ${name}`,p50:percentile(values,50),p95:percentile(values,95),max:Math.max(...values)};
    lines.push(line);
    console.log(`${line.name}: p50 ${ms(line.p50)}, p95 ${ms(line.p95)}, max ${ms(line.max)} over ${ROUNDS} rounds`);
   }
  } finally { stop?.(); }
 }
 console.log(`a session the Engine does not hold: ${unknown}; a profile it does not know: ${noProfile}`);
 const within=lines.every(line=>line.max<BUDGET);
 console.log(`verdict: ${within?'within':'NOT within'} the ${BUDGET} s budget`);
 if(unknown!=='missing') fail('an unknown session answers missing',unknown);
 if(!within) process.exit(1);
});
