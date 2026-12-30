import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readOrder } from '../addons/plan-board/public/page/read-order.js';

// #3082 (ADR 0064, extending ADR 0055 to the Plan board): a read takes its number when it is asked for, and an answer older
// than one already drawn never replaces it. A read of a new question (another day, filter or query) fences every read
// asked before it, so an answer to a question no longer asked is never drawn.

test('an answer older than one already drawn is not drawn, whichever lands last (#3082)', () => {
  const order = readOrder();
  const first = order.next(), second = order.next();
  assert.equal(order.drawn(), 0, 'nothing is drawn before an answer lands');
  assert.equal(order.draw(second), true, 'the newer answer lands first and is drawn');
  assert.equal(order.older(first), true);
  assert.equal(order.draw(first), false, 'the older answer, landing after it, replaces nothing');
  assert.equal(order.drawn(), second);
});

test('an older answer that lands first is drawn, and the newer one replaces it (#3082)', () => {
  const order = readOrder();
  const first = order.next(), second = order.next();
  assert.equal(order.draw(first), true);
  assert.equal(order.draw(second), true);
  assert.equal(order.drawn(), second);
});

test('a read of a new question fences every read asked before it, drawn or not (#3082)', () => {
  const order = readOrder();
  const monday = order.next();
  const tuesday = order.anew();
  assert.equal(order.older(monday), true, 'a question no longer asked is older even with nothing drawn');
  assert.equal(order.draw(monday), false);
  assert.equal(order.drawn(), 0);
  const again = order.next();
  assert.equal(order.draw(again), true, 'a read of the same question asked after it is drawn');
  assert.equal(order.draw(tuesday), false, 'and the first read of the question, landing after, is older than it');
});

test('a write whose answer is the state is drawn as the newest as it lands, unless a new question fenced it (#3082)', () => {
  const order = readOrder();
  const renew = order.next();
  const read = order.next();
  assert.equal(order.drawNewest(renew), true, 'the write lands while a read asked after it is still out');
  assert.equal(order.draw(read), false, 'that read may have been answered before the write was saved: it is older now');
  const plan = order.next();
  order.anew();
  assert.equal(order.drawNewest(plan), false, 'a write sent for a day no longer shown is not drawn');
});

test('a write\'s answer can tell a read was asked while it was out (#3082, CodeRabbit on #3135)', () => {
  const reads = readOrder();
  const plan = reads.next();
  assert.equal(reads.asked() > plan, false, 'no read asked since');
  const refresh = reads.next();
  assert.equal(reads.asked() > plan, true, 'a read was asked while the write was out');
  assert.equal(reads.asked(), refresh);
});

test('a read taken through the order gives its answer only while it may be drawn, and its error only while no newer one is (#4455)', async () => {
  const order = readOrder(), held = [];
  const read = () => new Promise((answer, fail) => held.push({ answer, fail }));
  const first = order.take(read), second = order.take(read);
  held[1].answer('newer');
  assert.deepEqual(await second, { answer: 'newer' });
  held[0].answer('older');
  assert.equal(await first, null, 'the older answer, landing last, is nobody\'s');
  const third = order.take(read), fourth = order.take(read);
  held[3].answer('newest');
  await fourth;
  held[2].fail(new Error('lost'));
  assert.equal(await third, null, 'an older read that failed says nothing of what is drawn');
  const fifth = order.take(read);
  held[4].fail(new Error('refused'));
  await assert.rejects(fifth, /refused/);
  const before = order.take(read);
  order.fence();
  held[5].answer('from before the change');
  assert.equal(await before, null, 'a read asked before a change is dropped');
});
