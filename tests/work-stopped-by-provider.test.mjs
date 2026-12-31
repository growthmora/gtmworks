import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServingWithTaskWindow as engineServing } from './engine-records.mjs';
import { providerRefuses } from './task-window-fake.mjs';
import { modelCause, runCause } from '../lib/run-cause.mjs';
import { readCompanyBoard } from '../lib/company-board.mjs';
import { readCompanyCard } from '../lib/company-card.mjs';
import { commentOnCard, continueCard } from '../lib/company-card-talk.mjs';
import { createRoutine, readRoutineRun, readRoutines } from '../lib/engine/routines.mjs';

// #5382: a Task or a Routine the Company's model account stopped says why. What the pinned Engine writes in each case was measured with
// docs/engine-probes/stopped-work/probe.mjs, and its answers stand here as they came (docs/engine-probes/stopped-work.md).
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const ads='3b000000-0000-0000-0000-000000000011', profile=`ag-${ads.replaceAll('-','')}`;
const maya='20000000-0000-0000-0000-000000000001', jonah='20000000-0000-0000-0000-000000000002';
/** Jonah's own session: he made the Tasks in `made`, and is a Contributor. @param {string[]} [made] @param {string} [role] */
const reader=(made=[],role='contributor')=>({rpc:async (/** @type {string} */ name)=>name==='company_engine_target'?{data:[{profile:companyProfile,profiles:[companyProfile,profile]}],error:null}
 :name==='company_app_agents'?{data:[{agent:ads,name:'Ads',profile,main:true}],error:null}:{data:null,error:{message:`unexpected ${name}`}},
from:(/** @type {string} */ table)=>{
 const rows=table==='kanban_cards'?made.map(task_id=>({task_id,made_by:jonah})):table==='members'?[{person_id:maya,role:'owner',people:{name:'Maya Chen'}},{person_id:jonah,role,people:{name:'Jonah Reed'}}]:[];
 const read={select:()=>read,eq:()=>read,not:()=>read,is:()=>read,then:(/** @type {any} */ done,/** @type {any} */ failed)=>Promise.resolve({data:rows,error:null}).then(done,failed),
  maybeSingle:async()=>({data:table==='people'?{name:'Jonah Reed'}:table==='members'?{role}:null,error:null})};
 return read;
}});
const words={
 credit402:'Billing or credits exhausted: HTTP 402: Insufficient credits. Add more using the billing page.\n\nCustom reported that billing, credits, or account entitlement is exhausted for fake-model.\nAdd credits or update billing with that provider, then retry.\nYou can switch providers temporarily with /model <model> --provider <provider>.',
 credit400:'Billing or credits exhausted: HTTP 400: Your credit balance is too low to access the API. Please go to Plans & Billing to upgrade or purchase credits.',
 credit429:'Billing or credits exhausted: HTTP 429: You exceeded your current quota, please check your plan and billing details.\n\nCustom reported that billing, credits, or account entitlement is exhausted for fake-model.',
 limit:'Billing or credits exhausted: HTTP 429: The usage limit has been reached\n\nCustom reported that billing, credits, or account entitlement is exhausted for fake-model.\nAdd credits or update billing with that provider, then retry.',
 key:'custom rejected your API key, so the model can\'t be reached. Update it in Settings → Providers, or run `hermes setup` in a terminal.\n\nProvider said: HTTP 401: Incorrect API key provided.',
 model:'Model \'fake-model\' isn\'t available on custom. Pick a different model with /model (or `hermes model` in a terminal).\n\nProvider said: HTTP 404: The model `fake-model` does not exist or you do not have access to it.',
};
const forGood=(/** @type {string} */ said)=>`pid 782 exited on a terminal provider error (exit 78): the provider rejected this profile's credential or model — fix the configuration, then unblock. [owner admission settled failed] Worker's last output: "Session: local-1612 ${said.replace(/\s+/g,' ')}"`;
const putBack='pid 779 exited rate-limited (quota wall) — requeued without counting a failure [owner admission settled failed]';

