import assert from 'node:assert/strict';
import test from 'node:test';
import { quickPost } from '../lib/quick-post.mjs';

// Tuesday 22 December 2026, noon in Cairo.
const known = { now: Date.parse('2026-12-22T10:00:00Z'), zone: 'Africa/Cairo', times: ['09:00', '18:30'], channels: ['instagram', 'facebook', 'email'] };
const read = line => { const said = quickPost(line, known); return said && [said.kind, said.title, said.day, said.time, said.channels.join('+'), said.format]; };

test('a line says what, when and where in the order a person says them', () => {
  assert.deepEqual(read('post tomorrow 9am instagram: Cold brew in winter'), ['post', 'Cold brew in winter', '2026-12-23', '09:00', 'instagram', 'post']);
  assert.deepEqual(read('New post new blend on instagram, tiktok next monday 18:30'), ['post', 'new blend', '2026-12-28', '18:30', 'instagram+tiktok', 'carousel'], 'the format is one both channels take');
  assert.deepEqual(read('reel the first crack friday on tiktok'), ['post', 'the first crack', '2026-12-25', '09:00', 'tiktok', 'reel']);
  assert.deepEqual(read('email January box on jan 3 at 8'), ['post', 'January box', '2027-01-03', '08:00', 'email', 'email'], 'a date already past is next year\'s');
  assert.equal(quickPost('post hello 24 dec', known)?.at, '2026-12-24T07:00:00.000Z', 'nine in the morning where the Company is');
});
test('it is read in Arabic too', () => {
  assert.deepEqual(read('بوست بكرة الساعة 9 م انستا: القهوة الساقعة'), ['post', 'القهوة الساقعة', '2026-12-23', '21:00', 'instagram', 'post']);
  assert.deepEqual(read('فكرة ليه بنقلب القهوة'), ['idea', 'ليه بنقلب القهوة', null, null, 'instagram+facebook', 'post']);
});
test('a day or a channel inside the title stays in the title', () => {
  assert.deepEqual(read('post Sunday roast is back tomorrow 6:30pm')?.slice(1, 4), ['Sunday roast is back', '2026-12-23', '18:30']);
  assert.equal(read('post why 7 days matter')?.[1], 'why 7 days matter');
  assert.equal(read('post How to: brew at home')?.[1], 'How to: brew at home');
  assert.deepEqual(read('post "Closed on Sunday" 24 dec on fb and ig'), ['post', 'Closed on Sunday', '2026-12-24', '09:00', 'facebook+instagram', 'post'], 'and quotes keep the whole of it');
  assert.equal(read('post offer ends 31/2')?.[1], 'offer ends 31/2', 'a date that does not exist is only words');
});
test('an hour alone is the next one of that hour', () => {
  assert.deepEqual(read('post hello at 23:30 on x')?.slice(2, 5), ['2026-12-22', '23:30', 'x']);
  assert.deepEqual(read('post hello at 9:30')?.slice(2, 4), ['2026-12-23', '09:30']);
});
test('any other search is left alone', () => { for (const line of ['postcards', 'posting tips', '', 'the post', 'blogging']) assert.equal(quickPost(line, known), null, line); assert.equal(read('post')?.[1], ''); });
