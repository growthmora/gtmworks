// Why a reviewing Agent's Run ends `worker exit 1` with nothing said, and what a person can do with the Task after (#5018;
// docs/engine-probes/kanban-board.md, "A review whose Agent fails"). Run it on a throwaway Engine with gtmworks's managed
// settings and plugin:
//
//   STACK_MOUNTS="$PWD/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
//   $PWD/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro" \
//    sh docs/engine-probes/engine-stack/stack.sh run failed-review node docs/engine-probes/failed-review/probe.mjs
import {engine,main,manage,must,docker,sleep,fail} from '../engine-stack/engine.mjs';
import {provideProfile} from '../../../lib/engine/agents.mjs';
import {profileConfig} from '../../../lib/agent-toolsets.mjs';

const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const task=id=>must(`read ${id}`,manage(`/api/plugins/kanban/tasks/${id}`));
const patch=(id,body)=>manage(`/api/plugins/kanban/tasks/${id}`,{method:'PATCH',body});
const tick=()=>manage('/api/plugins/kanban/dispatch',{method:'POST',timeout:60000});
async function until(id,what,done,{seconds=150}={}) {
 const end=Date.now()+seconds*1000;
 for(;;) {
  await tick();
  const read=await task(id);
  if(done(read)) return read;
  if(Date.now()>end) fail(what,JSON.stringify({status:read.task.status,runs:read.runs.map(run=>[run.status,run.outcome,run.error]),events:read.events.slice(-8).map(event=>[event.kind,event.payload])}).slice(0,3000));
  await sleep(2000);
 }
}
const show=read=>{ for(const event of read.events) if(!['created','workspace','spawned','heartbeat'].includes(event.kind)) console.log('  ',event.kind,JSON.stringify(event.payload)?.slice(0,330)); };

const handIn='CALL kanban_request_review {"summary":"The page is ready.","artifacts":["/work/someone/page.html"]}\nREPLY handed in';
const reviewRuns=read=>read.events.filter(event=>event.kind==='claimed'&&event.payload?.source_status==='review').length;

async function agent(letter) {
 const name=`ag-${letter.repeat(32)}`;
 const made=await provideProfile(connection,{name,soul:'An Agent.',config:profileConfig(name)});
 if(made.state!=='configured') fail(`make ${name}`,JSON.stringify(made));
 return name;
}
const give=async(title,assignee)=>(await must('make the Task',manage('/api/plugins/kanban/tasks',{method:'POST',body:{title,body:handIn,assignee}}))).task.id;

await main(async()=>{
 const [whole,off]=[await agent('a'),await agent('b')];
 // As the Skills screen's switch wrote it before #5018, which gtmworks now refuses.
 const switched=await must('switch sdlc-review off',manage(`/api/skills/toggle?profile=${off}`,{method:'PUT',body:{name:'sdlc-review',enabled:false}}));
 console.log('sdlc-review switched off:',JSON.stringify(switched));

 const kept=await give('Reviewed with the Skill on',whole);
 const lost=await give('Reviewed with the Skill off',off);
 const [good,bad]=await Promise.all([
  until(kept,'the review of an Agent with the Skill starts and ends',read=>reviewRuns(read)>0&&read.events.some(event=>event.kind==='worker_result'&&event.run_id===read.events.find(claim=>claim.kind==='claimed'&&claim.payload?.source_status==='review').run_id)),
  until(lost,'the Task whose review fails is blocked',read=>read.task.status==='blocked')]);
 console.log('\nAn Agent with the Skill:',good.task.status); show(good);
 console.log('\nAn Agent without it:',bad.task.status,'failures',bad.task.consecutive_failures); show(bad);
 console.log('runs',JSON.stringify(bad.runs.map(run=>[run.profile,run.status,run.outcome,run.summary,run.error])));
 console.log('attachments',JSON.stringify(bad.attachments),'latest_summary',JSON.stringify(bad.task.latest_summary));
 console.log('\nThe worker log of its profile:');
 console.log(docker('exec',engine.container,'sh','-c',`tail -n 60 /opt/data/profiles/${off}/logs/managed-worker.log 2>/dev/null | grep -v '^ *File' | tail -n 14 || true`));

 // The person's return, from `blocked`: the first move goes back to the review, the second to the Agent that did the work.
 for(const step of [1,2]) { const moved=await patch(lost,{status:'ready'}); console.log(`\nmove to ready, ${step}:`,moved.status,moved.json?.task?.status); }
 show({events:(await task(lost)).events.slice(-3)});

 // The person's pass, from `blocked`: one step.
 const again=await give('Passed after its review failed',off);
 await until(again,'the second Task is blocked',read=>read.task.status==='blocked');
 const passed=await patch(again,{status:'done',summary:'The page is ready.\n\nPassed by A Person'});
 const after=await task(again);
 console.log('\npass from blocked:',passed.status,after.task.status,JSON.stringify(after.runs.at(-1),['id','profile','status','outcome','summary']));
 show({events:after.events.slice(-2)});
});