test('what the provider said is read as its cause, from a Task\'s Run, its worker\'s log and a Routine\'s error alike', () => {
 const of=(/** @type {string|null} */ error,outcome='crashed')=>runCause({outcome,error});
 assert.deepEqual([of(words.credit402,'rate_limited'),of(words.credit400,'rate_limited'),of(words.credit429,'rate_limited'),of(words.limit,'rate_limited')],['credit','credit','credit','limit']);
 assert.deepEqual([of(forGood(words.key)),of(forGood(words.model))],['signIn','model']);
 // The Engine's own words for either end say nothing of why.
 assert.deepEqual([of(putBack,'rate_limited'),of('','rate_limited'),of(forGood('')),of(null,'crashed')],['provider','provider','provider','unknown']);
 // A Routine's error, as the Engine keeps it on the job.
 for(const [error,cause] of /** @type {const} */([['RuntimeError: HTTP 402: Insufficient credits. Add more using the billing page.','credit'],
  ['RuntimeError: HTTP 400: Your credit balance is too low to access the API. Please go to Plans & Billing to upgrade or purchase credits.','credit'],
  ['RuntimeError: HTTP 429: You exceeded your current quota, please check your plan and billing details.','credit'],
  ['RuntimeError: HTTP 429: The usage limit has been reached','limit'],['RuntimeError: HTTP 401: Incorrect API key provided.','signIn'],
  ['RuntimeError: HTTP 404: The model `fake-model` does not exist or you do not have access to it.','model'],
  [`ProviderNotConfiguredError: Profile '${profile}' has no model provider set. Provider selection is per profile: run \`hermes model\`.`,'noModel'],
  ['RuntimeError: HTTP 500: upstream error',null]])) assert.equal(modelCause(error),cause,error);
 // An account past its quota that says when it starts again met a limit, not an empty account.
 assert.equal(of('HTTP 429: You exceeded your current quota. Please retry after 34 seconds'),'limit');
 // A provider's other ways to say it has no such model, and an Agent's own words about one, which are none of it.
 assert.deepEqual(['HTTP 404: model "llama9" not found, try pulling it first','HTTP 400: fast-9 is not a valid model ID'].map(error=>modelCause(error)),['model','model']);
 assert.equal(of('pid 9 exited with code 1 Worker\'s last output: \'the pricing model we agreed does not exist in the sheet\''),'worker');
});

// Every wording the pinned Engine counts as billing (agent/error_classifier.py _BILLING_PATTERNS, and on a 403 or 404
// _403_404_WALL_PATTERNS): under a status that alone reads as a refused key, or none, each is no credit.
test('a spent budget is no refused key, whatever status the provider answers it with', () => {
 for(const words of ['Insufficient credits','insufficient_quota','Insufficient balance','Your credit balance is too low','Credits exhausted','Your credits have been exhausted','This request requires available credits',
  'Your account balance is too low','No usable credits','Please top up your credits','Payment required','Billing hard limit has been reached','Hard billing limit reached','You exceeded your current quota',
  'Your account is deactivated','Your plan does not include this model','You are out of extra usage','Out of funds','You have run out of funds','balance_depleted','Insufficient funds','You can only afford 12 tokens',
  'Budget limit exceeded (monthly limit)','model_not_supported_on_free_tier','This model is not available on the free tier',"fast-9 isn't available on the free tier"]) {
  for(const code of [400,403,404,429]) assert.equal(modelCause(`HTTP ${code}: ${words}`),'credit',`${code} ${words}`);
 }
 // What the Engine adds on a 403 or 404 alone.
 for(const words of ['Tokens per day exceeded','Daily limit reached','Daily quota reached','Weekly usage limit reached','Weekly limit reached',"You've reached your session usage limit",'Quota exceeded','quota_exceeded',
  'Upgrade for higher limits','Upgrade for access','Key limit exceeded','Spending limit reached','Budget limit reached','This model requires a subscription','RESOURCE_EXHAUSTED','Resource exhausted']) {
  for(const code of [403,404]) assert.equal(modelCause(`HTTP ${code}: ${words}`),'credit',`${code} ${words}`);
 }
 assert.deepEqual(['HTTP 403: Forbidden','HTTP 401: Incorrect API key provided','HTTP 429: Your plan does not include this yet, resets in 2h 5m','I wrote that the plan does not include ads'].map(modelCause),['signIn','signIn','limit',null]);
});

