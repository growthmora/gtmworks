import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// A private Conversation's Turns the Engine begins by itself: a goal's next, a loop's run, and the Turn for a background
// process that ended. The row that begins each is a `user` row of the Engine's instructions, which the thread draws as one
// short line of the Engine's, never as the person's message.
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

let row=0;
const at=()=>({id:++row,message_uid:`uid-${row}`,timestamp:1700000000+row});
// As the pinned Engine stores them in a private Conversation: a goal's and a loop's carry no kind.
const person=text=>({role:'user',content:text,display_metadata:{presentation:'user'},...at()});
const reply=text=>({role:'assistant',content:text,finish_reason:'stop',...at()});
const goal=()=>person('[Continuing toward your standing goal]\nGoal: write the launch notes\n\nContinue working toward this goal.');
const loop=()=>person('[/loop wakeup #2, every 30s]\nRecurring task: check the inbox\n\nThis is an automatic wake.');
const process_=()=>({role:'user',display_kind:'process_complete',display_metadata:JSON.stringify({display_text:'Background Process Finished: npm run build'}),content:'[IMPORTANT: Background process proc_1 completed normally (exit code 0).\nCommand: npm run build\nOutput:\nbuilt\n]',...at()});
const watched=()=>({role:'user',display_kind:'internal_notification',display_metadata:{presentation:'notice'},content:'[IMPORTANT: Background process proc_1 matched watch pattern "ready".]',...at()});
const read=session=>pageMessages(session,[],[],'Lead',{profile:'co-test',socket:true},true);
const drawn=shown=>shown.map(message=>[message.author,message.kind??'',message.body]);

test('a goal\'s next Turns and a loop\'s runs are one line of the Engine\'s each, their replies under them',()=>{
 const shown=read([person('write the launch notes'),reply('One.'),goal(),reply('Two.'),loop(),reply('Three.')]);
 assert.deepEqual(drawn(shown),[['person','','write the launch notes'],['agent','','One.'],['engine','goalTurn',''],['agent','','Two.'],['engine','loopTurn',''],['agent','','Three.']]);
 assert.equal(shown[4].loopRun,2);
 assert.equal(new Set(shown.map(message=>message.turn)).size,3);
});

test('a Turn a Resume began, whose row is hidden, keeps the reply before it',()=>{
 const shown=read([person('write the launch notes'),reply('One.'),{...goal(),display_kind:'hidden'},reply('Two.')]);
 assert.deepEqual(drawn(shown),[['person','','write the launch notes'],['agent','','One.'],['engine','goalTurn',''],['agent','','Two.']]);
});

test('a background process\'s end is the Engine\'s line, by the title it gave, and a person\'s own words stay theirs',()=>{
 const shown=read([person('build it'),reply('Started.'),process_(),reply('Built.'),watched(),reply('Ready.')]);
 assert.deepEqual(drawn(shown),[['person','','build it'],['agent','','Started.'],['engine','processTurn','Background Process Finished: npm run build'],['agent','','Built.'],['engine','processTurn',''],['agent','','Ready.']]);
 // A person's message that reached the Engine from another of its processes is stored as its own event too, saying nothing of
 // who wrote it or that it is a person's.
 for(const display_metadata of [{presentation:'user'},{submission_id:'desktop-forward-1'},undefined]) {
  const called=read([{role:'user',display_kind:'internal_notification',display_metadata,content:'Plan the week',...at()},reply('Planned.')]);
  assert.deepEqual(drawn(called),[['person','','Plan the week'],['agent','','Planned.']]);
 }
});
