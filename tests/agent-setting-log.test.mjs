import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logSettingChange, settingMark } from '../lib/agent-setting-log.mjs';
import { settingLog } from './setting-log.mjs';

// #1545: one changed Agent setting is one row of the Company log, however often its save is tried. A save the Engine took
// writes its row, and records it as owed first so a row the database refused is completed by the next save; a save that
// changed nothing writes none unless the setting owes exactly that value. The two are told apart by the mark the failed
// write left, never by the value the Engine happens to hold.
const company='10000000-0000-0000-0000-000000000001';
const agent='3b000000-0000-0000-0000-000000000011';
/** @param {ReturnType<typeof settingLog>} log */
const dbOf=log=>({rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>log.answer(name,args)});

test('a setting with no row yet writes one, and the same value again writes no second', async () => {
 const log=settingLog(); const db=dbOf(log);
 assert.equal(await logSettingChange(db,{company,agent,setting:'memory.memory_char_limit',old:2200,new:2400}),true);
 assert.deepEqual(log.args('log_engine_setting'),[{c:company,agent,setting:'memory.memory_char_limit',old_value:2200,new_value:2400}]);
 assert.equal(log.owed({setting:'memory.memory_char_limit'}),null,'the row cleared the mark it was owed');
 assert.equal(await logSettingChange(db,{company,agent,setting:'memory.memory_char_limit',old:2400,new:2400}),true);
 assert.equal(log.args('log_engine_setting').length,1,'the Engine already holds what was logged, and nothing is owed');
});

test('a save that changed nothing on a setting never logged writes no row', async () => {
 const log=settingLog(); const db=dbOf(log);
 assert.equal(await logSettingChange(db,{company,agent,setting:'timezone',old:'UTC',new:'UTC'}),true);
 assert.deepEqual(log.args('log_engine_setting'),[],'nothing is owed, so a no-change save writes none');
 assert.equal(log.owed({setting:'timezone'}),null);
});

test('a save whose row failed is completed by the same save again, with the value last logged before it', async () => {
 const log=settingLog(); const db=dbOf(log);
 assert.equal(await logSettingChange(db,{company,agent,setting:'agent.reasoning_effort',old:'low',new:'high'}),true);
 log.failWrite();
 assert.equal(await logSettingChange(db,{company,agent,setting:'agent.reasoning_effort',old:'high',new:'xhigh'}),false);
 assert.equal(log.owed({setting:'agent.reasoning_effort'}),'xhigh','the refused row left the row it owed');
 assert.equal(await logSettingChange(db,{company,agent,setting:'agent.reasoning_effort',old:'xhigh',new:'xhigh'}),true);
 assert.deepEqual(log.args('log_engine_setting').at(-1),{c:company,agent,setting:'agent.reasoning_effort',old_value:'high',new_value:'xhigh'},
  'the completion names the value last logged before it, never the value the Engine holds now');
 assert.equal(log.owed({setting:'agent.reasoning_effort'}),null);
 assert.equal(await logSettingChange(db,{company,agent,setting:'agent.reasoning_effort',old:'xhigh',new:'xhigh'}),true);
 assert.equal(log.args('log_engine_setting').length,2,'a third save writes none');
});

test('a mark whose value an older row already holds is still completed', async () => {
 const log=settingLog(); const db=dbOf(log);
 await logSettingChange(db,{company,agent,setting:'display.personality',old:'z',new:'a'});
 log.failWrite();
 assert.equal(await logSettingChange(db,{company,agent,setting:'display.personality',old:'b',new:'a'}),false);
 assert.equal(log.owed({setting:'display.personality'}),'a','the failed change back to a kept its mark');
 assert.equal(await logSettingChange(db,{company,agent,setting:'display.personality',old:'a',new:'a'}),true);
 assert.deepEqual(log.args('log_engine_setting').at(-1),{c:company,agent,setting:'display.personality',old_value:'a',new_value:'a'},
  'the change back to a value an older row holds is still completed');
 assert.equal(log.args('log_engine_setting').length,2);
});

