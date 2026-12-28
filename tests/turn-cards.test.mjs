import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openedChanges, writtenWhole } from '../lib/file-changes.mjs';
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

const told=file=>[file.path,file.kind,file.added,file.removed];
test('the files a Turn changed: each once, with its lines added and removed, new or edited, from the diffs the Engine kept',()=>{
 const rows=[
  toolRow('write_file',{bytes_written:15,resolved_path:'/work/mira/report.md'},diff('/work/mira/report.md','@@ -0,0 +1,3 @@',['+# Report','+one','+two'])),
  toolRow('write_file',{bytes_written:6,resolved_path:'/work/mira/ideas/week-2.md'},diff('/work/mira/ideas/week-2.md','@@ -0,0 +1,2 @@',['+a','+b'])),
  toolRow('patch',{success:true,resolved_path:'/work/mira/report.md'},diff('/work/mira/report.md','@@ -1,3 +1,3 @@',[' # Report','-one','+one and a half',' two'])),
  toolRow('patch',{success:true,resolved_path:'/work/mira/checklist.md'},diff('/work/mira/checklist.md','@@ -4,2 +4,3 @@',['-[ ] stock','--- a line "-- " removed','+[x] stock','+--- not a header','+++ a line "++ " added'])),
  // A file tool that failed changed nothing; a tool that is no file tool is none of these.
  toolRow('patch',{success:false,error:'Failed to read file'},diff('/work/mira/gone.md','@@ -1 +1 @@',['-a','+b'])),
  toolRow('terminal',{output:'ok'},diff('/work/mira/x.md','@@ -0,0 +1 @@',['+x'])),
 ];
 assert.deepEqual(changedFiles(rows).map(told),[
  ['/work/mira/report.md','new',4,1],
  ['/work/mira/ideas/week-2.md','new',2,0],
  ['/work/mira/checklist.md','edited',3,2],
 ]);
 // Each names the row and place its newest diff is at, which a read of the file finds again.
 const report=changedFiles(rows)[0];
 assert.equal(report.row,rows[2]); assert.equal(report.n,0);
 // Both of its changes are kept, in the order they were made.
 assert.deepEqual(report.changes.map(change=>drawn(change)),[['+# Report','+one','+two'],[' # Report','-one','+one and a half',' two']]);
});

// The lines of a change as they are drawn, each after its sign; parts of the file apart by '~'.
const drawn=change=>change.parts.flatMap((part,at)=>[...(at?['~']:[]),...part.map(line=>`${line.sign}${line.text}`)]);
// `patch`'s own answer as the pinned Engine writes it (tools/builtin/files/operations.py _unified_diff, v4a.py).
const edited=(unified,inline)=>toolRow('patch',{success:true,diff:unified},inline);

test('a change of more than 80 lines is counted whole from the patch answer\'s own diff, and a cut inline diff alone is marked as cut',()=>{
 const lines=Array.from({length:120},(_,at)=>`+line ${at+1}`);
 const whole=`--- a//work/mira/long.md\n+++ b//work/mira/long.md\n@@ -1,1 +1,121 @@\n # Long\n${lines.join('\n')}\n`;
 const cut=`${diff('/work/mira/long.md','@@ -1,1 +1,121 @@',[' # Long',...lines.slice(0,77)])}\n${colour('38;2;139;134;130','… omitted 43 diff line(s) across 1 additional file(s)/section(s)')}`;
 const [file]=changedFiles([edited(whole,cut)]);
 assert.deepEqual(told(file),['/work/mira/long.md','edited',120,0]);
 assert.equal(file.changes[0].cut,undefined);
 const [short]=changedFiles([toolRow('patch',{success:true},cut)]);
 // What is left of a cut change is not its count, whatever other change the file has.
 assert.deepEqual([told(short),short.cut],[['/work/mira/long.md','edited',undefined,undefined],true]);
 assert.deepEqual(changedFiles([edited(whole,cut),toolRow('patch',{success:true},cut)]).map(each=>[told(each),each.cut,each.changes.length]),[[told(short),true,2]]);
 assert.equal(short.changes[0].cut,true);
 assert.equal(drawn(short.changes[0]).at(-1),'+line 77','the Engine\'s own summary is no line of the file');
 // Cut just where a part of the file ends, it is still marked.
 const [ended]=changedFiles([toolRow('patch',{success:true},`${diff('/work/mira/a.md','@@ -1 +1 @@',['-a','+b'])}\n… omitted 9 diff line(s)`)]);
 assert.equal(ended.changes[0].cut,true);
});

