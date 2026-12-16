import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedFiles, compactedMessage, delegationRow, subagentCards } from '../lib/turn-cards.mjs';

// The cards a Turn leaves (#1488), read from the Engine's session rows as the probe recorded them
// (docs/engine-probes/conversation-socket.md, section 8): a sub-agent a Turn handed work to, the files it changed, and a
// message the Engine archived with no words left.

const colour=(code,text)=>`\u001b[${code}m${text}\u001b[0m`;
const diff=(path,hunk,lines)=>['  ┊ review diff',colour('38;2;218;165;32',`a/${path} → b/${path}`),colour('38;2;139;134;130',hunk),...lines.map(line=>colour('38;2;255;255;255;48;2;19;87;20',line))].join('\n');
const toolRow=(name,answer,inline)=>({role:'tool',tool_name:name,content:JSON.stringify(answer),...(inline?{display_metadata:{tool_result_metadata:{inline_diff:inline}}}:{})});

test('a delegate_task answer is one card for each sub-agent, working until the Engine stores its result',()=>{
 const call=toolRow('delegate_task',{status:'dispatched',mode:'background',count:2,delegation_id:'deleg_1',goals:['Draft ideas\nfrom the report','Check stockists'],subagent_ids:['sa-0-a','sa-1-b']});
 assert.deepEqual(subagentCards([call],[call]),[{id:'sa-0-a',goal:'Draft ideas\nfrom the report',state:'working'},{id:'sa-1-b',goal:'Check stockists',state:'working'}]);
 const back={role:'user',display_kind:'async_delegation_complete',content:'[ASYNC DELEGATION BATCH COMPLETE — deleg_1]',display_metadata:{delegation_id:'deleg_1',task_count:2,completed_count:2,failed_count:0,duration_seconds:20.6}};
 assert.deepEqual(subagentCards([call],[call,back]).map(card=>`${card.state} ${card.seconds}`),['done 21','done 21']);
 const failed={...back,display_metadata:{...back.display_metadata,completed_count:0,failed_count:2}};
 assert.deepEqual(subagentCards([call],[call,failed]).map(card=>card.state),['failed','failed']);
 // Some ended well and some did not: the Engine's row does not say which.
 const mixed={...back,display_metadata:{...back.display_metadata,completed_count:1,failed_count:1}};
 assert.deepEqual(subagentCards([call],[call,mixed]).map(card=>card.state),['ended','ended']);
 // Another delegation's result says nothing of this one.
 const other={...back,display_metadata:{...back.display_metadata,delegation_id:'deleg_2'}};
 assert.deepEqual(subagentCards([call],[call,other]).map(card=>card.state),['working','working']);
 // On an older page the row of its result may be past what was read: ended, how unknown, never working for good.
 assert.deepEqual(subagentCards([call],[call],false).map(card=>`${card.state} ${card.seconds}`),['ended undefined','ended undefined']);
 assert.equal(subagentCards([call],[call],false)[0].unread,true);
 assert.equal(subagentCards([call],[call,back],false)[0].unread,undefined);
 assert.deepEqual(subagentCards([call],[call,back],false).map(card=>card.state),['done','done']);
 // The time the Engine stored the result is when they ended (#3400).
 assert.deepEqual(subagentCards([call],[call,{...back,timestamp:1765800000.5}]).map(card=>card.endedAt),['2025-12-15T12:00:00.500Z','2025-12-15T12:00:00.500Z']);
 assert.equal(subagentCards([call],[call,back])[0].endedAt,undefined);
 assert.equal(delegationRow(back),true);
 assert.equal(delegationRow({role:'user',content:'hello'}),false);
});

test('a delegate_task the Engine refused, or a sub-agent id that is not one, is no card',()=>{
 assert.deepEqual(subagentCards([toolRow('delegate_task',{success:false,error:'no'})],[]),[]);
 assert.deepEqual(subagentCards([toolRow('delegate_task',{status:'dispatched',delegation_id:'d',goals:['x'],subagent_ids:['../../etc']})],[]),[]);
 assert.deepEqual(subagentCards([{role:'tool',tool_name:'delegate_task',content:'not json'}],[]),[]);
});

test('the files a Turn changed: each once, with its lines added and removed, new or edited, from the diffs the Engine kept',()=>{
 const rows=[
  toolRow('write_file',{bytes_written:15,resolved_path:'/work/mira/report.md'},diff('/work/mira/report.md','@@ -0,0 +1,3 @@',['+# Report','+one','+two'])),
  toolRow('write_file',{bytes_written:6,resolved_path:'/work/mira/ideas/week-2.md'},diff('/work/mira/ideas/week-2.md','@@ -0,0 +1,2 @@',['+a','+b'])),
  toolRow('patch',{success:true,resolved_path:'/work/mira/report.md'},diff('/work/mira/report.md','@@ -1,3 +1,3 @@',[' # Report','-one','+one and a half',' two'])),
  toolRow('patch',{success:true,resolved_path:'/work/mira/checklist.md'},diff('/work/mira/checklist.md','@@ -4,3 +4,4 @@',['-[ ] stock','+[x] stock','+--- not a header','--- a line "-- " removed','+++ a line "++ " added'])),
  // A file tool that failed changed nothing; a tool that is no file tool is none of these.
  toolRow('patch',{success:false,error:'Failed to read file'},diff('/work/mira/gone.md','@@ -1 +1 @@',['-a','+b'])),
  toolRow('terminal',{output:'ok'},diff('/work/mira/x.md','@@ -0,0 +1 @@',['+x'])),
 ];
 assert.deepEqual(changedFiles(rows).map(({path,added,removed,made})=>({path,added,removed,made})),[
  {path:'/work/mira/report.md',added:4,removed:1,made:true},
  {path:'/work/mira/ideas/week-2.md',added:2,removed:0,made:true},
  {path:'/work/mira/checklist.md',added:3,removed:2,made:false},
 ]);
 // Each names the row and place its newest diff is at, which a read of the file finds again.
 const report=changedFiles(rows)[0];
 assert.equal(report.row,rows[2]); assert.equal(report.n,0);
});

test('a file tool row with no diff kept is no changed file',()=>{
 assert.deepEqual(changedFiles([toolRow('write_file',{bytes_written:1,resolved_path:'/work/mira/a.md'})]),[]);
});

test('a message the Engine archived with no words left is a compacted one; one that kept its words, or a call, is not',()=>{
 assert.equal(compactedMessage({role:'user',content:'',compacted:1,active:0}),true);
 assert.equal(compactedMessage({role:'assistant',content:'  ',compacted:1,active:0}),true);
 assert.equal(compactedMessage({role:'user',content:'turn 1',compacted:1,active:0}),false);
 assert.equal(compactedMessage({role:'user',content:'',compacted:0,active:1}),false);
 assert.equal(compactedMessage({role:'assistant',content:'',compacted:1,tool_calls:[{id:'c'}]}),false);
 assert.equal(compactedMessage({role:'tool',content:'',compacted:1}),false);
});
