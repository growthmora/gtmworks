import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whileAllowed } from '../lib/team-chat-live.mjs';

// #2691: a Member removed from the Company, or an Agent no longer shown to them, stops reading a Team chat's live stream
// that was open when they went: the checks that admitted the reader are asked again while the stream stays open.
async function* lines(values,closed) { try { for(const value of values) { await new Promise(resolve=>setTimeout(resolve,20)); yield value; } } finally { closed.done=true; } }
const read=async iterable=>{ const out=[]; for await(const value of iterable) out.push(value); return out; };

test('a reader whose access is refused on the next check is let go, and the stream it read is closed',async()=>{
 const closed={done:false}; let asked=0; let at=0;
 // The clock moves by hand, 20 ms a line, so the check falls due on a line however slowly the timers run.
 const out=await read(whileAllowed(lines([1,2,3,4,5,6],closed),async()=>{ asked++; return asked<2; },{every:30,now:()=>{ at+=20; return at; }}));
 assert.equal(asked,2);
 assert.equal(closed.done,true,'the source was closed with the reader');
 assert.deepEqual(out,[1,2,3],'it read until the second check refused');
});

test('a reader still allowed reads every line, and a check is asked only when it is due',async()=>{
 const closed={done:false}; let asked=0;
 const out=await read(whileAllowed(lines([1,2,3],closed),async()=>{ asked++; return true; },{every:60_000}));
 assert.deepEqual(out,[1,2,3]);
 assert.equal(asked,0,'none was due');
});

test('a check that cannot answer keeps the reader',async()=>{
 const closed={done:false};
 const out=await read(whileAllowed(lines([1,2,3],closed),async()=>{ throw new Error('the database did not answer'); },{every:0}));
 assert.deepEqual(out,[1,2,3]);
});

test('the check is asked before the first line of each Turn after the first, and a refusal lets the stream go before it is closed',async()=>{
 const closed={done:false}; let asked=0; let refused=0;
 // Two Turns: the first ends with an `end` line, the second begins with its own lines.
 const out=await read(whileAllowed(lines([{run:1},{end:'ended'},{run:2},{end:'ended'}],closed),async()=>{ asked++; return false; },{every:60_000,refused:()=>{ refused++; }}));
 assert.deepEqual(out,[{run:1},{end:'ended'}],'the second Turn was not read by a reader who may no longer');
 assert.equal(asked,1);
 assert.equal(refused,1,'the stream was told before it was closed');
 assert.equal(closed.done,true);
});
