import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logSettingChange, settingMark } from '../lib/agent-setting-log.mjs';
import { settingLog } from './setting-log.mjs';

// #1545: one changed Agent setting is one row of the Company log, however often its save is tried. The newest row for
// the setting is what was last logged, and a save whose value matches it writes none, so a retry completes a row a failed
// write missed and a save that changed nothing writes no second one.
const company='10000000-0000-0000-0000-000000000001';
const agent='3b000000-0000-0000-0000-000000000011';
/** @param {ReturnType<typeof settingLog>} log */
const dbOf=log=>({rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>log.answer(name,args)});

test('a setting with no row yet writes one, and the same value again writes no second', async () => {
 const log=settingLog(); const db=dbOf(log);
 assert.equal(await logSettingChange(db,{company,agent,setting:'memory.memory_char_limit',old:2200,new:2400}),true);
 assert.deepEqual(log.args('log_engine_setting'),[{c:company,agent,setting:'memory.memory_char_limit',old_value:2200,new_value:2400}]);
 assert.equal(await logSettingChange(db,{company,agent,setting:'memory.memory_char_limit',old:2400,new:2400}),true);
 assert.equal(log.args('log_engine_setting').length,1,'the Engine already holds what was logged');
});

test('a save whose Engine write failed to log is completed by the same save again, with the last logged value before it', async () => {
 const log=settingLog(); const db=dbOf(log);
 await logSettingChange(db,{company,agent,setting:'agent.reasoning_effort',old:'low',new:'high'});
 assert.equal(await logSettingChange(db,{company,agent,setting:'agent.reasoning_effort',old:'xhigh',new:'xhigh'}),true);
 assert.deepEqual(log.args('log_engine_setting').at(-1),{c:company,agent,setting:'agent.reasoning_effort',old_value:'high',new_value:'xhigh'},
  'the value before a completed row is the one last logged, never the value the Engine holds now');
 assert.equal(await logSettingChange(db,{company,agent,setting:'agent.reasoning_effort',old:'xhigh',new:'xhigh'}),true);
 assert.equal(log.args('log_engine_setting').length,2,'a third save writes none');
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

test('About and Voice keep no value before them, and the row takes their digest', async () => {
 const log=settingLog(); const db=dbOf(log);
 const first=settingMark('Old words.');
 await logSettingChange(db,{company,agent,field:'about',new:first});
 const next=settingMark('New words.');
 assert.equal(await logSettingChange(db,{company,agent,field:'about',new:next}),true);
 assert.deepEqual(log.args('log_agent_setting').at(-1),{c:company,agent,field:'about',old_value:null,new_value:next},
  'the words never reach the row, only their digest');
 assert.equal(await logSettingChange(db,{company,agent,field:'about',new:next}),true);
 assert.equal(log.args('log_agent_setting').length,2,'the same words again write no row');
});

test('a read the database refused still writes, and a write it refused says the row is missing', async () => {
 const log=settingLog(); const db=dbOf(log);
 log.failRead();
 assert.equal(await logSettingChange(db,{company,agent,setting:'timezone',old:'UTC',new:'Africa/Cairo'}),true,'the write decides when the mark cannot be read');
 assert.equal(log.args('log_engine_setting').length,1);
 log.failWrite();
 assert.equal(await logSettingChange(db,{company,agent,setting:'timezone',old:'Africa/Cairo',new:'Europe/London'}),false);
 assert.equal(log.args('log_engine_setting').length,1,'the failed row is not in the log');
});

test('a page field is logged by log_agent_setting and an Engine key by log_engine_setting, and a mark is never the value', async () => {
 const log=settingLog(); const db=dbOf(log);
 assert.equal(await logSettingChange(db,{company,agent,field:'archive',old:'off',new:'7'}),true);
 assert.equal(await logSettingChange(db,{company,agent,setting:'model',old:'a/one',new:'b/two'}),true);
 assert.deepEqual(log.rows.map(row=>row.name),['log_agent_setting','log_engine_setting']);
 const mark=settingMark({provider:'edge',voice:'en-US-AriaNeural',speed:0.85});
 assert.match(mark,/^[0-9a-f]{64}$/);
 assert.equal(mark,settingMark({provider:'edge',voice:'en-US-AriaNeural',speed:0.85}),'the same value gives the same mark');
 assert.notEqual(mark,settingMark({provider:'edge',voice:'en-US-AriaNeural',speed:1}));
 assert.ok(!mark.includes('en-US-AriaNeural'),'no value of the field is in its mark');
});
