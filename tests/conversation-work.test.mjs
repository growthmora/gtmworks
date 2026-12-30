import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stepWords } from '../lib/step-words.mjs';
import { workDone, workRows } from '../lib/conversation-work.mjs';

// #5660: the line over a reply says what its Agent did, by kind, and opens to a row for each thing in the order it happened.
const messages=JSON.parse(readFileSync(new URL('../lib/messages/conversation.en.json',import.meta.url),'utf8'));
const said=([key,...values])=>{ assert.ok(messages[key],`${key} is in the catalogue`); return messages[key].replace(/\{(\d+)\}/g,(_,at)=>String(values[at])); };
const step=(tool,more={})=>({tool,state:'done',...more});
const steps=(tool,count,more)=>Array.from({length:count},()=>step(tool,more));
const summary=list=>{ const {kinds,more,failed}=workDone(list); return [kinds.map(said),more,failed]; };

test('the summary counts one kind, in words for one and for several',()=>{
 assert.deepEqual(summary(steps('terminal',1)),[['Ran a command'],0,0]);
 assert.deepEqual(summary(steps('terminal',3)),[['Ran 3 commands'],0,0]);
 assert.deepEqual(summary(steps('web_search',4)),[['Searched the web'],0,0],'a search is not counted');
});

test('several kinds are said in the order each first happened, and past three the rest are a number of calls',()=>{
 assert.deepEqual(summary([step('terminal'),step('read_file'),step('terminal'),step('web_search'),step('read_file'),step('terminal')]),[['Ran 3 commands','Read 2 files','Searched the web'],0,0]);
 assert.deepEqual(summary([step('web_extract'),step('vision_analyze'),step('skill_view'),step('execute_code'),step('search_files'),step('execute_code')]),[['Read a page','Looked at an image','Read a Skill'],3,0]);
});

test('a failed call counts in its kind and among those that failed',()=>{
 assert.deepEqual(summary([step('web_extract'),step('web_search'),step('web_extract',{state:'failed'})]),[['Read 2 pages','Searched the web'],0,1]);
});

test('an App is said by its name once, and tools of no known kind are counted together',()=>{
 const gmail={label:'Gmail · send email'};
 assert.deepEqual(summary([step('connectors__gmail__send_email',gmail),step('ga4'),step('connectors__gmail__search',{label:'Gmail · search'}),step('meta_ads')]),[['Used Gmail','Used 2 tools'],0,0]);
 assert.deepEqual(summary([step('ga4')]),[['Used 1 tool'],0,0]);
 // A built-in tool Hermes's bridge labels is still of its own kind.
 assert.deepEqual(summary([step('web_search',{label:'Web Search'}),step('web_search')]),[['Searched the web'],0,0]);
});

test('each tool an Agent uses most has words as it runs and once it ended, and never its name',()=>{
 for(const tool of ['terminal','execute_code','read_file','search_files','web_search','web_extract','skill_view','vision_analyze','write_file','patch']) {
  const words=stepWords(tool); assert.ok(words,tool);
  for(const key of Object.values(words)) assert.doesNotMatch(said([key,2]),new RegExp(`_|${tool}`));
  assert.notEqual(said([words.now]),said([words.done]));
 }
 // Every tool with words has both forms, and the counted one where it says one.
 for(const tool of ['tool_search','clarify','manage_connections','plan_read','gtmworks_x','browser_click','kanban_create','todo','memory']) { const words=stepWords(tool); assert.ok(messages[words.now]&&messages[words.done],tool); }
});

test('the rows are the thinking and the Steps in the order they happened, no blank thought among them',()=>{
 const rows=workRows(['a','b','c'],[{text:'First.',after:0,ms:1000},{text:' \n',after:1},{text:'Then.',after:2,ms:2000},{text:'\nMore.',after:2,ms:500},{text:'Ahead.',after:9}]);
 assert.deepEqual(rows.map(row=>row.thought?[row.thought.text,row.thought.ms,row.at]:[row.step,row.at]),[['First.',1000,0],['a',0],['b',1],['Then.\n\nMore.',2500,2],['c',2],['Ahead.',undefined,3]]);
 assert.deepEqual(workRows([],[]),[]);
});
