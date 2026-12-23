// CI runs this on stdin inside /app in the installed web container, once the first Company's Agents run on the fake model.
// It proves, on the pinned release, that an outside system's signed event sent to the public address (through the install's
// own gateway, with no session) starts a Run of the right Agent with the event in its prompt (#4203, ADR 0078): the
// webhook is made through the driver as the Agent's page makes one, the event is sent as an outside system signs it, and
// the Run's own session is read back from the Engine. The same event again starts nothing; a wrong signature, an old
// timestamp, a webhook switched off and an unknown one are the same refusal; and no other path of the Engine answers.
//   <marker>: a word the event carries, which the job then looks for in every log.
// It prints states and statuses only, never the secret.
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
const {companyEngine}=await import(`${process.cwd()}/lib/engine/handle.mjs`);
const {serviceDb}=await import(`${process.cwd()}/lib/company-engine.mjs`);
const marker=process.argv[2];
assert.match(marker,/^[a-z0-9-]+$/);
const {data:agents,error}=await serviceDb().from('hermes_agents').select('id,company_id,profile').like('profile','co-%');
assert.equal(error,null);
const engines=new Map();
for(const agent of agents) engines.set(agent.id,await companyEngine(agent.company_id));
const [mine,other]=[...agents].sort((a,b)=>Number(b.profile===process.env.EVENT_PROFILE)-Number(a.profile===process.env.EVENT_PROFILE));
assert.ok(mine&&other&&mine.profile===process.env.EVENT_PROFILE,'two Companies, each with its main Agent');
const on=agent=>engines.get(agent.id).on(agent.profile);

const made=await on(mine).webhooks.create({name:'install-check',events:[],prompt:'Look at this event.'});
assert.equal(made.state,'saved');
const delivery=randomUUID();
const post=(agent,{name='install-check',id=delivery,secret=made.secret,at=Math.floor(Date.now()/1000),path=`/api/agent-events/${agent.id}/${name}`,method='POST'}={})=>{
 const body=JSON.stringify({type:'install.check',words:marker});
 return fetch(`http://gateway:8080${path}`,{method,redirect:'manual',...(method==='POST'?{body}:{}),headers:{'x-webhook-timestamp':String(at),'x-request-id':id,'x-webhook-signature-v2':createHmac('sha256',secret).update(`${at}.${body}`).digest('hex')}})
  .then(async answer=>`${answer.status} ${await answer.text()}`);
};
const sent=Date.now();
assert.equal(await post(mine),'202 {"status":"accepted"}');
assert.equal(await post(mine),'200 {"status":"duplicate"}');

// The Run's own session, on the Agent's profile: Hermes marks where it came from, and its first message is the prompt.
const read=async(agent,path)=>{
 const {data:company}=await serviceDb().from('companies').select('engine_id').eq('id',agent.company_id).single();
 assert.ok(company.engine_id);
 const response=await fetch(`${process.env.HERMES_MANAGEMENT_ADDRESS}${path}${path.includes('?')?'&':'?'}profile=${agent.profile}`,{headers:{Authorization:`Bearer ${process.env.ENGINE_KEY}`}});
 return response.ok?response.json():null;
};
let sessions=[],answered=null;
for(let left=60;left>0&&!answered;left--) {
 sessions=((await read(mine,'/api/sessions?limit=100'))?.sessions??[]).filter(session=>session.source==='webhook');
 const messages=sessions[0]?(await read(mine,`/api/sessions/${sessions[0].id}/messages`))?.messages??[]:[];
 if(messages.some(message=>message.role==='assistant')) answered=messages;
 else await new Promise(resolve=>setTimeout(resolve,1000));
}
assert.ok(answered,'the Run answered');
assert.equal(sessions.length,1,'one Run for the event and its repeat');
const prompt=String(answered.find(message=>message.role==='user')?.content);
assert.ok(prompt.includes('Look at this event.')&&prompt.includes(marker),'the event is in the Run\'s prompt');
const seconds=Math.round((Date.now()-sent)/1000);

const refused='401 {"error":"refused"}';
assert.equal(await post(mine,{id:randomUUID(),secret:'other'}),refused,'a wrong signature');
assert.equal(await post(mine,{id:randomUUID(),at:Math.floor(Date.now()/1000)-400}),refused,'an old timestamp');
assert.equal(await post(mine,{id:randomUUID(),name:'nope'}),refused,'an unknown webhook');
assert.equal(await post(other,{id:randomUUID()}),refused,'the other Company\'s Agent');
assert.equal((await on(mine).webhooks.toggle({name:'install-check',enabled:false})).state,'saved');
assert.equal(await post(mine,{id:randomUUID()}),refused,'a webhook switched off');
// Nothing else of the Engine's listener, whose other paths these are.
for(const path of [`/webhooks/${mine.profile}-install-check`,`/p/${mine.profile}/webhooks/${mine.profile}-install-check`,`/api/agent-events/${mine.id}/..%2F..%2Fhealth`,`/api/agent-events/${mine.id}/install-check/health`,`/api/agent-events/${mine.id}`])
 assert.doesNotMatch(await post(mine,{id:randomUUID(),path}),/^2/,path);
assert.match(await post(mine,{method:'GET'}),/^405 /);
assert.equal((await on(mine).webhooks.remove('install-check')).state,'saved');
assert.deepEqual(await on(mine).webhooks.read(),{state:'found',items:[]});
console.log(JSON.stringify({event:'accepted',repeat:'duplicate',runs:sessions.length,seconds}));
