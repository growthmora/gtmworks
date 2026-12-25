import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { engineServing, withDriver } from './engine-records.mjs';
import { keptRun, runConversationCommand, runSideCommand } from '../lib/conversation-commands.mjs';
import { companyProfile, profileConfig } from '../lib/agent-toolsets.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';
import { forgetTurns } from '../lib/engine/turns.mjs';

// A /bg whose Conversation row is not written (#1502): its task already runs on the Engine, so the same send asked again
// writes the row of that task and starts no second task.
test('a /bg whose Conversation write fails writes it again for the same send, and never starts a second task', async () => {
 const sides=[]; const writes=[];
 const engine={turns:{side:async side=>{ sides.push(side); return {state:'background',session:`bg_${sides.length}`}; }}};
 let refuse=1;
 const service={rpc:async(name,args)=>{ writes.push({name,...args}); return refuse-->0?{data:null,error:{message:'lost'}}:{data:true,error:null}; }};
 const at={company:randomUUID(),person:randomUUID(),conversation:randomUUID(),engine,name:'/bg',arg:'write the recap'};
 const key=randomUUID();
 const first=await keptRun(key,()=>runSideCommand(service,at));
 assert.equal(first.state,'failed');
 assert.equal(sides.length,1);
 // Asked again at once, twice: one write, of the same Conversation and the same task.
 const [again,twice]=await Promise.all([keptRun(key,()=>assert.fail('started again')),keptRun(key,()=>assert.fail('started again'))]);
 assert.equal(sides.length,1,'no second task');
 assert.equal(writes.length,2,'the write alone is done again, once');
 assert.deepEqual(writes.map(write=>[write.name,write.conversation,write.session]),[['branch_conversation',sides[0].follow,'bg_1'],['branch_conversation',sides[0].follow,'bg_1']]);
 assert.deepEqual(again,{state:'background',name:'/bg',conversation:sides[0].follow});
 assert.deepEqual(twice,again);
 // Once written, the same send answers the Conversation, with nothing done again.
 assert.deepEqual(await keptRun(key,()=>assert.fail('started again')),again);
 assert.equal(writes.length,2);
});

// #4544: a rate limit's retry is sent on a model that is not its Agent's own only when the send could read the switched-on
// Providers, so a Skill's or /plan's Turn is sent with that read as a message's is.
test('the Turn a command starts is sent with the read of the switched-on Providers, as a message is', async () => {
 const [company,person,agent]=[randomUUID(),randomUUID(),randomUUID()]; const main=companyProfile(company);
 const fake=await engineServing(company);
 try {
  assert.equal((await provideProfile({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'},{name:main,soul:'',config:profileConfig(main)})).state,'configured');
  const rows={members:{role:'owner'},hermes_agents:{id:agent,name:'Lead',is_default:true}}; const tables=[];
  const db={
   from:table=>{ tables.push(table); const chain={select:()=>chain,eq:()=>chain,is:()=>chain,in:()=>chain,order:()=>chain,maybeSingle:async()=>({data:rows[table]??null,error:null}),then:done=>done({data:rows[table]?[rows[table]]:[],error:null})}; return chain; },
   rpc:async name=>name==='start_engine_conversation'?{data:{state:'engine',agent,session:`gtmworks-${randomUUID()}`,note:null,owner:false,made:true},error:null}
    :name==='company_app_agents'?{data:[{agent,name:'Lead',profile:main,main:true,own:true}],error:null}
    :name==='company_engine_target'?{data:[{profile:main,profiles:[]}],error:null}:{data:null,error:null}};
  const service={rpc:async()=>({data:true,error:null})}; const sent=[];
  const answer=await withDriver({command:'turns.command',send:'turns.send'},{
   command:async()=>({state:'send',message:'Plan a launch week',notice:''}),
   send:async(_connection,send)=>{ sent.push(send); return {state:'unreachable'}; },
  },()=>runConversationCommand(db,service,{company,person,conversation:randomUUID(),agent,text:'/plan a launch week',sendKey:randomUUID()}));
  assert.equal(sent.length,1,JSON.stringify(answer));
  // What they offer, and whether the session's own Provider is switched off (#4996).
  for(const read of ['offered','off']) {
   tables.length=0;
   assert.equal(typeof sent[0].offer?.[read],'function');
   await sent[0].offer[read]('openrouter');
   assert.ok(tables.includes('provider_order'),`which Providers are switched on is read by ${read}`);
  }
 } finally { forgetTurns(); await fake.close(); }
});
