#!/usr/bin/env node
// The measured run of simultaneous Members opening Conversations and starting Agent Turns (#3080), one command:
//
//   node scripts/member-load.mjs [--engine fake|pinned] [--levels 1,3] [--samples 20] [--model-ms 1500]
//                                [--fault none|drop-start|delay-end:<ms>|delay-read:<ms>] [--baseline <report.json>]
//                                [--out <dir>] [--name <name>] [--max-errors 3] [--level-seconds 900]
//
// It runs tests/member-load.spec.ts's workload on the browser suite's own isolated lane (its local Supabase stack, seeded
// with synthetic data only, and the app's production build, which Playwright's webServer starts): nothing public, no
// real customer data, no paid provider, no outside action. Stop `cloud:up` first (it holds the lane's port) and have the
// lane's database up (`bash scripts/local-db.sh`), as AGENTS.md's "Browser spec, run locally" says.
//   --engine fake    (the default) the lane's deterministic fake Hermes: a simulation, never a capacity figure.
//   --engine pinned  the pinned Hermes image, unmodified, stood up by docs/engine-probes/engine-stack/stack.sh with this
//                    release's managed configuration and gtmworks's plugin mounted where scripts/engine-template.yml
//                    mounts them, on a network with no route out, answering from the stack's local fake model; removed
//                    again at the end, also when the run fails.
// The report is written as <out>/<name>.md and .json (default playwright-report/member-load/member-load-<engine>),
// whether the targets are met or not; --baseline adds a comparison with an earlier report's .json, so the same workload
// is repeated after each change. docs/measurements/member-load.md holds the first measured report.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const repo=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const {values}=parseArgs({options:{
 engine:{type:'string',default:'fake'},levels:{type:'string',default:'1,3'},samples:{type:'string',default:'20'},
 'model-ms':{type:'string',default:'1500'},fault:{type:'string',default:'none'},baseline:{type:'string'},out:{type:'string'},
 name:{type:'string'},'max-errors':{type:'string',default:'3'},'level-seconds':{type:'string',default:'900'},
}});
if(!['fake','pinned'].includes(values.engine)) { console.error('--engine is fake or pinned'); process.exit(2); }
for(const key of ['samples','model-ms','max-errors','level-seconds']) if(!/^\d+$/.test(values[key])) { console.error(`--${key} is a whole number`); process.exit(2); }
const samples=Number(values.samples);
if(samples<1||samples>100) { console.error('--samples is 1 to 100 per stage and level'); process.exit(2); }

const env={...process.env,MEMBER_LOAD_ENGINE:values.engine,MEMBER_LOAD_LEVELS:values.levels,MEMBER_LOAD_SAMPLES:values.samples,
 MEMBER_LOAD_MODEL_MS:values['model-ms'],MEMBER_LOAD_FAULT:values.fault,MEMBER_LOAD_MAX_ERRORS:values['max-errors'],
 MEMBER_LOAD_LEVEL_SECONDS:values['level-seconds'],MEMBER_LOAD_NAME:values.name??`member-load-${values.engine}`,
 // The test's own limit: every level's time, and the setup's.
 MEMBER_LOAD_TIMEOUT_SECONDS:String(values.levels.split(',').length*Number(values['level-seconds'])+600),
 ...(values.out?{MEMBER_LOAD_OUT:resolve(values.out)}:{}),...(values.baseline?{MEMBER_LOAD_BASELINE:resolve(values.baseline)}:{})};
const playwright=()=>spawnSync('npx',['--no-install','playwright','test','tests/member-load.spec.ts','-g','Members at once','--trace','off','--reporter','list','--retries','0'],{cwd:repo,env,stdio:'inherit'}).status??1;

if(values.engine==='fake') process.exit(playwright());

const stack=join(repo,'docs/engine-probes/engine-stack/stack.sh');
const name='member-load';
const stackEnv={...process.env,
 STACK_MOUNTS:[`${repo}/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro`,`${repo}/scripts/engine-managed.env:/etc/hermes/.env:ro`,
  `${repo}/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro`,`${repo}/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro`].join('\n'),
 STACK_ENV:'S6_BEHAVIOUR_IF_STAGE2_FAILS=2\nTMPDIR=/opt/data/cache/scratch'};
const up=spawnSync('sh',[stack,'up',name],{cwd:repo,env:stackEnv,stdio:'inherit'});
if(up.status!==0) process.exit(up.status??1);
let status=1;
try {
 const state=process.env.STACK_STATE??join(process.env.TMPDIR??'/tmp','gtmworks-engine-stack');
 const read=Object.fromEntries(readFileSync(join(state,`${name}.env`),'utf8').split('\n').filter(line=>line.includes('=')).map(line=>[line.slice(0,line.indexOf('=')),line.slice(line.indexOf('=')+1)]));
 Object.assign(env,{MEMBER_LOAD_ENGINE_RUN:read.ENGINE_RUN,MEMBER_LOAD_ENGINE_MANAGE:read.ENGINE_MANAGE,MEMBER_LOAD_ENGINE_MODEL:read.MODEL_ADDRESS,
  MEMBER_LOAD_ENGINE_CONTAINER:read.ENGINE_CONTAINER,MEMBER_LOAD_ENGINE_IMAGE:read.ENGINE_IMAGE,
  // The lane's app and worker reach the Engine with its own key (scripts/web.sh reads HERMES_API_KEY).
  HERMES_API_KEY:read.ENGINE_KEY});
 status=playwright();
} finally {
 spawnSync('sh',[stack,'down',name],{cwd:repo,env:stackEnv,stdio:'inherit'});
}
process.exit(status);
