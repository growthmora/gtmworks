import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

// #3216: the Engine answers a Settings read leaves for the other reads of its page are let go once past `landedFor`, even
// when no read asks their routes again, and the sweep keeps an answer that replaced an expired one in place.
test('answers past landedFor are let go once reads stop, and a newer answer of the same route stays',async()=>{
 mock.timers.enable({apis:['setTimeout','Date'],now:1_000_000});
 try {
  const { landRead, landedFor, keptKey, writeCount } = await import('../lib/engine/read-scope.mjs');
  const landed=globalThis[Symbol.for('gtmworks.engineReadScope')].landed;
  const old=keptKey('http://engine.test','/api/profiles'); const renewed=keptKey('http://engine.test','/api/config?profile=a');
  const answer={status:200,body:[],writes:writeCount()};
  landRead(old,answer,Date.now()); landRead(renewed,answer,Date.now());
  mock.timers.tick(landedFor-1000);
  landRead(renewed,answer,Date.now());
  mock.timers.tick(1000);
  assert.deepEqual([...landed.keys()],[renewed],'the answer past its time is gone; the newer one of the other route stays');
  mock.timers.tick(landedFor);
  assert.equal(landed.size,0,'and it goes too once its own time is past');
 } finally { mock.timers.reset(); }
});
