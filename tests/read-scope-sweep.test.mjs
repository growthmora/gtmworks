import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

// #3216: the Engine answers a Settings read leaves for the other reads of its page are let go once past `landedFor`, each at
// its own time, even when no read asks their routes again, and the sweep keeps an answer that replaced an expired one.
test('each answer is let go at its own landedFor once reads stop, and a newer answer of the same route stays',async()=>{
 mock.timers.enable({apis:['setTimeout','Date'],now:1_000_000});
 try {
  const { landRead, landedFor, keptKey, writeCount } = await import('../lib/engine/read-scope.mjs');
  const landed=globalThis[Symbol.for('gtmworks.engineReadScope')].landed;
  const [first,second,renewed]=['/api/profiles','/api/config?profile=a','/api/env?profile=a'].map(path=>keptKey('http://engine.test',path));
  const answer={status:200,body:[],writes:writeCount()};
  landRead(first,answer,Date.now()); landRead(renewed,answer,Date.now());
  mock.timers.tick(1000);
  landRead(second,answer,Date.now());
  mock.timers.tick(landedFor-2000);
  landRead(renewed,answer,Date.now());
  mock.timers.tick(1000);
  assert.deepEqual([...landed.keys()].sort(),[second,renewed].sort(),'the first goes at its own end; the newer answer of its route stays');
  mock.timers.tick(999);
  assert.ok(landed.has(second),'the second stays until its own end');
  mock.timers.tick(1);
  assert.deepEqual([...landed.keys()],[renewed],'and goes at it, a second after the first, not a whole sweep later');
  mock.timers.tick(landedFor-2000);
  assert.equal(landed.size,0,'the renewed answer goes at its own end too');
 } finally { mock.timers.reset(); }
});
