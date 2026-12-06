import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { keptRun, runSideCommand } from '../lib/conversation-commands.mjs';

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
