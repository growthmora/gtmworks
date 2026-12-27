#!/usr/bin/env node
// Whether this app still works with the plugin of the main build before it (#4491, spec #4489): an install's pages may be
// updated while a Company's Engine still runs the plugin it loaded, so what worked with that plugin has to go on working.
//
//   node scripts/plugin-before.mjs prove <base commit>       runs both apps on the pinned Engine with the plugin of <base>
//   node scripts/plugin-before.mjs builds <base commit>      prints the plugins a release of this commit may name, one to a
//                                                            line, the revision and a commit that holds it: this commit's
//                                                            own first, then the ones before it, the newest first
//
// `prove` starts the Engine of <base>, exactly as its own files start it, with <base>'s own plugin, and has the app of
// <base> and then this one do the same walk on it (scripts/plugin-walk.mjs, each its own copy). A step that worked and no
// longer does fails; so does a new step that fails there instead of saying that it needs the newer version. It proves
// itself each time: a second Engine loads the same plugin with one route taken out, and the verdict on that one must be
// the failure of that route's step and nothing else.
//
// A change that cannot work with the plugin before it says so in one place: a file it adds under
// lib/engine/plugin-breaks/ (its README says what is in it). `prove` then proves nothing, and `builds` names no plugin from
// before that file, so an install whose Engines run one gets the pages only with their Agents.
//
// An install does not run every main build (#4544): one update that takes the full backup lasts longer than the time between
// two of them, and the next goes straight to the newest. So `builds` names the last `earlierPlugins` before this one, not the last
// alone. They are read from main's own history: <base> holds the newest, and the parent of each commit that changed the plugin
// held the one before it. The release proves each on its own (.github/workflows/release.yml plugin-proven).
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pluginFiles, pluginRevision, writePackage } from '../lib/engine/plugin-package.mjs';

const source='lib/engine/gtmworks-plugin';
const breaks='lib/engine/plugin-breaks/';
/** How many plugins before its own a release is proven with (#4544): a proof takes about two and a quarter minutes on a
 * runner, so three take about seven, one after another; side by side on one machine they save a seventh of that and slow
 * each other's walks. */
export const earlierPlugins=3;
// What a commit's app and its Engine are started from.
const parts=['lib','addons/plan-board','scripts','docs/engine-probes/engine-stack','package.json'];
/** The route the second Engine lacks, and the step that must fail for it. */
export const example={route:'POST /card-edits',step:'a Card\'s title and description are edited'};

/** @typedef {Record<string,{ok:boolean,older:boolean,said:string}>} Walked */
/**
 * What a changed app lost with the plugin before it. `broken`: each step that worked and does not, or is gone, or is new and
 * fails without saying that it needs the newer version. `newer`: the new steps that say so.
 * @param {Walked} before the app of the build before @param {Walked} now this one, on the same Engine
 */
export function judge(before,now) {
 /** @type {{step:string,why:string}[]} */ const broken=[]; /** @type {string[]} */ const newer=[];
 for(const [step,was] of Object.entries(before)) if(was.ok&&!now[step]) broken.push({step,why:'the walk no longer takes this step'});
 for(const [step,is] of Object.entries(now)) {
  if(is.ok) continue;
  if(before[step]?.ok) broken.push({step,why:is.older?'it now needs a newer plugin than the one it worked with':`it worked, and now: ${is.said}`});
  else if(is.older) newer.push(step);
  else broken.push({step,why:`it does not work with this plugin, and does not say that it needs a newer one: ${is.said}`});
 }
 return {broken,newer};
}

const git=(/** @type {string[]} */ ...args)=>{
 const ran=spawnSync('git',args,{encoding:'utf8',maxBuffer:64*1024*1024});
 if(ran.status!==0) throw new Error(`git ${args.join(' ')}: ${ran.stderr.trim()}`);
 return ran.stdout;
};
/** The files that say this change cannot work with the plugin of <base>, added since. @param {string} base */
export const saidBreaks=base=>git('diff','--no-renames','--diff-filter=A','--name-only',base,'--',breaks).split('\n').filter(name=>name.endsWith('.json'));

