import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newLive } from '../app/conversation/live-store.ts';

// #1511: a send made before the transcript arrived is counted, and keeps the name of the Turn it started, so the
// transcript follows that Turn by its name once drawn; a send that named none leaves no name behind.
test('an early send is counted with the Turn it started, and the last one names it', () => {
 const store=newLive(); let told=0;
 store.subscribe(()=>{ told++; });
 assert.deepEqual([store.early(),store.earlyTurn()],[0,null]);
 store.earlier('t-first');
 assert.deepEqual([store.early(),store.earlyTurn()],[1,'t-first']);
 store.earlier('t-second');
 assert.deepEqual([store.early(),store.earlyTurn()],[2,'t-second']);
 store.earlier();
 assert.deepEqual([store.early(),store.earlyTurn()],[3,null]);
 assert.equal(told,3);
});