test('inside a hunk every line is the file\'s own, whatever it starts with, and the parts of a file stay apart',()=>{
 const [file,other]=changedFiles([edited('--- a/n.sql\n+++ b/n.sql\n@@ -1,3 +1,3 @@\n a\n--- old note\n+++ new note\n b\n@@ -20,2 +20,1 @@\n c\n-d\n\n--- a/o.md\n+++ b/o.md\n@@ -1 +1 @@\n-x\n+y\n')]);
 assert.deepEqual(told(file),['n.sql','edited',1,2]);
 assert.deepEqual(drawn(file.changes[0]),[' a','--- old note','+++ new note',' b','~',' c','-d']);
 assert.deepEqual(told(other),['o.md','edited',1,1]);
});

test('a last line with no newline, which the Engine writes against the line after it, is still two lines',()=>{
 const change=text=>drawn(changedFiles([edited(`--- a/n.md\n+++ b/n.md\n${text}`)])[0].changes[0]);
 // Python's difflib of 'a\nb' and 'a\nc'; of 'b' and 'b\nc'; and of two last lines that hold a plus of their own.
 assert.deepEqual(change('@@ -1,2 +1,2 @@\n a\n-b+c'),[' a','-b','+c']);
 assert.deepEqual(change('@@ -1 +1,2 @@\n-b+b\n+c'),['-b','+b','+c']);
 assert.deepEqual(change('@@ -1 +1 @@\n-1+1 is two+1+1 is three'),['-1+1 is two','+1+1 is three']);
});

test('a patch of several files gives each its own: one added with no hunk, one deleted, and one only moved is none',()=>{
 const files=changedFiles([edited('--- /dev/null\n+++ b//work/mira/new.md\n+# New\n+\n+++ b/line\n--- a//work/mira/old.md\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-one\n-two\n\n# Moved: a.md -> b.md')]);
 assert.deepEqual(files.map(told),[['/work/mira/new.md','new',3,0],['/work/mira/old.md','deleted',0,2]]);
 assert.deepEqual(drawn(files[0].changes[0]),['+# New','+','+++ b/line']);
});

test('a file written whole with no diff kept is listed as written, with its words and no counts; a failed write is not',()=>{
 const write=(id,args,answer)=>[{role:'assistant',content:'',tool_calls:[{id,type:'function',function:{name:'write_file',arguments:JSON.stringify(args)}}]},{...toolRow('write_file',answer),tool_call_id:id}];
 const rows=[...write('c1',{path:'plan.md',content:'# Plan\none\n'},{bytes_written:11,resolved_path:'/work/mira/plan.md'}),
  edited('--- a//work/mira/plan.md\n+++ b//work/mira/plan.md\n@@ -1,2 +1,2 @@\n # Plan\n-one\n+two\n'),
  ...write('c2',{path:'notes.md',content:'x'},{bytes_written:1}),
  ...write('c3',{path:'no.md',content:'x'},{error:'Refusing to write'}),
  ...write('c4',{path:'no.md',content:'x'},{success:false})];
 const files=changedFiles(rows);
 assert.deepEqual(files.map(told),[['/work/mira/plan.md','written',undefined,undefined],['notes.md','written',undefined,undefined]]);
 // Written, then edited: one file, both in order.
 assert.deepEqual(files[0].changes.map(change=>[change.kind,drawn(change)]),[['written',[' # Plan',' one']],['diff',[' # Plan','-one','+two']]]);
 // A path only the call names is not one the row's own read finds again.
 assert.deepEqual(files.map(file=>file.unread),[undefined,true]);
 // The Engine no longer holds the call: the file is still listed, its words gone.
 assert.deepEqual(changedFiles([rows[1]]).map(file=>[file.path,file.changes[0].kind]),[['/work/mira/plan.md','gone']]);
});

