// CI's own hand on one Company's Engine while its Agents are updated alone (#4492): run in a container on that Engine's
// network, beside a fake model that no update of the pages replaces (docs/engine-probes/engine-stack/fake-model.mjs, as
// `fake-model`). ENGINE is the Engine's name, ENGINE_KEY its key.
//
//   point                  the Engine's root profile asks the fake model
//   run <seconds> <text>   starts a Run whose answer comes that many seconds later, waits until the model has it, prints its id
//   ended <run>            waits for that Run's end and prints its status and its words
//   routine <seconds> <text>   a one-time Routine due that many seconds from now
//   asked <text>           how often the model was asked for it
import assert from 'node:assert/strict';

const [command,...words]=process.argv.slice(2);
const {ENGINE:name,ENGINE_KEY:key}=process.env;
assert.ok(name&&key,'the Engine and its key are given to this check alone');
const headers={Authorization:`Bearer ${key}`,'Content-Type':'application/json'};
const ask=async(port,path,options={})=>{
 const answer=await fetch(`http://${name}:${port}${path}`,{headers,signal:AbortSignal.timeout(30000),...options});
 const text=await answer.text();
 assert.ok(answer.ok,`${path} answered ${answer.status} ${text.slice(0,300)}`);
 return JSON.parse(text);
};
const asked=async text=>(await (await fetch('http://fake-model:8080/requests')).json()).filter(one=>one.tools?.length&&one.users.at(-1)?.includes(text)).length;
const until=async(what,seconds,test)=>{
 const end=Date.now()+seconds*1000;
 for(;;) { const got=await test(); if(got) return got; assert.ok(Date.now()<end,`${what} within ${seconds} seconds`); await new Promise(resolve=>setTimeout(resolve,500)); }
};
const post=(port,path,body)=>ask(port,path,{method:'POST',body:JSON.stringify(body)});

if(command==='point') {
 const yaml='model:\n  provider: custom\n  default: fake-model\n  base_url: http://fake-model:8080/v1\n  api_key: fake-model-key\n  context_length: 128000\n';
 await ask(9119,'/api/config/raw',{method:'PUT',body:JSON.stringify({yaml_text:yaml})});
} else if(command==='run') {
 const [seconds,text]=words;
 const {run_id:run}=await post(8642,'/v1/runs',{input:`${text}\nDELAY ${seconds}\nREPLY ${text} came whole`});
 await until('the model has the Run',60,()=>asked(text));
 console.log(run);
} else if(command==='ended') {
 const read=await until('the Run ends',180,async()=>{ const now=await ask(8642,`/v1/runs/${encodeURIComponent(words[0])}`); return ['queued','started','running','claimed'].includes(now.status)?null:now; });
 console.log(`${read.status} ${read.output}`);
} else if(command==='routine') {
 const [seconds,text]=words;
 await post(9119,'/api/cron/jobs',{name:text,prompt:`${text}\nREPLY ok`,schedule:new Date(Date.now()+Number(seconds)*1000).toISOString(),deliver:'local'});
} else if(command==='asked') console.log(await asked(words[0]));
else throw new Error(`no such step: ${command}`);
process.exit(0);
