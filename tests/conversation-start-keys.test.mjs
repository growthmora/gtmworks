import test from 'node:test';
import assert from 'node:assert/strict';
import { startConversationTurn, takenSend } from '../lib/conversation-start.mjs';

// #1500: a hand-off from the queue above the box asked again under its send key (`again`), its first asking's answer
// lost. The server answers a key it remembers with the Turn it started; one it does not know it never sends, however long
// the asking took on its way: the first may still be on its way, or have been taken before a restart or before the key
// was let go after ten minutes, and the Engine's socket carries no key to say. Nothing reaches the Engine or the database.
const conversation='30000000-0000-0000-0000-000000000001';
const refusing={from(){ throw new Error('the database was read'); },rpc(){ throw new Error('the database was read'); }};
const send=(sendKey,again)=>startConversationTurn(refusing,refusing,{company:'c',person:'p',conversation,message:'REPLY queued',sendKey,idle:true,...(again?{again:true}:{})});
const unknown={state:'refused',error:'queueUnknown',status:409};

test('a hand-off asked again under a key the server does not know is unknown, never sent, whatever the delay',async()=>{
 // Asked again at once, or an hour on, past the ten minutes a key is kept: a delay on the way changes nothing.
 const realNow=Date.now;
 try {
  assert.deepEqual(await send(crypto.randomUUID(),true),unknown);
  Date.now=()=>realNow()+60*60*1000;
  assert.deepEqual(await send(crypto.randomUUID(),true),unknown);
 } finally { Date.now=realNow; }
});

test('a first hand-off says nothing of being asked again, and is sent',async()=>{
 await assert.rejects(send(crypto.randomUUID(),false),/the database was read/);
});

// #1918, CodeRabbit on #2283: the same exemption a retry of an attached send gets is bound to the entry startConversationTurn
// would replay. A key within its ten minutes answers its Turn; one past them is let go and is no send to answer again, so
// its words are classified as a new send.
test('a send key past its ten minutes is let go, and one within them is still its Turn', () => {
 const sends=/** @type {Map<string,{at:number,answer:Promise<unknown>}>} */(/** @type {any} */(globalThis)[Symbol.for('gtmworks.turnSends')]);
 const key=crypto.randomUUID();
 const answer=Promise.resolve({state:'started',queued:false});
 sends.set(`${conversation}:${key}`,{at:Date.now(),answer});
 assert.equal(takenSend(conversation,key),answer);
 sends.set(`${conversation}:${key}`,{at:Date.now()-11*60*1000,answer});
 assert.equal(takenSend(conversation,key),null);
 assert.equal(sends.has(`${conversation}:${key}`),false,'the expired entry is let go');
});

// #5242: a reply quoted into a new Conversation may call another Agent by name; a send that says it stays with its own does.
test('a new Conversation goes to the Agent its words call, unless it says it stays with the one it names',async()=>{
 const asked=[]; const agents=[{id:'ads',name:'Ads',is_default:true},{id:'mona',name:'Mona',is_default:false}];
 const db={from:()=>({select:()=>({eq:async()=>({data:agents})})}),rpc:async(name,args)=>{ asked.push([name,args.agent]); return {data:null,error:{code:'42501'}}; }};
 for(const more of [{},{pinned:true}]) assert.equal((await startConversationTurn(db,refusing,{company:'c',person:'p',conversation:crypto.randomUUID(),agent:'ads',message:'> @Mona has the list',sendKey:crypto.randomUUID(),...more})).state,'refused');
 assert.deepEqual(asked,[['start_engine_conversation','mona'],['start_engine_conversation','ads']]);
});
