import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { emailStore } from '../addons/plan-board/store/email.mjs';
import { remindersStore } from '../addons/plan-board/store/reminders.mjs';
import { pushOut } from '../addons/plan-board/push-out.mjs';
import { pushKeys } from '../addons/plan-board/push.mjs';

// The Plan board's own work stops for a Company it is off for (#1798): the reminder poll and the email pass ask
// public.plan_board_on, as the Add-on's gate does, and visit only the Companies it is on for; the push sends nothing for
// one it is off for, reading no browser. tests/addons.spec.ts proves the reminder poll on the real database, with the
// Company turned off and on again.
const on='10000000-0000-0000-0000-000000000001', off='10000000-0000-0000-0000-000000000003';

test('the reminder poll visits only the Companies the Plan board is on for (#1798)',async()=>{
 const visited=[];
 const store=remindersStore({
  // The database the poll reads: only the Company it is on for has a row to visit.
  pool:{query:async sql=>{
   assert.match(sql,/from plan_board\.companies c where public\.plan_board_on\(c\.company_id,null\)/);
   return {rows:[{company_id:on}]};
  }},
  inCompany:async({company},work)=>{ visited.push(company); return work({query:async()=>[]}); },
 });
 assert.equal(await store.remind(),0);
 // The cards' pass and the checklist items' pass, for the Company it is on for alone; the Company it is off for, with
 // data in the schema, is never visited.
 assert.deepEqual(visited,[on,on]);
});

test('the email pass reads the due notifications of only the Companies the Plan board is on for (#1798)',async()=>{
 const visited=[];
 const store=emailStore({
  pool:{query:async sql=>{
   assert.match(sql,/from plan_board\.companies c where public\.plan_board_on\(c\.company_id,null\)/);
   return {rows:[{company_id:on}]};
  }},
  inCompany:async({company},work)=>{ visited.push(company); return work({query:async()=>[]}); },
  mailing:true,mail:null,
 });
 assert.deepEqual(await store.mailDue({period:3600000}),[]);
 assert.deepEqual(visited,[on]);
});

test('the push sends nothing for a Company the Plan board is off for (#1798)',async()=>{
 const ecdh=createECDH('prime256v1');
 ecdh.generateKeys();
 const browser={endpoint:'https://push.example.com/send/abc',p256dh:ecdh.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url'),
  language:'en',made:'1700000000000001'};
 let told=null;
 const asked=[],sent=[];
 const store={noticeAll:fn=>{ told=fn; return ()=>{ told=null; }; },companyOn:async company=>company===on,
  browsersOf:async company=>{ asked.push(company); return [browser]; },browserGone:async()=>{}};
 const stop=pushOut({store,install:pushKeys(randomBytes(32).toString('hex')),send:async()=>{ sent.push('sent'); return {status:201}; }});
 const note=company=>({id:1,kind:'dueSoon',at:'2026-12-09T10:00:00.000Z',read:false,board:{id:'70000000-0000-4000-8000-000000000001',name:'Plan'},
  card:null,actor:null,about:{due:'2026-12-09T11:00:00.000Z'},company,person:'20000000-0000-0000-0000-000000000002'});
 told(note(off));
 await new Promise(resolve=>setTimeout(resolve,50));
 assert.deepEqual({asked,sent},{asked:[],sent:[]},'nothing is read and nothing is sent for the Company it is off for');
 told(note(on));
 await new Promise(resolve=>setTimeout(resolve,50));
 assert.deepEqual(asked,[on]);
 assert.equal(sent.length,1,'a notification of a Company it is on for still goes to its browsers');
 stop();
 assert.equal(told,null);
});
