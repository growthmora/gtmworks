// What becomes of a Task whose Engine's container is made again while its worker runs, as an update makes it: removed, and a
// new one on the same volume. CASE is `unnamed` (each container has Docker's own name for it, its id), `named` (each has
// the one name scripts/engine-template.yml gives) or `renamed` (the update that brings the name: an unnamed container,
// then a named one with gtmworks's start hook). Run it through run.sh beside it.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {main,api,manage,makeProfile,sleep,must,docker} from '../engine-stack/engine.mjs';

const {ENGINE_CONTAINER:engine,ENGINE_NETWORK:network,CASE:kind}=process.env;
const hook=fileURLToPath(new URL('../../../scripts/engine-after-stop.sh',import.meta.url));
const board='/api/plugins/kanban', say=line=>console.log(`  ${line}`);
const until=async(what,seconds,ask)=>{ for(const end=Date.now()+seconds*1000;;await sleep(1000)) { const got=await ask(); if(got) return got; assert.ok(Date.now()<end,what); } };
const tick=()=>must('a dispatcher tick',manage(`${board}/dispatch`,{method:'POST',body:{}}));
const read=async id=>must('read the Task',manage(`${board}/tasks/${id}`));

/** The Engine's container removed and made again from its own definition, with this hostname (none is Docker's own). */
function again(hostname,mounts=[]) {
 const [was]=JSON.parse(docker('inspect',engine));
 docker('rm','-f',engine);
 docker('run','-d','--name',engine,'--network',network,'--ip',was.NetworkSettings.Networks[network].IPAMConfig.IPv4Address,
  ...hostname?['--hostname',hostname]:[],...was.Config.Env.flatMap(one=>['-e',one]),...[...was.HostConfig.Binds,...mounts].flatMap(one=>['-v',one]),
  was.Config.Image,...was.Config.Cmd);
 return until('the Engine answers',120,async()=>(await api('/health').catch(()=>null))?.status===200&&(await manage('/api/profiles').catch(()=>null))?.status===200);
}

await main(async()=>{
 const name='gtmworks-engine-first';
 if(kind==='named') await again(name);
 await makeProfile('worker');
 const {task:{id}}=await must('make a Task',manage(`${board}/tasks`,{method:'POST',body:{title:'Hold on',body:'Wait.\nDELAY 600\nREPLY never seen',assignee:'worker'}}));
 await tick();
 const bound=await until('a worker is bound to the Task',60,async()=>{ const got=await read(id); return got.events.some(event=>event.kind==='worker_bound')&&got; });
 const first=bound.runs.at(-1).id;
 assert.equal(bound.task.status,'running');
 const before=docker('exec',engine,'hostname');
 await again(kind==='unnamed'?null:name,kind==='renamed'?[`${hook}:/etc/cont-init.d/016-engine-after-stop:ro`]:[]);
 say(`the new container has ${docker('exec',engine,'hostname')===before?'the same':'another'} hostname`);
 // Past the claim's 10 seconds and the grace, with ticks all the while.
 for(let left=6;left;left--) { await tick(); await sleep(3000); }
 const {task,runs}=await read(id), run=runs.find(one=>one.id===first);
 say(`the Run the old container began: ${run.ended_at?`ended, ${run.outcome}`:'still open'}`);
 say(`the Task: ${run.ended_at?['ready','running'].includes(task.status)?'free to go on':task.status:`${task.status}, held by the container that is gone`}`);
 assert.ok(['ready','running'].includes(task.status),task.status);
 assert.equal(run.ended_at?run.outcome:task.status,{unnamed:'running',named:'crashed',renamed:'reclaimed'}[kind]);
});
