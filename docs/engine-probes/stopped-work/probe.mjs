// What the Engine says of a Task and of a Routine whose model provider refuses the call: no credit, a key refused, a model
// that is not there, a usage limit (docs/engine-probes/stopped-work.md). Run it on a throwaway Engine with gtmworks's
// managed settings and plugin, about three minutes:
//
//   STACK_MOUNTS="$PWD/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
//   $PWD/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro" \
//    sh docs/engine-probes/engine-stack/stack.sh run stopped-work node docs/engine-probes/stopped-work/probe.mjs
import {engine,main,manage,must,sleep,fail} from '../engine-stack/engine.mjs';
import {provideProfile} from '../../../lib/engine/agents.mjs';
import {profileConfig} from '../../../lib/agent-toolsets.mjs';

const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const body=(message,code,type=code)=>JSON.stringify({error:{message,type,code}});
const refusals={
 'no credit, 402':`ANSWER 402 ${body('Insufficient credits. Add more using the billing page.','payment_required')}`,
 'no credit, 400':`ANSWER 400 ${body('Your credit balance is too low to access the API. Please go to Plans & Billing to upgrade or purchase credits.','invalid_request_error')}`,
 'no credit, 429':`ANSWER 429 ${body('You exceeded your current quota, please check your plan and billing details.','insufficient_quota')}`,
 'a key refused':`ANSWER 401 ${body('Incorrect API key provided.','invalid_api_key','invalid_request_error')}`,
 'no such model':`ANSWER 404 ${body('The model `fake-model` does not exist or you do not have access to it.','model_not_found','invalid_request_error')}`,
 'a usage limit':`ANSWER 429 ${body('The usage limit has been reached','usage_limit_reached')}`,
};
const task=id=>must(`read ${id}`,manage(`/api/plugins/kanban/tasks/${id}`));
const agent=`ag-${'a'.repeat(32)}`, keyless=`ag-${'b'.repeat(32)}`;

await main(async()=>{
 console.log(`Engine ${engine.image}`);
 for(const name of [agent,keyless]) {
  const made=await provideProfile(connection,{name,soul:'An Agent.',config:profileConfig(name)});
  if(made.state!=='configured') fail('make the Agent',JSON.stringify(made));
 }
 // An Agent on a provider nobody gave a key for.
 await must('a provider without a key',manage(`/api/config?profile=${keyless}`,{method:'PUT',body:{config:{model:{provider:'openrouter',default:'openai/gpt-5.5',base_url:''}}}}));
 const tasks=[],jobs=[];
 for(const [name,words,by] of [...Object.entries(refusals).map(each=>[...each,agent]),['no key at all','REPLY never',keyless]]) {
  tasks.push([name,(await must('make the Task',manage('/api/plugins/kanban/tasks',{method:'POST',body:{title:name,body:words,assignee:by}}))).task.id]);
  const job=(await must('make the Routine',manage(`/api/cron/jobs?profile=${by}`,{method:'POST',body:{name,prompt:words,schedule:'0 5 1 1 *',deliver:'local'}}))).id;
  jobs.push([name,job,by]);
  await must('run it now',manage(`/api/cron/jobs/${job}/trigger?profile=${by}`,{method:'POST'}));
 }
 const ended=read=>read.runs.some(run=>run.ended_at)&&read.task.status!=='running';
 for(const end=Date.now()+240000;;) {
  await manage('/api/plugins/kanban/dispatch',{method:'POST',timeout:60000});
  const reads=await Promise.all(tasks.map(([,id])=>task(id)));
  if(reads.every(ended)) break;
  if(Date.now()>end) { console.log('not every Task ended:',JSON.stringify(reads.map(read=>[read.task.title,read.task.status]))); break; }
  await sleep(3000);
 }
 const board=(await must('read the board',manage('/api/plugins/kanban/board'))).columns.flatMap(column=>column.tasks);
 for(const [name,id] of tasks) {
  const read=await task(id);
  console.log(`\nTask, ${name}: ${read.task.status}, failures ${read.task.consecutive_failures}, block_kind ${read.task.block_kind}`);
  for(const run of read.runs) console.log(`  Run ${run.outcome}: ${run.error}`);
  for(const event of read.events) if(['crashed','gave_up','rate_limited','respawn_guarded','blocked'].includes(event.kind)) console.log(`  ${event.kind} ${JSON.stringify(event.payload)?.slice(0,260)}`);
  console.log(`  on the board: ${JSON.stringify(board.find(card=>card.id===id)?.last_failure_error)}`);
  console.log(`  its log: ${JSON.stringify((await must('read its log',manage(`/api/plugins/kanban/tasks/${id}/log?tail=4000`))).content)}`);
 }
 const list=async agent=>{ const read=await must('read the Routines',manage(`/api/cron/jobs?profile=${agent}`)); return read.jobs??read; };
 const last=async([,id,agent])=>(await list(agent)).find(job=>job.id===id);
 for(const end=Date.now()+120000;Date.now()<end&&!(await Promise.all(jobs.map(last))).every(job=>job?.last_status);) await sleep(3000);
 for(const routine of jobs) { const job=await last(routine); console.log(`\nRoutine, ${routine[0]}: ${job?.last_status}\n  ${job?.last_error}`); }
});
