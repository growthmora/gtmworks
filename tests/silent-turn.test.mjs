import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// #4679: a Turn the Agent ended with nothing to say (a reaction alone), as each chat draws it from the Engine's session: no
// reply, the person's message answered, and whatever else the Turn did still there. The rule itself: tests/silent-reply.test.mjs.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {pageMessages}=await import('../lib/conversation-messages.ts');
const {drawn,unansweredMessageId}=await import('../lib/team-chat.ts');
const {teamFiles}=await import('../lib/team-chat-files.ts');
const {readAloudable}=await import('../lib/conversations.ts');

let row=0;
const at=()=>({id:++row,message_uid:`uid-${row}`,timestamp:1700000000+row});
const heart={display_metadata:{reactions:[{emoji:'❤️',author:'agent'}]}};
const reply=text=>({role:'assistant',content:text,finish_reason:'stop',...at()});
const step=(name,args={},said='')=>{ const id=`call-${row}`; return [
 {role:'assistant',content:said,finish_reason:'tool_calls',tool_calls:[{id,type:'function',function:{name,arguments:JSON.stringify(args)}}],...at()},
 {role:'tool',tool_call_id:id,tool_name:name,content:'{"success":true}',...at()}]; };
const react=said=>step('gtmworks_react',{emoji:'❤️'},said);
const chats={
 'a private Conversation':{person:(text,more={})=>({role:'user',content:text,...more,...at()}),
  read:session=>pageMessages(session,[],[],'Lead',{profile:'co-test',socket:true},true)},
 'a Team chat':{person:(text,more={})=>({role:'user',content:`Message from Mona: ${text}`,...more,...at()}),
  read:session=>drawn({messages:session,context:session,from:0,newest:true,names:new Map(),agentName:'Lead',agents:new Map(),waits:new Map(),files:teamFiles('co-test')})},
};
const told=shown=>shown.map(message=>[message.author,message.body]);

for(const [chat,{person,read}] of Object.entries(chats)) {
 test(`${chat}: a Turn that only reacted draws the reaction and no reply, and its message is answered`,()=>{
  for(const marker of ['NO_REPLY','[SILENT]','**no reply**']) {
   const shown=read([person('Thanks!',heart),...react(),reply(marker)]);
   assert.deepEqual(told(shown),[['person','Thanks!']],marker);
   assert.equal(shown[0].silent,true);
   assert.equal(shown[0].reaction.agent,'love');
  }
 });

 test(`${chat}: the marker written beside the call that reacted is drawn nowhere either`,()=>{
  assert.deepEqual(told(read([person('Thanks!',heart),...react('NO_REPLY'),reply('NO_REPLY')])),[['person','Thanks!']]);
  assert.ok(!JSON.stringify(read([person('Thanks!'),...react('NO_REPLY'),reply('Any time.')])).includes('NO_REPLY'));
 });

 test(`${chat}: looking the reaction's tool up first leaves no reply either`,()=>{
  const shown=read([person('Thanks!'),...step('tool_search',{query:'react'}),...step('tool_describe',{name:'gtmworks_react'}),...react(),reply('NO_REPLY')]);
  assert.deepEqual(told(shown),[['person','Thanks!']]); assert.equal(shown[0].silent,true);
 });

 test(`${chat}: the next Turn, a normal reply and a message with no reply yet are drawn as before`,()=>{
  const shown=read([person('Thanks!'),...react(),reply('NO_REPLY'),person('What is NO_REPLY?'),reply('NO_REPLY is what I send when I only react.'),person('And now?')]);
  assert.deepEqual(told(shown),[['person','Thanks!'],['person','What is NO_REPLY?'],['agent','NO_REPLY is what I send when I only react.'],['person','And now?']]);
  assert.deepEqual(shown.map(message=>!!message.silent),[true,false,false,false]);
 });

 test(`${chat}: a marker that closes a real answer is dropped and the answer stays`,()=>{
  const shown=read([person('Is it live?'),...react(),reply('Yes, since noon.\n\nNO_REPLY')]);
  assert.deepEqual(told(shown),[['person','Is it live?'],['agent','Yes, since noon.']]);
  assert.equal(shown[0].silent,undefined);
  assert.equal(readAloudable(shown[1])||chat==='a Team chat',true);
 });

 test(`${chat}: work a silent Turn did besides reacting is still drawn, with no words and nothing to read aloud`,()=>{
  const shown=read([person('Thanks, close it'),...step('kanban_complete',{task_id:'t_1'}),...react(),reply('NO_REPLY')]);
  assert.deepEqual(told(shown),[['person','Thanks, close it'],['agent','']]);
  assert.deepEqual(shown[1].steps.list.map(each=>each.tool),['kanban_complete','gtmworks_react']);
  assert.equal(shown[1].cut,undefined); assert.equal(shown[1].stopped,undefined);
  assert.equal(readAloudable(shown[1]),false);
 });
}

test('a Turn that ended with no words and no marker is still one that was cut or left with no reply',()=>{
 const {person,read}=chats['a private Conversation'];
 const cut=read([person('Look'),...step('skills_list')]);
 assert.equal(cut.at(-1).cut,true);
 assert.equal(read([person('Look')])[0].silent,undefined);
});

test('a Team chat message answered with a reaction is not one left unanswered by its Run',()=>{
 const {person,read}=chats['a Team chat']; const mark={platform_message_id:'bot:0123456789abcdef0123456789abcdef',...heart};
 const session=[person('Thanks!',mark),...react(),reply('NO_REPLY')];
 assert.equal(unansweredMessageId(session,read(session),'0123456789abcdef0123456789abcdef'),null);
 assert.equal(unansweredMessageId(session.slice(0,1),read(session.slice(0,1)),'0123456789abcdef0123456789abcdef'),read(session)[0].id,'with nothing after it, it is');
});
