import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { fakeHermes } from './fake-hermes.mjs';
import { readSessionMessages } from '../lib/engine/sessions.mjs';
import { replyOfTurn } from '../lib/outside-assistant-reply.mjs';

// #3534: a Conversation whose Agent ran sub-agents is drawn from its own session's whole history, not only its last reply.
// The page's read (readSessionMessages, then pageMessages as lib/conversation-messages.ts draws it) is joined by the
// Conversation store's rules (app/conversation/store-rows.ts: the newest page, the page before, the newest again on a
// refresh), and the reply wait_for_reply answers is picked from a 20-row read (replyOfTurn). A sub-agent's session that
// appears, or whose mark comes back, between those reads never takes any of them: the issue's store and reply controls.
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
const {joinNewest,joinOlder}=await import('../app/conversation/store-rows.ts');

const profile='co-history';
const connection=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile,key:fake.settings.key});
// A session's rows: a person's question and the Agent's answer in turn, each row with its own id and time, the words naming
// the session, so a row of another session is told by its words.
const rowsOf=(name,count,from)=>Array.from({length:count},(_,at)=>({id:from+at,role:at%2===0?'user':'assistant',content:`${name}-${at}`,timestamp:from+at}));
const words=(name,count)=>Array.from({length:count},(_,at)=>`${name}-${at}`);
// A sub-agent's session under the parent, with no rows, and its _delegate_from mark lost or kept.
const sibling=(parent,marked)=>({profile,source:'subagent',parent_session_id:parent,started_at:9,messages:[],...(marked?{delegate_from:parent}:{})});

/** One page as the Conversation's read answers it (lib/conversation-messages.ts conversationMessagesPage). */
async function pageAt(fake,session,offset,limit=50) {
 const read=await readSessionMessages(connection(fake),session,{offset,limit});
 assert.equal(read.state,'found',`the page at ${offset} is read`);
 if(read.state!=='found') throw new Error('unread');
 return {messages:pageMessages(read.messages,read.prefix,read.suffix,'Lead',{profile},offset===0),nextOffset:offset+read.messages.length,hasMore:read.more&&read.messages.length>0};
}
const bodies=page=>page.messages.map(message=>message.body);

/** Parent → its continuation (the session a resume lands on) holding `continuation` rows; the parent holds `parent`. */
function lineage(fake,name,parent,continuation) {
 fake.settings.sessions.set(`${name}-p`,{profile,started_at:1,messages:rowsOf(`${name}-parent`,parent,1)});
 fake.settings.sessions.set(`${name}-k`,{profile,source:'api_server',parent_session_id:`${name}-p`,started_at:2,messages:rowsOf(`${name}-cont`,continuation,10000)});
 return `${name}-p`;
}

test('an empty unmarked sub-agent added between the reads leaves the joined history, its refresh and the reply the continuation\'s (#3534)',async()=>{
 const fake=await fakeHermes();
 try {
  const session=lineage(fake,'between',48,98);
  let page=joinNewest(null,await pageAt(fake,session,0),false,false);
  assert.notEqual(page,'wait');
  fake.settings.sessions.set('between-late',sibling(session,false));
  page=joinOlder(/** @type {any} */(page),await pageAt(fake,session,50)).page;
  assert.deepEqual(bodies(page),words('between-cont',98),'the join holds the continuation\'s 98 rows in order');
  assert.equal(page.hasMore,false);
  const refreshed=joinNewest(page,await pageAt(fake,session,0),false,false);
  assert.notEqual(refreshed,'wait');
  assert.deepEqual(bodies(/** @type {any} */(refreshed)),words('between-cont',98),'the refresh keeps every row');
  assert.equal(/** @type {any} */(refreshed).hasMore,false,'and no older history is said to be left');
  // The reply wait_for_reply answers, from a 20-row read: the newest, and the one bound to the last person's row.
  const twenty=await pageAt(fake,session,0,20);
  const last=twenty.messages.findLast(message=>message.author==='person');
  assert.deepEqual(replyOfTurn(twenty.messages).turn.map(message=>message.body),['between-cont-97']);
  const bound=replyOfTurn(twenty.messages,{run:'none',row:last.row});
  assert.equal(bound.unbound,undefined);
  assert.deepEqual(bound.turn.map(message=>message.body),['between-cont-97']);
 } finally { await fake.close(); }
});

test('a sub-agent\'s mark that comes back before the refresh leaves the whole history the continuation\'s, whatever the parent holds (#3534)',async()=>{
 for(const parent of [50,52,98,100,150]) {
  const fake=await fakeHermes();
  try {
   const session=lineage(fake,`late${parent}`,parent,100);
   let page=/** @type {any} */(joinNewest(null,await pageAt(fake,session,0),false,false));
   const late=sibling(session,false);
   fake.settings.sessions.set(`late${parent}-late`,late);
   page=joinOlder(page,await pageAt(fake,session,50)).page;
   late.delegate_from=session;
   page=/** @type {any} */(joinNewest(page,await pageAt(fake,session,0),false,false));
   // A person scrolls back until the page says no older history is left.
   for(let reads=0;page.hasMore&&reads<3;reads++) page=joinOlder(page,await pageAt(fake,session,page.nextOffset)).page;
   assert.deepEqual(bodies(page),words(`late${parent}-cont`,100),`a ${parent}-row parent: the 100 continuation rows in order`);
   assert.equal(page.hasMore,false,`a ${parent}-row parent: no history left behind`);
   const twenty=await pageAt(fake,session,0,20);
   assert.deepEqual(replyOfTurn(twenty.messages).turn.map(message=>message.body),[`late${parent}-cont-99`]);
  } finally { await fake.close(); }
 }
});
