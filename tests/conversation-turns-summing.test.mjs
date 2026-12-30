import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurns, sendTurn, stopTurn, turnEvents } from '../lib/engine/turns.mjs';
import { turnLines } from '../lib/conversation-live.mjs';
import { foldedLines } from '../lib/live-steps.mjs';
import { connection, until, ended, liveOf, fake, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The Engine sums up a long Conversation before it answers (#5481), which can take minutes: the page is told, a page opened
// or reloaded meanwhile reads it too, and it ends with the Engine's next line, the Turn's first progress or its end.

onTheFakeEngine();

const summed=conversation=>turnEvents(conversation,0).filter(event=>event.kind==='summing').map(event=>event.on);
/** A Turn that waits before its reply, its session being summed up. */
async function summing(reply) {
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:`go\nDELAY 1\nREPLY ${reply}`});
 const {live}=liveOf(session);
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='turn'),'the Turn');
 fake.settings.chat.compact(live);
 await until(()=>summed(conversation).length===1,'the summary told');
 return {conversation,live};
}
/** What a page that opens now is told first, up to the summary or the Turn's next words. */
async function opened(conversation) {
 const page=new AbortController(); const heard=[];
 for await(const line of turnLines(conversation,page.signal)) { heard.push(line); if('summing' in line||'delta' in line||'end' in line) break; }
 page.abort();
 return heard.at(-1);
}

test('a page is told while the Engine sums up, one opened in the middle too, until the Engine says it goes on',async()=>{
 const {conversation,live}=await summing('after the summary');
 // Told again, it is still the one summary.
 fake.settings.chat.compact(live);
 for(const reload of [1,2]) assert.equal((await opened(conversation)).summing,true,`read ${reload}`);
 assert.deepEqual(summed(conversation),[true]);
 fake.settings.chat.compact(live,false);
 await until(()=>summed(conversation).length===2,'the summary\'s end');
 assert.deepEqual(summed(conversation),[true,false]);
 fake.settings.chat.release(live); await ended(conversation);
 assert.deepEqual(summed(conversation),[true,false],'nothing more is told of it');
});

test('the reply\'s first word ends it when the Engine said nothing before',async()=>{
 const {conversation,live}=await summing('words end it');
 fake.settings.chat.release(live); await ended(conversation);
 const kinds=turnEvents(conversation,0).filter(event=>event.kind==='summing'||event.kind==='delta').map(event=>event.kind==='summing'?`summing ${event.on}`:'delta');
 assert.deepEqual(kinds.slice(0,3),['summing true','summing false','delta']);
});

test('a Turn that ends while the Engine sums up leaves none to the next',async()=>{
 const {conversation,live}=await summing('never read');
 await stopTurn({conversation}); fake.settings.chat.release(live); await ended(conversation);
 assert.deepEqual(summed(conversation),[true,false]);
 await sendTurn({conversation,text:'REPLY the next'}); await ended(conversation,2);
 assert.deepEqual(summed(conversation).slice(-1),[false]);
});

test('the lines of a reader who came late end the summary where the Turn went on',()=>{
 const view={run:'t1',steps:[],now:null};
 assert.deepEqual(foldedLines([view,{summing:true}]),[view,{summing:true}]);
 assert.deepEqual(foldedLines([view,{summing:true},{summing:false}]),[view]);
 assert.deepEqual(foldedLines([view,{summing:true},{delta:'Hi'}]),[view,{delta:'Hi'}]);
});
