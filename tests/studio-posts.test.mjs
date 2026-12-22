import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanKit } from '../lib/studio/brand.mjs';
import { cleanContent, cleanLink, formatsFor, instantOf, isLate, monthAfter, monthWeeks, pillarBalance, placeIn, postName, weekday } from '../lib/studio/posts.mjs';
import { designSlides } from '../lib/studio/slides.mjs';
import { keepMedia, mediaKind, readMedia } from '../lib/studio/media.mjs';

test('a post is one shape whatever it was sent as, and its own versions stay with the channels it is on', () => {
  const post = cleanContent({ title: ' A  title\n', caption: 'One\r\nTwo', channels: ['blog', 'instagram', 'myspace'], variants: { instagram: 'Short', x: 'gone', blog: ' ' }, format: 'poster', link: 'example.com/a b', slides: [{ t: 'nope', title: 'Hi', media: '../../etc/passwd' }], extra: true });
  assert.deepEqual(post.channels, ['instagram', 'blog']);
  assert.deepEqual(post.variants, { instagram: 'Short' });
  assert.equal(post.title, 'A title'); assert.equal(post.caption, 'One\nTwo'); assert.equal(post.format, 'post');
  assert.equal(post.slides[0].t, 'headline'); assert.equal(post.slides[0].media, '');
  assert.equal('extra' in post, false);
  assert.deepEqual(cleanContent(post), post, 'cleaning a clean post changes nothing');
  for (const nothing of [null, [], 'x', 3]) assert.equal(cleanContent(nothing).caption, '');
});
test('a link is a web address or nothing', () => {
  assert.equal(cleanLink('example.com/menu'), 'https://example.com/menu');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'menu', 'file:///etc/passwd']) assert.equal(cleanLink(bad), '', bad);
});
test('the formats offered are the ones every chosen channel takes', () => {
  assert.deepEqual(formatsFor(['instagram', 'tiktok']), ['carousel', 'reel']);
  assert.deepEqual(formatsFor(['email']), ['email']);
  assert.equal(formatsFor([]).length, 6);
});
test('days and times are the Company’s own clock’s, across a change of the clocks', () => {
  assert.equal(instantOf('2026-12-22', '09:00', 'Africa/Cairo'), '2026-12-22T07:00:00.000Z');
  assert.equal(instantOf('2026-07-01', '09:00', 'Africa/Cairo'), '2026-07-01T06:00:00.000Z');
  for (const zone of ['America/New_York', 'Europe/London', 'Asia/Kolkata', 'Pacific/Auckland']) for (const day of ['2026-03-08', '2026-03-29', '2026-10-25', '2026-11-01']) for (const time of ['00:30', '12:00', '23:45']) {
    assert.deepEqual(placeIn(instantOf(day, time, zone), zone), { day, time }, `${zone} ${day} ${time}`);
  }
});
test('a month is drawn in whole weeks from the day the week starts on', () => {
  for (const start of [0, 1, 6]) for (const month of ['2026-02', '2026-08', '2026-12', '2027-01']) {
    const weeks = monthWeeks(month, start), days = weeks.flat();
    assert.ok(weeks.every(week => week.length === 7 && weekday(week[0]) === start));
    assert.ok(days.includes(`${month}-01`) && days.includes(`${month}-28`) && weeks.every(week => week.some(day => day.startsWith(month))), month);
    assert.equal(new Set(days).size, days.length);
  }
  assert.equal(monthAfter('2026-12', 1), '2027-01'); assert.equal(monthAfter('2026-01', -1), '2025-12');
});
test('the balance counts only posts on a pillar, and an unpublished post past its time is late', () => {
  const kit = cleanKit({ pillars: [{ name: 'Teach', share: 50 }, { name: 'Sell', share: 50 }] });
  const post = pillar => ({ content: cleanContent({ pillar }) });
  assert.deepEqual(pillarBalance([post(kit.pillars[0].key), post(kit.pillars[0].key), post(kit.pillars[1].key), post('gone')], kit.pillars).map(({ count, part }) => [count, part]), [[2, 67], [1, 33]]);
  assert.equal(isLate({ status: 'approved', at: '2026-01-01T00:00:00Z' }, Date.parse('2026-01-02')), true);
  assert.equal(isLate({ status: 'published', at: '2026-01-01T00:00:00Z' }, Date.parse('2026-01-02')), false);
  assert.equal(isLate({ status: 'draft', at: null }, Date.now()), false);
  assert.equal(postName(cleanContent({ caption: '\n\nFirst words\nmore' })), 'First words');
});
test('an email’s cover says its subject, never its greeting; a short first line stays whole over its list', () => {
  assert.equal(designSlides({ format: 'email', title: 'Your January box', caption: 'Hello,\n\nTwo farms this month.' })[0].title, 'Your January box');
  const [slide] = designSlides({ format: 'post', caption: 'Flat cup? Three fixes.\n- Fresher beans\n- Hotter water' });
  assert.equal(slide.t, 'list'); assert.equal(slide.title, 'Flat cup? Three fixes'); assert.deepEqual(slide.items, ['Fresher beans', 'Hotter water']);
});

const company = 'e76c596e-3b7e-4bf8-9933-88bdf654663d', storage = { url: 'http://storage.test', key: 'service' };
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
const bodyOf = bytes => new Response(bytes).body;
test('a file is kept by what its bytes are, in its Company’s own folder, and nothing else is', async () => {
  const calls = []; const fetching = async (url, options) => { calls.push([url, options.headers['content-type']]); return new Response('{}'); };
  const kept = await keepMedia(company, bodyOf(png), { storage, fetching });
  assert.match(kept.name, /^[0-9a-f-]{36}\.png$/);
  assert.deepEqual(calls, [[`http://storage.test/storage/v1/object/studio/${company}/${kept.name}`, 'image/png']]);
  assert.deepEqual(await keepMedia(company, bodyOf(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="x()"/>')), { storage, fetching }), { refused: 'notMedia' });
  assert.deepEqual(await keepMedia(company, bodyOf(Buffer.from('<html><script>')), { storage, fetching }), { refused: 'notMedia' });
  assert.deepEqual(await keepMedia(company, null, { storage, fetching }), { refused: 'notMedia' });
  assert.equal(calls.length, 1, 'nothing refused reached the storage');
  assert.equal(mediaKind(Buffer.from('RIFF1234WEBPxxxx', 'latin1')), 'webp');
});
test('a file is read only by its own name and Company', async () => {
  let asked = 0; const fetching = async () => { asked++; return new Response('x'); };
  for (const [where, name] of [[company, '../secret.png'], ['nope', `${company}.png`], [company, `${company}.svg`]]) assert.equal(await readMedia(where, name, null, { storage, fetching }), null);
  assert.equal(asked, 0);
  assert.equal((await readMedia(company, `${company}.png`, null, { storage, fetching })).type, 'image/png');
});
