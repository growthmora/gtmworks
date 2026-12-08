import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurnSession } from '../lib/conversation-start.mjs';
import { heldSession } from '../lib/engine/turns.mjs';

// #1946 cause A: start_engine_conversation writes gtmworks's own session id on the row before the Engine's session is
// open (lib/conversation-start.mjs openTurnSession), so a messages read in that window asked the Engine for an id it
// never made, was told `missing`, and the page stopped on "This Conversation couldn't be read." with no thread for the
// rest of the Turn. The Conversation is held as opening from before the row is written until every open of it ends,
// and a read meanwhile shows no message (lib/conversation-messages.ts, conversationMessagesPage's `opening` branch).
const company='10000000-0000-0000-0000-000000001946';
const person='20000000-0000-0000-0000-000000001946';
const agent='a9460000-0000-0000-0000-000000000001';

/** A sender's database whose Engine read is held at `rowWritten` until `letGo`: the row names gtmworks's session id,
 * and no Engine record serves this Company in a unit test, so the send is refused once the read comes back. */
function sender(conversation) {
 let atRow=null; let written=()=>{}; let letGo=()=>{};
 const rowWritten=new Promise(resolve=>{ written=resolve; });
 const released=new Promise(resolve=>{ letGo=resolve; });
 return {
  atRow:()=>atRow,
  rowWritten,
  letGo,
  db:{
   from:()=>{ const chain={select:()=>chain,eq:()=>chain,then:done=>done({data:[],error:null})}; return chain; },
   /** @param {string} name @param {any} args */
   rpc:async(name,args)=>{
    if(name==='start_engine_conversation') { atRow=heldSession(conversation); written(); return {data:{state:'engine',agent:args.agent,session:`gtmworks-${conversation}`,note:null,owner:false},error:null}; }
    if(name==='company_app_agents') { await released; return {data:[{agent,name:'Ads',profile:'chat'}],error:null}; }
    return {data:null,error:null};
   },
  },
 };
}

test('a Conversation is held as opening from before its row names gtmworks\'s session id until every open of it ends',async()=>{
 const conversation=randomUUID();
 const first=sender(conversation); const second=sender(conversation);
 const one=openTurnSession(first.db,{rpc:async()=>({error:null})},{company,person,conversation,agent,message:'REPLY hi'});
 const two=openTurnSession(second.db,{rpc:async()=>({error:null})},{company,person,conversation,agent,message:'REPLY hi'});
 await Promise.all([first.rowWritten,second.rowWritten]);
 assert.deepEqual(first.atRow(),{opening:true},'held from before the row is written');
 assert.deepEqual(heldSession(conversation),{opening:true});
 first.letGo();
 assert.equal((await one).state,'refused');
 assert.deepEqual(heldSession(conversation),{opening:true},'the other send still opens it');
 second.letGo();
 assert.equal((await two).state,'refused');
 assert.equal(heldSession(conversation),null);
});
