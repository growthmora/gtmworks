#!/usr/bin/env node
// Which plugins a release is proven with, and which it names (#5815). An install's pages move alone, in seconds, only when
// the release names the plugin its Engines run; `main` publishes a build every half hour, so an install outran the
// last three plugins (#4544) within hours. A release is proven with every plugin the builds of the last two days carried.
//
//   node scripts/plugins-proven.mjs choose <base commit> < <the published main image's index>
//        prints `plan=` and `prove=` for $GITHUB_OUTPUT: every plugin with what is to be done with it, and the ones to prove
//        now, in groups of three, one runner each
//   PLAN=<plan> node scripts/plugins-proven.mjs name <folder of the proofs' answers>
//        prints `revisions=`, what the image names, and `record=`, what the next release reads
//
// Which builds were published, and what each was proven with, is on the published main image itself: its index carries the
// `record`, one entry for each plugin, its own first, then the newest first, with the newest published build that held it.
// The image is what installs pull, so the record and the publishing cannot disagree, and each release writes the next one
// from the last. Without a record that can be read, a release is proven with the three plugins of main's own history
// (`builds`, scripts/plugin-before.mjs), all of them afresh.
//
// A release whose change cannot break this (`pluginBefore`, scripts/ci-areas.mjs) takes over the answers of the build
// before it, and proves only what that build did not try. scripts/plugin-before.mjs `prove` is the proof.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pluginBefore } from './ci-areas.mjs';
import { builds, earlierPlugins, git, saidBreaks } from './plugin-before.mjs';

/** The name of the record among the annotations of the published image's index. */
export const annotation='io.gtmworks.plugins';
/** How long after its last published build a plugin is still proven with. */
export const hours=48;
/** The most plugins one release is proven with: eight runners of three. */
export const most=24;
const each=3;

/** @typedef {'own'|'proven'|'failed'|'untried'|'outside'} State what a build knows of a plugin
 * @typedef {{revision:string,commit:string,published:string,state:State}} Entry
 * @typedef {{revision:string,commit:string,published:string,state:'own'|'prove'|'proven'|'failed'|'outside'}} Planned */

const states=['own','proven','failed','untried','outside'];
/** The record of the published build, or null when it has none that can be read whole. @param {string} index
 * @returns {Entry[]|null} */
export function readRecord(index) {
 try {
  const entries=JSON.parse(JSON.parse(index).annotations[annotation]);
  const whole=Array.isArray(entries)&&entries.length>0&&entries.every((one,at)=>/^[0-9a-f]{12}$/.test(one.revision)&&/^[0-9a-f]{40}$/.test(one.commit)
   &&!Number.isNaN(Date.parse(one.published))&&states.includes(one.state)&&(one.state==='own')===(at===0));
  return whole?entries:null;
 } catch { return null; }
}

/** What to do with each plugin of the builds before this one.
 * @param {{own:{revision:string,commit:string},before:Entry[],kept:boolean,now:number}} given `before`: the plugins this
 * release may name, the newest first; `kept`: the change since cannot break what the build before was proven with
 * @returns {Planned[]} */
export function choose({own,before,kept,now}) {
 const earlier=before.filter(one=>one.revision!==own.revision);
 const recent=earlier.filter(one=>Date.parse(one.published)>=now-hours*3600_000).length;
 return [{...own,published:new Date(now).toISOString(),state:'own'},...earlier.slice(0,Math.max(recent,earlierPlugins)).map((one,at)=>{
  const state=at>=most?/** @type {const} */('outside'):kept&&(one.state==='proven'||one.state==='failed')?one.state:/** @type {const} */('prove');
  return {revision:one.revision,commit:one.commit,published:one.published,state};
 })];
}

/** The plugins to prove, three to a runner. @param {Planned[]} plan */
export function groups(plan) {
 const asked=plan.filter(one=>one.state==='prove').map(one=>`${one.revision} ${one.commit}`);
 return Array.from({length:Math.ceil(asked.length/each)},(_,at)=>({at:at+1,plugins:asked.slice(at*each,(at+1)*each).join('\n')}));
}

