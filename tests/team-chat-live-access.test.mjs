import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whileAllowed } from '../lib/team-chat-live.mjs';

// #2691: a Member removed from the Company, or an Agent no longer shown to them, stops reading a Team chat's live stream
// that was open when they went: the checks that admitted the reader are asked again while the stream stays open.
async function* lines(values,closed) { try { for(const value of values) { await new Promise(resolve=>setTimeout(resolve,20)); yield value; } } finally { closed.done=true; } }
const read=async iterable=>{ const out=[]; for await(const value of iterable) out.push(value); return out; };

test('a reader whose access is refused on the next check is let go, and the stream it read is closed',async()=>{
 const closed={done:false}; let asked=0;
 const out=await read(whileAllowed(lines([1,2,3,4,5,6],closed),async()=>{ asked++; return asked<2; },30));
 assert.deepEqual(out,[1,2,3],'it read until the second check refused');
 assert.equal(asked,2);
 assert.equal(closed.done,true,'the source was closed with the reader');
});

test('a reader still allowed reads every line, and a check is asked only when it is due',async()=>{
 const closed={done:false}; let asked=0;
 const out=await read(whileAllowed(lines([1,2,3],closed),async()=>{ asked++; return true; },60_000));
 assert.deepEqual(out,[1,2,3]);
 assert.equal(asked,0,'none was due');
});

test('a check that cannot answer keeps the reader',async()=>{
 const closed={done:false};
 const out=await read(whileAllowed(lines([1,2,3],closed),async()=>{ throw new Error('the database did not answer'); },0));
 assert.deepEqual(out,[1,2,3]);
});