/** A commit's own files, in a folder of their own. @param {string} commit @param {string} folder */
function treeOf(commit,folder) {
 mkdirSync(folder,{recursive:true});
 const there=parts.filter(part=>spawnSync('git',['cat-file','-e',`${commit}:${part}`]).status===0);
 const ran=spawnSync('bash',['-c','set -o pipefail; git archive "$1" -- "${@:3}" | tar -x -C "$2"','_',commit,folder,...there],{encoding:'utf8'});
 if(ran.status!==0) throw new Error(`the files of ${commit}: ${ran.stderr.trim()}`);
 symlinkSync(resolve('node_modules'),join(folder,'node_modules'));
 return folder;
}
/** The routes the app may ask of the plugin, as its source serves them: its dashboard's, and each it adds to the gateway but
 * the two its own script asks for (routine_looks.py, routine_after.py). @param {string} folder */
export function pluginRoutes(folder) {
 const dashboard=[...readFileSync(join(folder,'dashboard/plugin_api.py'),'utf8').matchAll(/^@router\.(get|post|put|delete|websocket)\("([^"]+)"\)/gm)].map(([,method,path])=>`${method.toUpperCase()} ${path}`);
 const gateway=readdirSync(folder).filter(file=>file.endsWith('.py')).flatMap(file=>{ const text=readFileSync(join(folder,file),'utf8'); return [...text.matchAll(/"(\/gtmworks\/[a-z/-]+)"/g)].map(([,path])=>`${text.includes('router.add_get(PATH')?'GET':'POST'} ${path}`); });
 return [...dashboard,...gateway].filter(route=>!['POST /gtmworks/routine-look','POST /gtmworks/routine-after'].includes(route));
}
/** The plugin without one route, as a plugin from before it. @param {string} folder @param {string} route */
export function withoutRoute(folder,route) {
 const [method,path]=route.split(' '); const file=join(folder,'dashboard/plugin_api.py'); const line=`@router.${method.toLowerCase()}("${path}")\n`;
 const text=readFileSync(file,'utf8');
 if(text.split(line).length!==2) throw new Error(`${file} does not serve ${route} once`);
 writeFileSync(file,text.replace(line,''));
}

/** Runs the walks on one Engine with this plugin package, one after another. @param {string} name @param {string} base the
 * folder of the build before, whose Engine it is @param {string} plugin @param {string[]} apps the folders of the apps
 * @param {string} work @returns {Promise<Walked[]>} */
async function onEngine(name,base,plugin,apps,work) {
 const mounts=[['scripts/engine-managed.yml','/etc/hermes/config.yaml'],['scripts/engine-managed.env','/etc/hermes/.env'],
  // A build from before Hermes v1.1.0 brings its own file-sync hook.
  ...existsSync(join(base,'scripts/engine-ssh-sync-files.sh'))?[['scripts/engine-ssh-sync-files.sh','/etc/cont-init.d/06-engine-ssh-sync-files']]:[]]
  .map(([file,at])=>`${join(base,file)}:${at}:ro`);
 const outs=apps.map((_,at)=>join(work,`${name}-${at}.json`));
 // The walk of the build before is its own, but for a build from before there was one.
 const walks=apps.map(app=>existsSync(join(app,'scripts/plugin-walk.mjs'))?join(app,'scripts/plugin-walk.mjs'):resolve('scripts/plugin-walk.mjs'));
 const script=apps.map((app,at)=>`(cd ${app} && WALK_OUT=${outs[at]} node ${walks[at]})`).join(' && ');
 const code=await new Promise(done=>{
  const run=spawn('sh',[join(base,'docs/engine-probes/engine-stack/stack.sh'),'run',name,'sh','-c',script],{stdio:['ignore','pipe','pipe'],env:{...process.env,
   STACK_MOUNTS:[...mounts,`${plugin}:/opt/hermes/plugins/gtmworks:ro`].join('\n'),STACK_ENV:'S6_BEHAVIOUR_IF_STAGE2_FAILS=2\nTMPDIR=/opt/data/cache/scratch'}});
  let text=''; for(const stream of [run.stdout,run.stderr]) stream.on('data',data=>{ text+=data; });
  run.on('close',status=>{ if(status) console.error(text.slice(-4000)); done(status); });
 });
 if(code) throw new Error(`the walk on the Engine ${name} did not end (${code})`);
 return outs.map(out=>JSON.parse(readFileSync(out,'utf8')));
}

/** @param {string} base */
async function prove(base) {
 const said=saidBreaks(base);
 if(said.length) { console.log(`This change says that it cannot work with the plugin before it: ${said.join(', ')}. Its release names its own plugin alone.`); return; }
 const work=mkdtempSync(join(tmpdir(),'plugin-before-'));
 try {
  const before=treeOf(base,join(work,'before')), now=resolve('.');
  const plugin=join(work,'plugin'), lacking=join(work,'lacking'), lackingSource=join(work,'lacking-source');
  const revision=await writePackage(join(before,source),plugin);
  // In its stacks' names: a proof a release ended does not hold the next one's.
  const named=base.slice(0,12);
  cpSync(join(before,source),lackingSource,{recursive:true}); withoutRoute(lackingSource,example.route);
  await writePackage(lackingSource,lacking);
  console.log(`The app of ${named} and this one, on an Engine with the plugin of ${named} (revision ${revision}).`);
  const [[was,is],[less]]=await Promise.all([onEngine(`plugin-before-${named}`,before,plugin,[before,now],work),onEngine(`plugin-lacking-${named}`,before,lacking,[now],work)]);
  // The controlled example first: a check that cannot fail proves nothing.
  const caught=judge(is,less).broken.map(one=>one.step).filter(step=>is[step]?.ok);
  if(caught.join()!==example.step) throw new Error(`the plugin without ${example.route} must fail "${example.step}" alone, and failed: ${caught.join(', ')||'nothing'}`);
  console.log(`Controlled example: without ${example.route} in the plugin, "${example.step}" fails the check, as it must.`);
  const {broken,newer}=judge(was,is);
  for(const step of newer) console.log(`needs the newer plugin, and says so: ${step}`);
  console.log(`${Object.values(is).filter(step=>step.ok).length} of ${Object.keys(is).length} steps work with the plugin before.`);
  if(!broken.length) return;
  for(const {step,why} of broken) console.error(`::error::With the plugin of the main build before this change, "${step}": ${why}`);
  console.error('Keep it working with that plugin (try the new route, and do as before when the answer is `older`), or say that it cannot: lib/engine/plugin-breaks/README.md.');
  process.exitCode=1;
 } finally { rmSync(work,{recursive:true,force:true}); }
}

/** This commit's plugin, and the last `earlierPlugins` different ones main held before it, up to the first a change since says it cannot
 * work with: what each one's revision is, and the newest commit of main that holds it.
 * @param {string} base @returns {Promise<{revision:string,commit:string}[]>} */
export async function builds(base) {
 const found=[{revision:pluginRevision(await pluginFiles(source)),commit:git('rev-parse','HEAD').trim()}];
 // The parent of the first commit is none.
 const held=[base,...git('log','--first-parent','--format=%P',base,'--',source).split('\n').map(parents=>parents.split(' ')[0]).filter(Boolean)];
 const work=mkdtempSync(join(tmpdir(),'plugin-revision-'));
 try {
  for(const commit of held) {
   if(found.length>earlierPlugins||saidBreaks(commit).length) break;
   const revision=pluginRevision(await pluginFiles(join(treeOf(commit,join(work,commit)),source)));
   if(!found.some(one=>one.revision===revision)) found.push({revision,commit});
  }
 } finally { rmSync(work,{recursive:true,force:true}); }
 return found;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
 const [command,base,...rest]=process.argv.slice(2);
 if(!['prove','builds'].includes(command)||!base||rest.length) { console.error('usage: node scripts/plugin-before.mjs prove|builds <base commit>'); process.exit(2); }
 const commit=git('rev-parse','--verify',`${base}^{commit}`).trim();
 if(command==='prove') await prove(commit); else console.log((await builds(commit)).map(one=>`${one.revision} ${one.commit}`).join('\n'));
}