test('a Task the Engine stopped at its first try is stopped, not a question: it waits on its maker, says why and can go on', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const stopped=kanban.task({title:'Holiday gift guide',status:'running',assignee:profile}).id;
  providerRefuses(kanban,stopped,words.key,{forGood:true});
  assert.equal(kanban.tasks[0].consecutive_failures,1);
  // One whose Agent asked is a question however many tries failed before it.
  const asks=kanban.task({title:'Bundle prices',status:'running',assignee:profile,consecutive_failures:3}).id;
  kanban.block(asks,{reason:'Which bundle?'});
  const db=reader([stopped]);
  const board=await readCompanyBoard(db,{company,me:jonah});
  assert.deepEqual(board.cards.map((/** @type {any} */ card)=>[card.id,card.symbol?.kind,card.waits]),[[stopped,'failed',{mine:true,person:{id:jonah,name:'Jonah Reed'}}],[asks,'question',{mine:true,person:null,writers:true}]]);
  const read=await readCompanyCard(db,{company,me:jonah,card:stopped});
  assert.deepEqual([read.card.symbol,read.card.question,read.card.cause,read.card.limit,read.card.held],[{kind:'failed'},null,'signIn',null,undefined]);
  for(const secret of ['API key','exit 78','local-','pid ']) assert.ok(!JSON.stringify(read).includes(secret),secret);
  // Nobody can answer a question it never asked; Continue tries it again.
  assert.deepEqual(await commentOnCard(db,{company,person:jonah,card:stopped,body:'Yes',answer:true}),{state:'notAsking'});
  // The dispatcher's tick that Continue asks for leaves one the provider just refused to its wait (#5395).
  const held=kanban.task({title:'Gift card page',status:'running',assignee:profile}).id; providerRefuses(kanban,held,words.credit402);
  assert.deepEqual(await continueCard(db,{company,person:jonah,card:stopped}),{state:'continued'});
  assert.deepEqual([stopped,held].map(id=>kanban.tasks.find((/** @type {any} */ task)=>task.id===id).status),['running','ready']);
  assert.equal(kanban.events.findLast((/** @type {any} */ event)=>event.task_id===held).kind,'respawn_guarded');
 } finally { await fake.close(); }
});