test('an answer the Engine wrote a note of its own after is read all the same',()=>{
 const note='\n\n[Tool loop warning: repeated_call; count=3; try another way]';
 const row=(tool,answer)=>({...toolRow(tool,answer),content:JSON.stringify(answer)+note});
 assert.deepEqual(changedFiles([row('write_file',{bytes_written:1,resolved_path:'/w/a.md'}),row('patch',{success:true,diff:'--- a//w/b.md\n+++ b//w/b.md\n@@ -1 +1 @@\n-a\n+b\n'}),row('write_file',{error:'no',resolved_path:'/w/c.md'})]).map(told),[['/w/a.md','written',undefined,undefined],['/w/b.md','edited',1,1]]);
});

test('an opened change leaves out what a Step leaves out, saying so in its place, on the old side and the new',()=>{
 const secret=`sk-${'a1B2'.repeat(12)}`;
 const [file]=changedFiles([edited(`--- a/.env\n+++ b/.env\n@@ -1,6 +1,6 @@\n # keys\n-OPENAI_API_KEY=${secret}\n+OPENAI_API_KEY=${secret}9\n password:\n-  old words\n+  new words\n run hermes now\n-end\n+done\n`)]);
 const [opened]=openedChanges(file.changes);
 assert.doesNotMatch(JSON.stringify(opened),/sk-a1B2|words|hermes/);
 assert.deepEqual(opened.parts[0].map(line=>line.text===null?`${line.sign}?`:`${line.sign}${line.text}`),[' # keys','-?','+?',' ?','-?','+?',' ?','-end','+done']);
 const key=changedFiles([edited('--- a/k\n+++ b/k\n@@ -0,0 +1,4 @@\n+-----BEGIN PRIVATE KEY-----\n+c2VjcmV0\n+-----END PRIVATE KEY-----\n+after\n')])[0];
 assert.deepEqual(openedChanges(key.changes)[0].parts[0].map(line=>line.text),[null,null,null,'after']);
 // A part that starts inside a key, its BEGIN out of sight: its wide lines go with the short one after them, and what an END closes.
 const wide='MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7VJTUt9Us8cKj'; const sha='9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08';
 const inside=text=>openedChanges(changedFiles([edited(`--- a/k\n+++ b/k\n${text}`)])[0].changes)[0].parts[0].map(line=>line.text);
 assert.deepEqual(inside(`@@ -9,3 +9,3 @@\n ${wide}\n-${wide}\n+${wide.toLowerCase()}A\n c2hvcnQ=\n`),[null,null,null,null]);
 assert.deepEqual(inside('@@ -9,3 +9,4 @@\n c2hvcnQ=\n -----END PRIVATE KEY-----\n+after\n done\n'),[null,null,'after','done']);
 assert.deepEqual(inside(`@@ -9,2 +9,3 @@\n ${sha}\n+a word\n done\n`),[sha,'a word','done']);
});

test('an opened change longer than a Step\'s part ends where it is cut, and says so',()=>{
 const [file]=changedFiles([edited(`--- a/l\n+++ b/l\n@@ -0,0 +1,900 @@\n${Array.from({length:900},()=>`+${'word '.repeat(20)}`).join('\n')}\n`)]);
 assert.equal(file.added,900);
 const [opened]=openedChanges(file.changes);
 assert.equal(opened.cut,true);
 assert.equal(opened.parts[0].length,633);
 // A line end is counted too, so a file of empty lines is cut as well.
 const [empty]=openedChanges([writtenWhole('\n'.repeat(200000))]);
 assert.deepEqual([empty.cut,empty.parts[0].length],[true,64000]);
});

test('a message the Engine archived with no words left is a compacted one; one that kept its words, or a call, is not',()=>{
 assert.equal(compactedMessage({role:'user',content:'',compacted:1,active:0}),true);
 assert.equal(compactedMessage({role:'assistant',content:'  ',compacted:1,active:0}),true);
 assert.equal(compactedMessage({role:'user',content:'turn 1',compacted:1,active:0}),false);
 assert.equal(compactedMessage({role:'user',content:'',compacted:0,active:1}),false);
 assert.equal(compactedMessage({role:'assistant',content:'',compacted:1,tool_calls:[{id:'c'}]}),false);
 assert.equal(compactedMessage({role:'tool',content:'',compacted:1}),false);
});