/** What the release names, and what the next one reads. A plugin with no answer was not proven, and is not named.
 * @param {Planned[]} plan @param {Map<string,string>} answers `proven` or `failed`, by revision */
export function outcome(plan,answers) {
 /** @type {Entry[]} */ const record=[]; /** @type {string[]} */ const lines=[]; /** @type {string[]} */ const warnings=[];
 for(const {state,...one} of plan) {
  const answer=answers.get(one.revision);
  const known=/** @type {State} */(state!=='prove'?state:answer==='proven'||answer==='failed'?answer:'untried');
  record.push({...one,state:known});
  const said={own:'its own',proven:state==='prove'?'proven now':'taken over',failed:state==='prove'?'failed':'failed, taken over',untried:'failed: its proof did not run',outside:`outside the limit of ${most}`}[known];
  lines.push(`| \`${one.revision}\` | ${said} | ${one.commit} | ${one.published} |`);
  if(known==='failed') warnings.push(`This app does not work with the plugin of ${one.commit}: its revision, ${one.revision}, is not named.`);
  if(known==='untried') warnings.push(`The proof with the plugin of ${one.commit} did not run: its revision, ${one.revision}, is not named.`);
 }
 return {revisions:record.filter(one=>one.state==='own'||one.state==='proven').map(one=>one.revision),record,warnings,
  summary:['| Plugin | This release | The build that carried it | Published |','| --- | --- | --- | --- |',...lines].join('\n')};
}

const isAncestor=(/** @type {string} */ commit)=>spawnSync('git',['merge-base','--is-ancestor',commit,'HEAD']).status===0;

/** @param {string} base @param {string} index @param {number} now */
async function plan(base,index,now) {
 // This commit's own plugin, then main's last three: what is proven when no record can be read.
 const [own,...history]=await builds(base);
 const read=readRecord(index);
 /** @type {Entry[]} */ let entries=[]; let complete=read!==null;
 for(const one of read??[]) {
  // A tag may be of a commit from before the published main build: what came after it is not among the builds before it.
  if(!isAncestor(one.commit)) { complete=false; continue; }
  if(saidBreaks(one.commit).length) { complete=true; break; }
  entries.push(one);
 }
 const usable=complete||entries.filter(one=>one.revision!==own.revision).length>=earlierPlugins;
 if(!usable) {
  console.error(`::warning::The published main image says nothing usable of the builds before this one: this release is proven with the last ${earlierPlugins} plugins of main's history.`);
  // When main got the commit is the nearest there is to when a build of it was published.
  entries=history.map(one=>({...one,published:git('show','-s','--format=%cI',one.commit).trim(),state:'untried'}));
 }
 const last=read?.[0].commit;
 const kept=usable&&last!==undefined&&isAncestor(last)&&(last===own.commit||!pluginBefore(git('diff','--no-renames','--name-only','-z',last,'HEAD').split('\0').filter(Boolean)));
 return choose({own,before:entries,kept,now});
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
 const [command,given,...rest]=process.argv.slice(2);
 if(!['choose','name'].includes(command)||!given||rest.length) { console.error('usage: node scripts/plugins-proven.mjs choose <base commit> | name <folder>'); process.exit(2); }
 if(command==='choose') {
  const chosen=await plan(git('rev-parse','--verify',`${given}^{commit}`).trim(),readFileSync(0,'utf8'),Date.now());
  console.log(`plan=${JSON.stringify(chosen)}\nprove=${JSON.stringify(groups(chosen))}`);
 } else {
  const answers=new Map(existsSync(given)?readdirSync(given).flatMap(file=>readFileSync(join(given,file),'utf8').trim().split('\n')).map(line=>/** @type {[string,string]} */(line.split(' '))):[]);
  const {revisions,record,warnings,summary}=outcome(JSON.parse(process.env.PLAN??''),answers);
  for(const warning of warnings) console.error(`::warning::${warning}`);
  if(process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,`${summary}\n`);
  console.log(`revisions=${revisions.join(' ')}\nrecord=${JSON.stringify(record)}`);
 }
}
