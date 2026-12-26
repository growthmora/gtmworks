// The answers of the probe of a summary that grows at each compaction (growing.sh beside it): how long each Turn waited, in the
// Engine's seconds. It exits non-zero when an answer is not as recorded in docs/engine-probes/prepared-summary.md.
import {readFileSync} from 'node:fs';

const FASTER=60;
// What the Engine and this machine take around a summary is not on the faster clock: two real seconds are let pass.
const SLACK=2*FASTER;
const [,,given,file,beforeFile]=process.argv;
const limit=Number(given), read=path=>JSON.parse(readFileSync(path,'utf8'));
let bad=0;
const answer=(id,got,want)=>{ if(got!==want) bad++; console.log(`${got===want?'':'ANSWER CHANGED '}${id}: ${got}`); };
const seconds=ms=>Math.round(ms*FASTER/1000);
const waited=wait=>wait.tries.reduce((sum,one)=>sum+seconds(one.took),0);
const say=run=>{
 console.log(`${run.name}: six waits in ${run.turns} Turns`);
 for(const wait of run.waits) console.log(`   Turn ${wait.turn} waited ${waited(wait)} s: ${wait.tries.map(one=>one.status!=='committed'?`cut at ${seconds(one.took)} s`:one.failure?`Hermes's fixed text (${one.failure})`:`a summary written in ${seconds(one.wrote)} s${one.prepared?', prepared':''}`).join(', then ')}`);
};
const longest=run=>Math.max(...run.waits.map(waited));
const run=read(file);
say(run);
answer(`G1 no Turn waited longer than the limit of ${limit} s`,longest(run)<=limit+SLACK,true);
if(beforeFile) {
 const before=read(beforeFile);
 say(before);
 answer(`G2 with the limit of before, a Turn waited longer than ${limit} s`,longest(before)>limit+SLACK,true);
 answer('G3 a summary that fits the limit is still written',run.waits.some(wait=>wait.tries.some(one=>one.status==='committed'&&!one.failure)),true);
}
if(bad) { console.error(`PROBE FAILED: ${bad} answer(s) are not as recorded`); process.exit(1); }
console.log('every answer is as recorded');
