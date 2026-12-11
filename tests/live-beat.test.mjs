import test from 'node:test';
import assert from 'node:assert/strict';
import { beatEvery, withBeat } from '../lib/live-beat.mjs';

// #2512: the Conversation's live read writes a beat while its Turn is silent, so the gateway's 60 s read timeout never cuts it.
const later=ms=>new Promise(resolve=>setTimeout(resolve,ms));

test('the beat comes well under the gateway\'s 60 s of silence', () => {
 assert.ok(beatEvery>0&&beatEvery<=30_000,"under half the gateway's 60 s");
});

test('a silent source is beaten until its next value, which is still the source\'s next', async () => {
 let release=()=>{};
 const gate=new Promise(resolve=>{ release=resolve; });
 let asked=0;
 async function* source() { asked++; await gate; yield 'view'; yield 'end'; }
 const read=withBeat(source(),20)[Symbol.asyncIterator]();
 assert.deepEqual(await read.next(),{done:false,value:{beat:true}});
 assert.deepEqual(await read.next(),{done:false,value:{beat:true}});
 release();
 assert.deepEqual(await read.next(),{done:false,value:'view'});
 assert.deepEqual(await read.next(),{done:false,value:'end'});
 assert.equal((await read.next()).done,true);
 assert.equal(asked,1,'the source was started once, not again after each beat');
});

test('a source that is never silent for a beat\'s length is passed on as it is', async () => {
 async function* source() { yield 1; await later(5); yield 2; }
 const seen=[]; for await (const value of withBeat(source(),200)) seen.push(value);
 assert.deepEqual(seen,[1,2]);
});

test('a source that fails fails the read, and a read let go lets the source go', async () => {
 async function* broken() { await later(5); throw new Error('cut'); }
 await assert.rejects(withBeat(broken(),200)[Symbol.asyncIterator]().next(),/cut/);
 let closed=false;
 async function* open() { try { yield 1; await later(10_000); } finally { closed=true; } }
 const read=withBeat(open(),200)[Symbol.asyncIterator]();
 await read.next();
 await read.return();
 assert.equal(closed,true);
});
