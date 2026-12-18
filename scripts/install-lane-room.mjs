// The install lane's floor (#3681): how much free space the host's Docker must have before `./ci.sh install` starts its
// machine for a whole run (scripts/install-lane-machine.sh `room`, whole_floor_gb). The floor is the most free space a
// whole run takes, plus a stated margin, and only a sample of one complete default run can certify it: an aborted run, one area alone, or a run
// that skipped a fixed release never reached the space the rest would have taken.
//   INSTALL_ROOM_SAMPLES=<file> ./ci.sh install      samples a whole run (ci.sh, install-lane-machine.sh `sample`)
//   node scripts/install-lane-room.mjs <file>        judges it: what ran, the lowest free space and where, the floor
// It exits 1, naming what is missing, for a sample that cannot certify a floor.
//
// A sample is one line per event, each starting with its time in seconds:
//   <t> run <commit> <area|all>      what ran         <t> release <area> <commit>   a fixed release image built for it
//   <t> room <kB>                    the room check   <t> store <driver status>     the machine's image store
//   <t> free <kB|unread>             every 5 s        <t> area <function>           an area's start (ci-install-check.sh)
//   <t> end                          the proof passed, before its machine is removed

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=join(dirname(fileURLToPath(import.meta.url)),'..');
/** GiB in kB: df's unit, and the unit the floors are checked in. */
const gib=1024*1024;
/** The margin over the measured drop (#3681): what a later run may take beyond the one measured, from an image or an
 * area that grew since, or a slower pruning of the machine's own store. */
export const marginGb=4;
/** The longest gap between two readings a sample may have: a sampler that stopped saw no low point after it. */
const longestGap=30;

/** The areas a whole run runs, in order, as the proof's own dispatch names them (scripts/ci-install-check.sh `all`). */
export function wholeRunAreas(script=readFileSync(join(root,'scripts/ci-install-check.sh'),'utf8')) {
 const all=script.split('\n').find(line=>/^ all\)/.test(line))??'';
 return [...all.matchAll(/mark_area ([a-z][a-z0-9_]*);/g)].map(([,area])=>area);
}
/** The areas a whole run builds a fixed release for (ci.sh `release_areas`, #3640). */
export function wholeRunReleases(lane=readFileSync(join(root,'ci.sh'),'utf8')) {
 return (/^ {2}release_areas=\$\{1:-([a-z -]+)\}$/m.exec(lane)?.[1]??'').split(' ').filter(Boolean);
}

/** @typedef {{at:number,kind:string,words:string[]}} Event */
/** A sample's events, in the order written. @param {string} text @returns {Event[]} */
export function parseSamples(text) {
 return text.split('\n').map(line=>line.trim().split(/\s+/)).filter(parts=>parts.length>=2&&/^\d+$/.test(parts[0]))
  .map(([at,kind,...words])=>({at:Number(at),kind,words}));
}

/**
 * Judges a sample: the floor it certifies, or why it certifies none.
 * @param {Event[]} events
 * @param {{areas?:string[],releases?:string[],margin?:number}} [expected]
 */
export function judge(events,{areas=wholeRunAreas(),releases=wholeRunReleases(),margin=marginGb}={}) {
 /** @type {string[]} */
 const refused=[];
 // The lists are read from the scripts: one that reads as empty (the dispatch rewritten) certifies nothing.
 if(!areas.length) refused.push('the proof\'s dispatch names no area for a whole run');
 if(!releases.length) refused.push('the lane names no fixed release a whole run builds');
 const run=events.find(event=>event.kind==='run');
 if(!run) refused.push('it names no run');
 else if(run.words[1]!=='all') refused.push(`it is a run of one area (${run.words[1]}), not the whole proof`);
 const built=new Set(events.filter(event=>event.kind==='release').map(event=>event.words[0]));
 for(const area of releases) if(!built.has(area)) refused.push(`it built no fixed release for ${area}`);
 const store=events.find(event=>event.kind==='store');
 if(!store) refused.push('it names no image store of the machine');
 else if(!store.words.includes('driver-type=io.containerd.snapshotter.v1')) refused.push(`its machine ran another image store (${store.words.join(' ')}), not the containerd store`);
 const room=events.find(event=>event.kind==='room');
 const end=events.find(event=>event.kind==='end');
 if(!room) refused.push('it has no reading of the room check');
 const ran=events.filter(event=>event.kind==='area');
 const names=ran.map(event=>event.words[0]);
 const missing=areas.filter(area=>!names.includes(area));
 if(missing.length) refused.push(`it stopped after ${names.at(-1)??'no area'}: ${missing.join(', ')} never ran`);
 else if(names.join(' ')!==areas.join(' ')) refused.push(`its areas ran as ${names.join(', ')}, not the proof's ${areas.join(', ')}`);
 if(!end) refused.push('it did not reach the proof\'s end');
 const readings=events.filter(event=>event.kind==='free');
 if(readings.some(event=>!/^\d+$/.test(event.words[0]??''))) refused.push('a reading of the free space was not read');
 const from=room?.at??0, to=end?.at??Infinity;
 const inRun=readings.filter(event=>event.at>=from&&event.at<=to&&/^\d+$/.test(event.words[0]));
 const times=[from,...inRun.map(event=>event.at),...(end?[end.at]:[])];
 const gap=Math.max(0,...times.slice(1).map((at,index)=>at-times[index]));
 if(gap>longestGap) refused.push(`its readings stop for ${gap} s, more than ${longestGap} s`);
 for(const area of ran) if(!inRun.some(event=>event.at>=area.at)) refused.push(`no reading after ${area.words[0]} began`);
 if(refused.length) return {certified:false,refused};
 const roomKb=Number(/** @type {Event} */ (room).words[0]);
 // Each reading belongs to the area begun last before it was written (the file's order, not its time: a reading and an
 // area's start can share a second).
 let current='start', lowestKb=roomKb, lowestIn='start';
 /** @type {Record<string,number>} */
 const lowestByArea={};
 for(const event of events) {
  if(event.kind==='area') current=event.words[0];
  if(event.kind!=='free'||!inRun.includes(event)) continue;
  const kb=Number(event.words[0]);
  lowestByArea[current]=Math.min(lowestByArea[current]??Infinity,kb);
  if(kb<lowestKb) { lowestKb=kb; lowestIn=current; }
 }
 const dropKb=Math.max(0,roomKb-lowestKb);
 const gb=(/** @type {number} */ kb)=>Math.round(kb/gib*10)/10;
 return {certified:true,revision:/** @type {Event} */ (run).words[0],store:'containerd',releases:[...built],areas:names,minutes:Math.round(((/** @type {Event} */ (end).at)-from)/60),readings:inRun.length,
  roomGb:gb(roomKb),lowestGb:gb(lowestKb),lowestIn,dropGb:gb(dropKb),marginGb:margin,floorGb:Math.ceil(dropKb/gib+margin),
  lowestByArea:Object.fromEntries(Object.entries(lowestByArea).map(([area,kb])=>[area,gb(kb)]))};
}

if(process.argv[1]===fileURLToPath(import.meta.url)) {
 const file=process.argv[2];
 if(!file) { console.error('usage: node scripts/install-lane-room.mjs <samples>'); process.exit(2); }
 const verdict=judge(parseSamples(readFileSync(file,'utf8')));
 if(!verdict.certified) { console.error(`this sample certifies no floor: ${verdict.refused.join('; ')}`); process.exit(1); }
 console.log(JSON.stringify(verdict,null,1));
}
