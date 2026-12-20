#!/usr/bin/env node
// The measured run of simultaneous Members opening Conversations and starting Agent Turns (#3080), one command:
//
//   node scripts/member-load.mjs [--engine fake|pinned] [--levels 1,3] [--samples 20] [--model-ms 1500]
//                                [--fault none|drop-start|delay-end:<ms>|delay-read:<ms>] [--baseline <report.json>]
//                                [--out <dir>] [--name <name>] [--max-errors 3] [--max-load <load>] [--level-seconds 900]
//   node scripts/member-load.mjs --replay <report.json>
//
// It runs tests/member-load.spec.ts's workload on the browser suite's own isolated lane (its local Supabase stack, seeded
// with synthetic data only, and the app's production build, which Playwright's webServer starts): nothing public, no
// real customer data, no paid provider, no outside action. Stop `cloud:up` first (it holds the lane's port) and have the
// lane's database up (`GTMWORKS_LANE_GATEWAY=true bash scripts/local-db.sh`), as AGENTS.md's "Browser spec, run locally" says.
//   --engine fake    (the default) the lane's deterministic fake Hermes: a simulation, never a capacity figure.
//   --engine pinned  the pinned Hermes image, unmodified, stood up by docs/engine-probes/engine-stack/stack.sh with this
//                    release's managed configuration and gtmworks's plugin mounted where scripts/engine-template.yml
//                    mounts them, on a network with no route out, answering from the stack's local fake model; removed
//                    again at the end, also when the run fails.
// The hard stop: more errors than --max-errors, the host's 1-minute load average past --max-load (twice its cores when
// not given, at most four times them), under a tenth of its memory free, or a level past --level-seconds.
// The report is written as <out>/<name>.md and .json (default playwright-report/member-load/member-load-<engine>),
// whether the targets are met or not; --baseline adds a comparison with an earlier report's .json, so the same workload
// is repeated after each change. docs/measurements/member-load.md holds the first measured report.
// --replay judges a report already written again, journey by journey, and prints it, running nothing (#3104): a report
// written before #3104 keeps its measurements, and its levels are marked not comparable (tests/member-load/measure.mjs replay).
import { spawn, spawnSync } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { availableParallelism, tmpdir } from 'node:os';
import { markdown, replay } from '../tests/member-load/measure.mjs';
import { writePackage } from '../lib/engine/plugin-package.mjs';

const repo=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const {values}=parseArgs({options:{
 engine:{type:'string',default:'fake'},levels:{type:'string',default:'1,3'},samples:{type:'string',default:'20'},
 'model-ms':{type:'string',default:'1500'},fault:{type:'string',default:'none'},baseline:{type:'string'},out:{type:'string'},
 name:{type:'string'},'max-errors':{type:'string',default:'3'},'max-load':{type:'string'},'level-seconds':{type:'string',default:'900'},
 replay:{type:'string'},
}});
// A replay prints its report and runs nothing; it exits once stdout took all of it, a pipe that is slow to read included.
if(values.replay) {
 const text=markdown(replay(JSON.parse(readFileSync(resolve(values.replay),'utf8'))));
 await new Promise((done,fail)=>process.stdout.write(text,error=>error?fail(error):done()));
 process.exit(0);
}
if(!['fake','pinned'].includes(values.engine)) { console.error('--engine is fake or pinned'); process.exit(2); }
for(const key of ['samples','model-ms','max-errors','level-seconds']) if(!/^\d+$/.test(values[key])) { console.error(`--${key} is a whole number`); process.exit(2); }
const samples=Number(values.samples);
const maxLoad=values['max-load'];
if(maxLoad!==undefined&&!(/^\d+(\.\d+)?$/.test(maxLoad)&&Number(maxLoad)>0&&Number(maxLoad)<=4*availableParallelism())) { console.error(`--max-load is a load average above 0 and at most ${4*availableParallelism()} (four times the cores)`); process.exit(2); }
if(samples<1||samples>100) { console.error('--samples is 1 to 100 per stage and level'); process.exit(2); }

const env={...process.env,MEMBER_LOAD_ENGINE:values.engine,MEMBER_LOAD_LEVELS:values.levels,MEMBER_LOAD_SAMPLES:values.samples,
 MEMBER_LOAD_MODEL_MS:values['model-ms'],MEMBER_LOAD_FAULT:values.fault,MEMBER_LOAD_MAX_ERRORS:values['max-errors'],...(maxLoad?{MEMBER_LOAD_MAX_LOAD:maxLoad}:{}),
 MEMBER_LOAD_LEVEL_SECONDS:values['level-seconds'],MEMBER_LOAD_NAME:values.name??`member-load-${values.engine}`,
 // The test's own limit: every level's time, and the setup's.
 MEMBER_LOAD_TIMEOUT_SECONDS:String(values.levels.split(',').length*Number(values['level-seconds'])+600),
 ...(values.out?{MEMBER_LOAD_OUT:resolve(values.out)}:{}),...(values.baseline?{MEMBER_LOAD_BASELINE:resolve(values.baseline)}:{})};
