import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holdEnd, holdFeed, isSilence, newHold, spokenReply } from '../lib/silent-reply.mjs';

// #4679: the Engine's rule for a reply that says it has nothing to say (gateway/response_filters.py), as gtmworks reads a
// stored row and streams a live one.

test('a whole reply that is a marker is silence, however it is dressed',()=>{
 for(const text of ['NO_REPLY','no_reply','[SILENT]','[ silent ]','SILENT','No reply','NO\nREPLY','**NO_REPLY**','"NO_REPLY."','\n NO_REPLY \n','NO_REPLY\u200b','[静默]','沉默']) {
  assert.equal(isSilence(text),true,JSON.stringify(text));
  assert.equal(spokenReply(text),'',JSON.stringify(text));
 }
});

test('a marker inside a sentence, a text past 64 characters, and no words at all are not silence',()=>{
 for(const text of ['I answered NO_REPLY to it','NO_REPLY because you only said thanks','No reply came from the vendor','',' ','NO','…',`NO_REPLY${'!'.repeat(60)}`]) {
  assert.equal(isSilence(text),false,JSON.stringify(text));
  assert.equal(spokenReply(text),text,JSON.stringify(text));
 }
 assert.equal(isSilence(`NO_REPLY${'!'.repeat(56)}`),true,'64 letters');
});

test('a marker that closes a real answer on its own line is dropped, and nowhere else',()=>{
 assert.equal(spokenReply('Done, the page is live.\n\nNO_REPLY\n'),'Done, the page is live.');
 assert.equal(spokenReply('Done, the page is live. NO_REPLY'),'Done, the page is live. NO_REPLY');
 assert.equal(spokenReply('NO_REPLY\nis what I send when I only react.'),'NO_REPLY\nis what I send when I only react.');
});

/** @param {string[]} deltas */
const streamed=deltas=>{ const hold=newHold(); const told=deltas.map(delta=>holdFeed(hold,delta)); return {told,rest:holdEnd(hold)}; };

// #5069: the Engine tells an Agent to end a loop's last reply with this line, which stops the loop (hermes_cli/loops.py).
test('the line that ends a loop is no word of the reply, stored or live',()=>{
 assert.equal(spokenReply('The page is up.\n\nLOOP_COMPLETE'),'The page is up.');
 assert.equal(spokenReply('Say LOOP_COMPLETE to end it.'),'Say LOOP_COMPLETE to end it.');
 const live=streamed(['The page is up.\n','\nLOOP_','COMPLETE']); assert.equal((live.told.join('')+live.rest).trim(),'The page is up.');
});

test('a live reply is held while it could still be a marker, and told whole once it cannot',()=>{
 assert.deepEqual(streamed(['NO','_RE','PLY']),{told:['','',''],rest:''});
 assert.deepEqual(streamed(['**','NO_REPLY','**']),{told:['','',''],rest:''});
 assert.deepEqual(streamed(['No',' problem',', done.']),{told:['','No problem',', done.'],rest:''});
 assert.deepEqual(streamed(['No']),{told:[''],rest:'No'},'a held line that never became one arrives in full');
 assert.deepEqual(streamed(['Here ','it ','is.']),{told:['Here ','it ','is.'],rest:''},'a normal reply streams unchanged');
});

test('the closing line of a live reply is held alone, and dropped when it is a marker',()=>{
 assert.deepEqual(streamed(['Done.','\n\n','NO_','REPLY','\n']),{told:['Done.','\n\n','','',''],rest:''});
 assert.deepEqual(streamed(['Done.\nNO_REPLY']),{told:['Done.'],rest:''});
 assert.deepEqual(streamed(['Done.\n','- ','one\n','No',' more']),{told:['Done.\n','','- one\n','','No more'],rest:''});
 const long=['The first line.\n',...Array.from({length:200},(_,n)=>`Line ${n}. `),'\nNO_REPLY'];
 const {told,rest}=streamed(long);
 assert.equal(told.join('')+rest,long.slice(0,-1).join(''));
});

test('whatever the pieces, a live reply tells what its stored row says',()=>{
 for(const text of ['NO_REPLY','Done.\n\nNO_REPLY','No\nREPLY','No.\nReply later.','S','[Silent] is a word','a\n[SILENT]\nb','**\n\n','Yes.\n\n**','Hi\n NO_REPLY']) for(let size=1;size<=text.length;size++) {
  const {told,rest}=streamed(text.match(new RegExp(`[\\s\\S]{1,${size}}`,'g'))??[]);
  assert.equal((told.join('')+rest).trimEnd(),spokenReply(text).trimEnd(),`${JSON.stringify(text)} by ${size}`);
 }
});
