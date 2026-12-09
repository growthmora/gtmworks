import { test } from 'node:test';
import assert from 'node:assert/strict';
import { oneAtATime } from '../lib/one-at-a-time.mjs';
import { changeCompanySetting, withCompanySettings } from '../lib/engine-settings.mjs';
import { changeAgentEffort } from '../lib/agent-effort.mjs';

// #436: the per-Company queue every Engine-settings writer and the Company knowledge saves take.
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

test('work for one key runs after the work before it has ended, a failure included, and other keys do not wait',async()=>{
 const queue=oneAtATime();
 const order=[];
 const step=(name,ms,fail=false)=>async()=>{ order.push(`${name} start`); await pause(ms); order.push(`${name} end`); if(fail) throw new Error(name); return name; };
 const first=queue('a',step('a1',40,true));
 const second=queue('a',step('a2',5));
 const other=queue('b',step('b1',5));
 await assert.rejects(first,/a1/);
 assert.equal(await second,'a2');
 assert.equal(await other,'b1');
 assert.deepEqual(order,['a1 start','b1 start','b1 end','a1 end','a2 start','a2 end']);
});

test('one Company spelled in two letter cases is one queue for its setting writes',async()=>{
 const upper='ABCDEF00-0000-0000-0000-000000000001';
 const order=[];
 // A database that refuses every write as not the Owner's, slowly, so each call ends right after its turn's first step,
 // the Owner check, which names the Company as that call spelled it.
 const db={rpc:async(/** @type {string} */ _name,/** @type {{c:string}} */ {c})=>{ const name=c===upper?'upper':'lower'; order.push(`${name} start`); await pause(30); order.push(`${name} end`); return {data:false,error:null}; }};
 const results=await Promise.all([
  changeCompanySetting(db,{company:upper,setting:'model',value:'openrouter/openai/gpt-5.4',hermes:null}),
  changeCompanySetting(db,{company:upper.toLowerCase(),setting:'model',value:'openrouter/openai/gpt-5.4',hermes:null}),
 ]);
 assert.deepEqual(results.map(result=>result.state),['notAllowed','notAllowed']);
 assert.deepEqual(order,['upper start','upper end','lower start','lower end']);
});

// #1545: a page field's save is a settings write of the Company too, so it ends before the next one begins: two
// overlapping saves cannot read each other's half-done Engine write and log a row with the wrong value before it.
test('an Agent page field waits for the Company setting write before it, as every settings write does',async()=>{
 const company='10000000-0000-0000-0000-000000000001';
 const order=[];
 const held=withCompanySettings(company,async()=>{ order.push('settings start'); await pause(40); order.push('settings end'); });
 const field=changeAgentEffort({}, {company,agent:'3b000000-0000-0000-0000-000000000011',effort:'loud'}).then(result=>{ order.push(`field ${result.state}`); return result; });
 assert.equal((await field).state,'invalid','the field is answered after the write before it');
 await held;
 assert.deepEqual(order,['settings start','settings end','field invalid']);
});
