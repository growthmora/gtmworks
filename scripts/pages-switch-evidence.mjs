// What the pages' switch proof kept (./ci.sh install pages-switch, #4495, #5322), read into the totals its log prints, from
// the evidence file alone, so another person can judge a run again. scripts/check-install-pages-switch.mjs writes the file.
//   node scripts/pages-switch-evidence.mjs <file>                   its totals and verdict; 0 only when it passed
//   node scripts/pages-switch-evidence.mjs <file> faults <lines> <later>
//                     first adds what the area itself found wrong, a line each: in the switch the file is of, which its
//                     verdict counts, and in the scenarios the area plays after it, which are only told
//
// Every time is in milliseconds on the run's one monotonic clock. The phase `control` is the same work with no switch under
// way; each later phase is the switch's. A file that cannot show what it should is inconclusive, never passed.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** How long the same work runs before the switch begins, and what a person may wait for one answer. */
export const controlMs=30000;
export const waitLimitMs=2000;
/** The share of the requests its cadence asks for that a journey must have made in a phase. */
const enough=0.8;

/** `end` and `status` are null while a request is under way; a status that is no number is the code of what went wrong.
 * @typedef {{at:number,end:number|null,status:number|string|null,phase:string}} Sample */
/** `every` is how often the journey is asked, or null for an act done at chosen moments.
 * @typedef {{every:number|null,samples:Sample[]}} Journey */
/** `to` is when the recording ended; `later` is what the area found wrong after this switch.
 * @typedef {{revision:string|null,builds:{before:string|null,after:string|null},to:number,judged:boolean,phases:{name:string,at:number}[],journeys:Record<string,Journey>,sockets:{tab:string,opened:number,closed:number|null,phase:string|null}[],faults:string[],later?:string[]}} Evidence */
/** @typedef {{asked:number,failed:number,longestMs:number,longestBetweenAnswersMs:number|null}} Totals */

const good=(/** @type {Sample} */ sample)=>typeof sample.status==='number'&&sample.status>=200&&sample.status<300;
const waited=(/** @type {Sample} */ sample)=>/** @type {number} */ (sample.end)-sample.at;

/** @param {Evidence} evidence */
export function totals(evidence) {
 const windows=evidence.phases.map(({name,at},index)=>({name,from:at,to:evidence.phases[index+1]?.at??evidence.to}));
 const lasted=(/** @type {string} */ name)=>windows.filter(window=>window.name===name).reduce((sum,{from,to})=>sum+to-from,0);
 const names=[...new Set(windows.map(({name})=>name))], switching=names.filter(name=>name!=='control');
 const faults=[...evidence.faults], missing=[];
 if(!evidence.judged) missing.push('the run was not judged to its end');
 if(!names.includes('control')) missing.push('no control: nothing to compare the switch with');
 else if(lasted('control')<controlMs) missing.push(`the control lasted ${(lasted('control')/1000).toFixed(1)} s of ${controlMs/1000} s`);
 if(!switching.length) missing.push('no switch was seen');
 if(!Object.keys(evidence.journeys).length) missing.push('no journey was asked');

 /** @type {Record<string,{control:Totals,switch:Totals,phases:Record<string,Totals>}>} */
 const journeys={};
 for(const [name,{every,samples}] of Object.entries(evidence.journeys)) {
  // The time between two good answers, from the first phase's start to the file's end. A gap over the edge of two phases is
  // told once, in the one that holds most of it.
  /** @type {{phase:string,ms:number}[]} */
  const gaps=[];
  if(every!==null&&windows.length) {
   const answers=samples.filter(sample=>good(sample)&&sample.end!==null).map(sample=>Math.min(evidence.to,/** @type {number} */ (sample.end))).sort((a,b)=>a-b);
   let last=windows[0].from;
   for(const at of [...answers,evidence.to]) {
    const from=last, held=(/** @type {{from:number,to:number}} */ window)=>Math.min(at,window.to)-Math.max(from,window.from);
    gaps.push({phase:windows.reduce((most,window)=>held(window)>held(most)?window:most).name,ms:at-from}); last=at;
   }
  }
  const within=(/** @type {string[]} */ wanted)=>{
   const inside=samples.filter(sample=>wanted.includes(sample.phase)), answered=inside.filter(good);
   return {asked:inside.length,failed:inside.filter(sample=>sample.status!==null&&!good(sample)).length,longestMs:Math.round(Math.max(0,...answered.map(waited))),
    longestBetweenAnswersMs:every===null?null:Math.round(Math.max(0,...gaps.filter(gap=>wanted.includes(gap.phase)).map(gap=>gap.ms)))};
  };
  journeys[name]={control:within(['control']),switch:within(switching),phases:Object.fromEntries(switching.map(phase=>[phase,within([phase])]))};

  const failed=samples.filter(sample=>sample.status!==null&&!good(sample));
  if(failed.length) faults.push(`${name}: ${failed.map(sample=>`${sample.status} in ${sample.phase}`).join(', ')}`);
  const slow=samples.filter(sample=>good(sample)&&waited(sample)>=waitLimitMs);
  if(slow.length) faults.push(`${name}: waited ${slow.map(sample=>`${Math.round(waited(sample))} ms in ${sample.phase}`).join(', ')}`);
  const open=samples.filter(sample=>sample.end===null).length;
  if(open) missing.push(`${name}: ${open} not answered when the file was written`);
  if(every===null) {
   if(!journeys[name].control.asked) missing.push(`${name}: never asked in the control`);
   if(!journeys[name].switch.asked) missing.push(`${name}: never asked in the switch`);
  } else for(const phase of names) {
   const count=samples.filter(sample=>sample.phase===phase).length, wanted=lasted(phase)/every;
   if(count<Math.floor(wanted*enough)) missing.push(`${name}: asked ${count} times in ${phase}, too few for one every ${every} ms`);
  }
 }
 const closed=(/** @type {string[]} */ wanted)=>evidence.sockets.filter(socket=>socket.closed!==null&&wanted.includes(socket.phase??'')).length;
 const found=[...new Set(faults)];
 return {verdict:found.length?'failed':missing.length?'inconclusive':'passed',faults:found,missing,later:evidence.later??[],phases:Object.fromEntries(names.map(name=>[name,Math.round(lasted(name))])),journeys,
  closures:{control:closed(['control']),switch:closed(switching),phases:Object.fromEntries(switching.map(name=>[name,closed([name])]))}};
}

if(process.argv[1]===fileURLToPath(import.meta.url)) {
 const [file,add,lines,later]=process.argv.slice(2);
 if(!file||(add&&(add!=='faults'||!later))) { console.error('usage: node scripts/pages-switch-evidence.mjs <file> [faults <lines> <later>]'); process.exit(2); }
 const evidence=JSON.parse(readFileSync(file,'utf8'));
 if(add) {
  const told=(/** @type {string} */ from)=>readFileSync(from,'utf8').split('\n').filter(Boolean);
  evidence.faults=[...new Set([...evidence.faults,...told(lines)])]; evidence.later=told(later);
  writeFileSync(file,`${JSON.stringify(evidence)}\n`);
 }
 const read=totals(evidence);
 console.log(JSON.stringify(read));
 process.exitCode=read.verdict==='passed'?0:1;
}