test('a change the Engine took writes its row even when the newest logged value is the same', async () => {
 const log=settingLog(); const db=dbOf(log);
 await logSettingChange(db,{company,agent,setting:'fallback_model',old:'a/one',new:'b/two'});
 // The Engine was changed straight to a/one (not logged) and this save writes b/two again: a real change, one more row.
 assert.equal(await logSettingChange(db,{company,agent,setting:'fallback_model',old:'a/one',new:'b/two'}),true);
 assert.equal(log.args('log_engine_setting').length,2,'a change back to a logged value is one more row');
});

test('a field that keeps no value before it writes when the save changed the Engine, even with the same mark', async () => {
 const log=settingLog(); const db=dbOf(log);
 const mark=settingMark('Same words.');
 assert.equal(await logSettingChange(db,{company,agent,field:'about',new:mark,changed:true}),true);
 assert.equal(await logSettingChange(db,{company,agent,field:'about',new:mark,changed:true}),true);
 assert.equal(log.args('log_agent_setting').length,2,'a change back to the same words is one more row');
 assert.equal(await logSettingChange(db,{company,agent,field:'about',new:mark,changed:false}),true);
 assert.equal(log.args('log_agent_setting').length,2,'a save that changed nothing writes none');
});

test('About and Voice keep no value before them, and a row a failed write left is completed with none', async () => {
 const log=settingLog(); const db=dbOf(log);
 const first=settingMark('Old words.');
 const next=settingMark('New words.');
 assert.equal(await logSettingChange(db,{company,agent,field:'about',new:first,changed:true}),true);
 log.failWrite();
 assert.equal(await logSettingChange(db,{company,agent,field:'about',new:next,changed:true}),false);
 assert.equal(await logSettingChange(db,{company,agent,field:'about',new:next,changed:false}),true);
 assert.deepEqual(log.args('log_agent_setting').at(-1),{c:company,agent,field:'about',old_value:null,new_value:next},
  'the words never reach the row, only their digest, and no value before it');
 assert.equal(await logSettingChange(db,{company,agent,field:'voice',new:next,changed:false}),true);
 assert.equal(log.args('log_agent_setting').length,2);
});

test('a log the database refused to read is no answer, and a row it refused to write is owed', async () => {
 const log=settingLog(); const db=dbOf(log);
 log.failRead();
 assert.equal(await logSettingChange(db,{company,agent,setting:'timezone',old:'UTC',new:'UTC'}),false,'a save that cannot tell what is owed reports failure');
 log.failWrite();
 assert.equal(await logSettingChange(db,{company,agent,setting:'timezone',old:'UTC',new:'Africa/Cairo'}),false);
 assert.equal(log.owed({setting:'timezone'}),'Africa/Cairo','the row it owes is kept for the next save');
 assert.equal(log.args('log_engine_setting').length,0);
});

test('a page field is logged by log_agent_setting and an Engine key by log_engine_setting, and a mark is never the value', async () => {
 const log=settingLog(); const db=dbOf(log);
 assert.equal(await logSettingChange(db,{company,agent,field:'archive',old:'off',new:'7'}),true);
 assert.equal(await logSettingChange(db,{company,agent,setting:'model',old:'a/one',new:'b/two'}),true);
 assert.deepEqual(log.rows.map(row=>row.name),['log_agent_setting','log_engine_setting']);
 assert.equal(log.owed({field:'archive'}),null);
 assert.equal(log.owed({setting:'model'}),null);
 const mark=settingMark({provider:'edge',voice:'en-US-AriaNeural',speed:0.85});
 assert.match(mark,/^[0-9a-f]{64}$/);
 assert.equal(mark,settingMark({provider:'edge',voice:'en-US-AriaNeural',speed:0.85}),'the same value gives the same mark');
 assert.notEqual(mark,settingMark({provider:'edge',voice:'en-US-AriaNeural',speed:1}));
 assert.ok(!mark.includes('en-US-AriaNeural'),'no value of the field is in its mark');
});