test('a Task the provider holds back says so with why, and says nothing of it once it works again or goes to another Agent', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban; const db=reader();
  const task=(/** @type {string} */ title)=>kanban.task({title,status:'running',assignee:profile}).id;
  const [empty,limit,silent,review]=[task('Gift cards'),task('Weekly report'),task('Roast notes'),task('Price page')];
  providerRefuses(kanban,empty,words.credit402);
  // A limit it met first and an empty account since: the last try's words count.
  providerRefuses(kanban,limit,words.credit402); providerRefuses(kanban,limit,'HTTP 429: usage limit reached (weekly, resets in 1d 14h)');
  providerRefuses(kanban,silent,'HTTP 529: Overloaded');
  // One that got through on its next try and handed its work in has the old line on it still, and is not held.
  providerRefuses(kanban,review,words.limit); kanban.run(review,{profile}); kanban.requestReview(review,'Ready to look at.');
  const marks=async()=>(await readCompanyBoard(db,{company,me:jonah})).cards.filter((/** @type {any} */ card)=>card.held).map((/** @type {any} */ card)=>[card.id,card.symbol,card.waits]);
  assert.deepEqual(await marks(),[empty,limit,silent].map(id=>[id,null,null]));
  const held=async(/** @type {string} */ id)=>(await readCompanyCard(db,{company,me:jonah,card:id})).card.held;
  assert.deepEqual([await held(empty),await held(silent),await held(review)],[{cause:'credit',resetsAt:null},{cause:'provider',resetsAt:null},undefined]);
  const ended=kanban.runs.filter((/** @type {any} */ run)=>run.task_id===limit).at(-1).ended_at;
  assert.deepEqual(await held(limit),{cause:'limit',resetsAt:ended+38*3600});
  assert.ok(!JSON.stringify(await readCompanyCard(db,{company,me:jonah,card:empty})).includes('Insufficient'));
  // With the log gone, the cause alone is unsaid.
  kanban.logs.delete(empty);
  assert.deepEqual(await held(empty),{cause:'provider',resetsAt:null});
  // The Engine tries it again; then it is given to another Agent, which clears the Engine's line.
  Object.assign(kanban.tasks.find((/** @type {any} */ row)=>row.id===empty),{status:'running'}); kanban.run(empty,{profile});
  Object.assign(kanban.tasks.find((/** @type {any} */ row)=>row.id===limit),{last_failure_error:null});
  assert.deepEqual((await marks()).map(([id])=>id),[silent]);
  assert.deepEqual([await held(empty),await held(limit)],[undefined,undefined]);
 } finally { await fake.close(); }
});

test('a Routine says why its last run failed when the provider refused it, and the Engine\'s error itself is not sent', async () => {
 const fake=await engineServing(company);
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  const at={address:fake.address,profile,key:'test-only-key'};
  const {routine}=await createRoutine(at,{name:'Monday numbers',prompt:'Read last week',schedule:'0 9 * * 1'});
  const job=fake.settings.cron.get(profile)[0];
  const last=async(/** @type {string|null} */ last_error,last_status='error')=>{
   Object.assign(job,{last_run_at:new Date().toISOString(),last_status,last_error});
   const read=await readRoutines(at); assert.ok(!JSON.stringify(read).includes('HTTP')&&!JSON.stringify(read).includes('config.yaml'));
   const [one]=read.routines; return [one.lastStatus,one.lastCause];
  };
  assert.deepEqual(await last('RuntimeError: HTTP 402: Insufficient credits.'),['failed','credit']);
  assert.deepEqual(await last(`ProviderNotConfiguredError: Profile '${profile}' has no model provider set. Set model.provider in ~/profiles/${profile}/config.yaml.`),['failed','noModel']);
  // A cause none here knows is said to be unknown, as a Task's is; a run that was cancelled ended in no error.
  assert.deepEqual(await last('RuntimeError: HTTP 500: upstream error'),['failed','unknown']);
  assert.deepEqual(await last('cancelled','cancelled'),['cancelled',null]);
  assert.deepEqual(await last('interrupted'),['failed',null],'a run a restart cut off has no cause unknown');
  assert.deepEqual(await last('Script exited with code 1: HTTP 401 from the shop'),['failed',null],'a script\'s own words are not the model provider\'s');
  assert.deepEqual(await last(null,'ok'),['ok',null]);
  // On the page of the run that failed, and not of an earlier one: the job keeps the reason of its last run alone.
  const run=(/** @type {string} */ id,/** @type {number} */ ago)=>fake.settings.sessions.set(`cron_${routine.id}_${id}`,{profile,started_at:Date.now()/1000-ago,ended_at:Date.now()/1000-ago+1,endedAs:'failed',messages:[]});
  run('1',900); run('2',60); await last('RuntimeError: HTTP 401: Incorrect API key provided.');
  const cause=async(/** @type {string} */ id)=>{ const read=await readRoutineRun(at,{session:`cron_${routine.id}_${id}`,routine:routine.id}); assert.equal(read.state,'found'); return [read.run.failed,read.run.cause]; };
  assert.deepEqual([await cause('2'),await cause('1')],[[true,'signIn'],[true,null]]);
 } finally { await fake.close(); }
});
