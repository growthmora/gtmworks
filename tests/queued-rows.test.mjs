import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { fakeHermes } from './fake-hermes.mjs';
import { withWorkCopies } from '../lib/team-chat-words.mjs';
import { findSessionMessage, readSessionMessages } from '../lib/engine/sessions.mjs';

// #5168: the Engine writes a message it queues into the session at once, in front of the running Turn's later rows, marked
// `_queued_prompt`, and writes it again at the end when its own Turn begins (docs/engine-probes/conversation-socket.md
// 24.7 to 24.10). Until then it is a waiting message: it stands after the Turn it waits for, whose Steps stay whole.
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

const profile='co-queued';
let made=0;
const at=()=>({id:++made,message_uid:`uid-${made}`,timestamp:1_700_000_000+made});
const person=(content,more={})=>({role:'user',content,...at(),...more});
const waits=content=>person(content,{display_metadata:{_queued_prompt:true,presentation:'user'}});
const steer=content=>person(content,{display_kind:'steer'});
const step=id=>[{role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id,type:'function',function:{name:'skills_list',arguments:'{}'}}],...at()},
 {role:'tool',tool_call_id:id,tool_name:'skills_list',content:'{"success": true}',...at()}];
const reply=content=>({role:'assistant',content,finish_reason:'stop',...at()});
/** The thread's pages of a session, from the newest back, each read as the page reads it. */
async function pages(messages,limit=50) {
 const fake=await fakeHermes();
 try {
  fake.settings.sessions.set('queued',{profile,messages});
  const connection={address:fake.address,managementAddress:fake.managementAddress,profile,key:fake.settings.key};
  const read=[];
  for(let offset=0;;) {
   const page=await readSessionMessages(connection,'queued',{offset,limit});
   assert.equal(page.state,'found');
   read.push(pageMessages(page.messages,page.prefix,page.suffix,'Lead',{profile},offset===0));
   offset+=page.rows;
   if(!page.more) break;
  }
  return {read,newest:await findSessionMessage(connection,'queued',message=>message.role==='user')};
 } finally { await fake.close(); }
}
const said=page=>page.map(message=>[message.author,message.body,message.steps?.list.length??0,...(message.queued?['queued']:[])]);

test('a marked row between two Steps of the running Turn is drawn once, after that Turn, whose Steps stay one Turn\'s',async()=>{
 const session=[person('Plan the week'),...step('a'),waits('And the budget'),...step('b')];
 const {read:[page]}=await pages(session);
 // The Turn still runs, so what it made is drawn as the Turn at the session's end is, and the message waits under it.
 assert.deepEqual(said(page),[['person','Plan the week',0],['agent','',2],['person','And the budget',0,'queued']]);
 assert.notEqual(page[2].turn,page[0].turn,'it is no message of the running Turn');
 const {read:[ended]}=await pages([...session,reply('Planned.')]);
 assert.deepEqual(said(ended),[['person','Plan the week',0],['agent','Planned.',2],['person','And the budget',0,'queued']]);
});

test('a marked row stays after the running Turn past a steer that landed in it, and is no row to run again from',async()=>{
 const {read:[page]}=await pages([person('Plan the week'),waits('And the budget'),...step('a'),steer('In Arabic'),reply('Planned.')]);
 assert.deepEqual(said(page),[['person','Plan the week',0],['agent','',1],['person','In Arabic',0],['agent','Planned.',0],['person','And the budget',0,'queued']]);
 // The Engine writes it again when its Turn begins, and a cut at this row would drop the reply written after it.
 assert.equal(page.at(-1).row,undefined);
});

test('the row its own Turn writes is an ordinary message, and one a Stop left marked keeps its place and waits no more',async()=>{
 const {read:[begun]}=await pages([person('Plan the week'),...step('a'),reply('Planned.'),person('And the budget'),reply('Budgeted.')]);
 assert.ok(begun.every(message=>!message.queued));
 const {read:[left]}=await pages([person('Plan the week'),waits('And the budget'),...step('a'),reply('Planned.'),person('Never mind'),reply('Fine.')]);
 assert.deepEqual(said(left),[['person','Plan the week',0],['agent','Planned.',1],['person','And the budget',0],['person','Never mind',0],['agent','Fine.',0]]);
 // Stopped, with nothing sent since: a Turn that begins now is not the one it waited for.
 const {read:[stopped]}=await pages([person('Plan the week'),waits('And the budget'),{...reply(''),display_kind:'failed_turn'}]);
 assert.ok(stopped.some(message=>message.body==='And the budget')); assert.ok(stopped.every(message=>!message.queued));
});

test('wherever the pages of a session part, the waiting message is on one of them, once, and no other row is lost',async()=>{
 const session=[person('Hello'),reply('Hi.'),person('Plan the week'),waits('And the budget'),...step('a'),steer('In Arabic'),...step('b'),reply('Planned.')];
 for(let limit=2;limit<=session.length;limit++) {
  const {read}=await pages(session,limit);
  const thread=read.toReversed().flat();
  assert.deepEqual(said(thread),[['person','Hello',0],['agent','Hi.',0],['person','Plan the week',0],['agent','',1],['person','In Arabic',0],['agent','Planned.',1],['person','And the budget',0,'queued']],`${limit} rows a page`);
 }
});

test('a question the running Turn asks stays open while a message waits behind it',async()=>{
 const asked={role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id:'q',type:'function',function:{name:'clarify',arguments:JSON.stringify({question:'Which one?',choices:['A','B']})}}],...at()};
 const alone=[person('Plan the week'),asked];
 const state=async session=>(await pages(session)).read[0].find(message=>message.kind==='asked')?.cards[0].card.state;
 assert.equal(await state([alone[0],waits('And the budget'),asked]),await state(alone));
 assert.notEqual(await state([...alone,person('Never mind')]),await state(alone));
});

// The Engine names the images of a message that waits nowhere in its row: they are known by the copies the send made in the
// Agent's work folder, whose block is the Agent's to read. Several that wait are one row, each with what it carried.
test('a waiting message is drawn with the names of its files and without the block of their copies',async()=>{
 const copy=name=>`/work/ag-${'a'.repeat(32)}/attachments/${name}`;
 const drawn=async content=>(await pages([person('Plan the week'),waits(content),...step('a')])).read[0].at(-1);
 const image=await drawn(withWorkCopies('Use this',[copy('shot.png')]));
 assert.deepEqual([image.body,image.files.map(each=>each.name)],['Use this',['shot.png']]);
 const alone=await drawn(withWorkCopies('What do you see in this image?',[copy('shot.png')]));
 assert.deepEqual([alone.body,alone.files.map(each=>each.name)],['',['shot.png']]);
 const head=`@file:/opt/data/profiles/${profile}/attachments/plan.csv`;
 const both=await drawn(withWorkCopies(`${head}\n\nRead both`,[copy('plan.csv'),copy('shot.png')]));
 assert.deepEqual([both.body,both.files.map(each=>each.name).toSorted()],['Read both',['plan.csv','shot.png']]);
 const joined=await drawn(`${withWorkCopies(`${head}\n\nRead it`,[copy('plan.csv')])}\n\nAnd this`);
 assert.deepEqual([joined.body,joined.files.map(each=>each.name)],['Read it\n\nAnd this',['plan.csv']]);
});