// Run asynchronously, so the forwards below keep serving while the browsers work.
// Stopped by a signal (Ctrl-C, a timeout's TERM), the run interrupts Playwright (run directly, not through npx, which
// would not pass the signal on, and in a process group of its own, so a signal sent to the run's whole group, as
// `timeout` sends, reaches it only as this interrupt), which takes its lane's servers down, and then goes on to
// remove the pinned Engine's stack as a finished run does: nothing is left running.
// A signal that comes before Playwright is started (while the stack comes up or its forwards open) is kept, and the
// workload is then never started: the run goes straight to removing the stack.
let child=null; let stopping=false;
for(const signal of ['SIGINT','SIGTERM','SIGHUP']) process.on(signal,()=>{ console.error(`member-load: ${signal}, stopping`); stopping=true; child?.kill('SIGINT'); });
// A launcher that cannot start (missing, not executable) rejects, so the pinned stack's removal below still runs.
const playwright=()=>stopping?Promise.resolve(130):new Promise((resolve,reject)=>{
 child=spawn(join(repo,'node_modules/.bin/playwright'),['test','tests/member-load.spec.ts','-g','Members at once','--trace','off','--reporter','list','--retries','0'],{cwd:repo,env,stdio:'inherit',detached:true});
 child.on('error',error=>{ child=null; reject(error); });
 child.on('exit',code=>{ child=null; resolve(code??1); });
});

if(values.engine==='fake') process.exit(await playwright());

// The lane's Engine address (tests/lane.mjs hermesHostOf: 127.0.0.110 for lane 0, where scripts/web.sh points the app),
// forwarded to the stack's listeners, and a loopback port to its fake model: the stack keeps its network with no route
// out, and the test processes, which refuse every address but loopback (tests/offline.mjs), reach it on loopback.
async function forward(pairs) {
 const servers=await Promise.all(pairs.map(([port,target])=>new Promise((done,fail)=>{
  const {hostname,port:to}=new URL(target);
  const server=createServer(socket=>{ const out=connect(Number(to),hostname); socket.pipe(out).pipe(socket); const end=()=>{ socket.destroy(); out.destroy(); }; socket.on('error',end); out.on('error',end); });
  server.once('error',fail); server.listen(port,laneHost,()=>done(server));
 })));
 return ()=>servers.forEach(server=>server.close());
}

const laneHost='127.0.0.110'; const modelPort=18080;
const stack=join(repo,'docs/engine-probes/engine-stack/stack.sh');
const name='member-load';
// The stack's network is internal, its Engine with no route out: the setting a rootless probe uses to give it one
// (STACK_INTERNAL=0) is refused rather than carried over from the caller's shell.
if(process.env.STACK_INTERNAL==='0') { console.error('member-load: the pinned Engine runs on an internal network only; unset STACK_INTERNAL=0'); process.exit(2); }
// gtmworks's plugin as an install mounts it (#3206): its package, written from the checkout's source with its revision in
// plugin.yaml, into a folder of this run's own, so the checkout stays as it was.
const pluginPackage=mkdtempSync(join(tmpdir(),'gtmworks-plugin-'));
await writePackage(join(repo,'lib/engine/gtmworks-plugin'),pluginPackage);
const stackEnv={...process.env,STACK_INTERNAL:'1',
 STACK_MOUNTS:[`${repo}/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro`,`${repo}/scripts/engine-managed.env:/etc/hermes/.env:ro`,
  `${repo}/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro`,`${pluginPackage}:/opt/hermes/plugins/gtmworks:ro`].join('\n'),
 // As scripts/engine-template.yml: a failing cont-init hook stops the Engine, the workers' scratch is the root's, and the
 // address the app reaches the dashboard by is declared as its public host (its DNS-rebinding guard refuses any other).
 STACK_ENV:`S6_BEHAVIOUR_IF_STAGE2_FAILS=2\nTMPDIR=/opt/data/cache/scratch\nHERMES_DASHBOARD_PUBLIC_URL=http://${laneHost}:9119`};
const up=spawnSync('sh',[stack,'up',name],{cwd:repo,env:stackEnv,stdio:'inherit'});
if(up.status!==0) { rmSync(pluginPackage,{recursive:true,force:true}); process.exit(up.status??1); }
let status=1;
try {
 const state=process.env.STACK_STATE??join(process.env.TMPDIR??'/tmp','gtmworks-engine-stack');
 const read=Object.fromEntries(readFileSync(join(state,`${name}.env`),'utf8').split('\n').filter(line=>line.includes('=')).map(line=>[line.slice(0,line.indexOf('=')),line.slice(line.indexOf('=')+1)]));
 const close=await forward([[8642,read.ENGINE_RUN],[9119,read.ENGINE_MANAGE],[modelPort,read.MODEL_ADDRESS]]);
 Object.assign(env,{MEMBER_LOAD_ENGINE_MODEL:`http://${laneHost}:${modelPort}`,MEMBER_LOAD_ENGINE_CONTAINER:read.ENGINE_CONTAINER,MEMBER_LOAD_ENGINE_IMAGE:read.ENGINE_IMAGE,
  // The lane's app and worker reach the Engine with its own key (scripts/web.sh reads HERMES_API_KEY).
  HERMES_API_KEY:read.ENGINE_KEY});
 try { status=await playwright(); } finally { close(); }
} finally {
 const down=spawnSync('sh',[stack,'down',name],{cwd:repo,env:stackEnv,stdio:'inherit'});
 rmSync(pluginPackage,{recursive:true,force:true});
 // stack.sh's removal passes over a Docker refusal, so the run looks for what is left of the stack itself: a run that
 // could not remove it says what is left and ends in failure, whatever its measurements did.
 const left=['ps -aq','volume ls -q','network ls -q'].flatMap(list=>spawnSync('sh',['-c',`docker ${list} --filter name=^probe-${name}-`],{encoding:'utf8'}).stdout.trim().split('\n').filter(Boolean));
 if(down.status!==0||left.length) { console.error(`member-load: the pinned Engine's stack was not removed (down ${down.status}; left: ${left.join(' ')||'nothing listed'}); remove it with: sh ${stack} down ${name}`); status||=1; }
}
process.exit(status);
