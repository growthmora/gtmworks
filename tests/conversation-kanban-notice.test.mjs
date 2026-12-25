import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { kanbanTold, kanbanWake } from './fake-hermes.mjs';

// #2882: the Engine's Kanban notifier writes its own message into the Conversation a Task was made from and wakes the Agent
// to answer it. The session's read draws that message as the Engine's line naming the Task and what happened to it, never
// as the person's words, so the Agent's answer under it has its cause on the screen.
// The session reader imports its neighbours without `.ts`, as Next resolves them, and `server-only` is Next's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {pageMessages}=await import('../lib/conversation-messages.ts');

const read=session=>pageMessages(session,[],[],'Lead',{profile:'co-test',socket:true},true);
let row=0;
const at=()=>({id:++row,timestamp:1700000000+row});
const person=text=>({role:'user',content:text,display_kind:'internal_notification',...at()});
const reply=text=>({role:'assistant',content:text,finish_reason:'stop',...at()});
const task={id:'t_45be8db8',title:'Facebook post: the Excel course certificate',assignee:'ads'};
const notice=(kind,summary)=>({role:'user',content:kanbanWake(task,kind,summary),display_kind:'internal_notification',...at()});
const drawn=shown=>shown.map(message=>({author:message.author,kind:message.kind??null,body:message.body,...(message.notice?{notice:message.notice}:{})}));

test('the Engine\'s Kanban notice is drawn as its line, naming the Task and what happened to it, over the Agent\'s answer', () => {
 const shown=read([person('Make a Task for the post'),reply('Ads has it.'),notice('crashed'),reply('The card is being retried, nothing is needed.')]);
 assert.deepEqual(drawn(shown),[
  {author:'person',kind:null,body:'Make a Task for the post'},
  {author:'agent',kind:null,body:'Ads has it.'},
  {author:'engine',kind:'notice',body:task.title,notice:{task:task.id,title:task.title,state:'crashed'}},
  {author:'agent',kind:null,body:'The card is being retried, nothing is needed.'},
 ]);
 // The answer is a turn of its own, the notice's, never the person's earlier one.
 assert.notEqual(shown[3].turn,shown[1].turn);
 assert.equal(shown[2].turn,shown[3].turn);
 // None of the Engine's own words are drawn as the person's.
 assert.ok(!shown.some(message=>message.author==='person'&&message.body.includes('[kanban]')));
});

test('a Task done with its result, and one blocked, each say so', () => {
 assert.equal(read([notice('completed','Three posts drafted.'),reply('Noted.')])[0].notice?.state,'completed');
 assert.equal(read([notice('blocked'),reply('It waits on you.')])[0].notice?.state,'blocked');
});

test('news that the Engine gave up on a Task is one line that says so, whatever retry its words promise (#5018)', () => {
 const lines=read([notice('gaveUp'),reply('It stopped.')]).filter(message=>message.kind==='notice');
 assert.deepEqual(lines.map(line=>line.notice),[{task:task.id,title:task.title,state:'gaveUp'}]);
 assert.ok(!JSON.stringify(lines).includes('retry'));
});

test('a message the socket forwarded behind the Engine\'s own Turn is the person\'s, with its row and no Run of its own', () => {
 const sent={role:'user',content:'Is the file updated yet?',display_kind:'internal_notification',display_metadata:{submission_id:'desktop-forward-0c3cbfeaa1c04bb6941fd9bb166c7359'},...at()};
 const run={role:'user',content:'Plan the week',display_kind:'internal_notification',display_metadata:{submission_id:'run_92766fb2dab34d868231e0176826bfdf'},...at()};
 const [forwarded,,ran]=read([sent,reply('Not yet.'),run,reply('Planned.')]);
 assert.equal(forwarded.run,undefined);
 assert.equal(forwarded.row,sent.id);
 assert.equal(ran.run,'run_92766fb2dab34d868231e0176826bfdf');
});

test('a private Conversation\'s news of its Tasks is a line for each, with the title the Agent made it with, never the person\'s words (#4787)', () => {
 const call=(id,title)=>({role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id:`c_${id}`,type:'function',function:{name:'kanban_create',arguments:JSON.stringify({title,assignee:'Designer'})}}],...at()});
 const made=id=>({role:'tool',tool_call_id:`c_${id}`,content:`{"ok": true, "task_id": "${id}", "status": "ready"}`,...at()});
 const both=[kanbanTold({id:'t_1',title:'لوجو الكورس',assignee:'ag-1'},'completed','The logo is blue'),kanbanTold({id:'t_2',title:'Post',assignee:'ag-2'},'blocked','Which day?'),kanbanTold({id:'t_9',title:'',assignee:'ag-2'},'crashed')].join('\n');
 const shown=read([person('Ask both'),call('t_1','لوجو الكورس'),made('t_1'),call('t_2','Post'),made('t_2'),reply('Asked.'),{role:'user',content:both,...at()},reply('The logo is blue.')]);
 const lines=shown.filter(message=>message.kind==='notice');
 assert.deepEqual(lines.map(line=>line.notice),[{task:'t_1',title:'لوجو الكورس',state:'completed'},{task:'t_2',title:'Post',state:'blocked'},{task:'t_9',title:'',state:'crashed'}]);
 assert.equal(new Set(shown.map(message=>message.id)).size,shown.length,'each line is drawn under an id of its own');
 assert.equal(shown.filter(message=>message.author==='person').length,1);
 assert.equal(shown.at(-1).body,'The logo is blue.');
});
