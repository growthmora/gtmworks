import test from 'node:test';
import assert from 'node:assert/strict';
import { speechParts } from '../lib/reply-speech.mjs';
import { speakLimit } from '../lib/engine/handle.mjs';

// #1482: a reply read aloud is spoken by the Engine in parts, each at most what one speak request takes, cut where a
// sentence ends, so the first part plays while the next is made and no request is ever refused for its length.

test('a short reply is one part, as written', () => {
 assert.deepEqual(speechParts('Thursday works. I will send the draft at 10.'),['Thursday works. I will send the draft at 10.']);
});

test('a long reply is cut where sentences end, each part within the limit, nothing lost', () => {
 const sentence='The week-2 newsletter leads with the cold brew tasting and the two new shops.';
 const reply=Array.from({length:40},()=>sentence).join(' ');
 const parts=speechParts(reply);
 assert.ok(parts.length>1);
 for(const part of parts) { assert.ok(part.length<=speakLimit,`${part.length}`); assert.ok(part.endsWith('.')); }
 assert.equal(parts.join(' '),reply);
});

test('a paragraph break is a place to cut, and a sentence longer than the limit is cut between words', () => {
 const long=Array.from({length:200},(_,at)=>`word${at}`).join(' ');
 const parts=speechParts(`First paragraph.\n\n${long}`);
 for(const part of parts) assert.ok(part.length<=speakLimit);
 assert.equal(parts[0].startsWith('First paragraph.'),true);
 assert.equal(parts.join(' ').split(/\s+/).length,202);
 assert.ok(parts.every(part=>!/^\s|\s$/.test(part)));
});

test('code and addresses are not read, a link keeps its words, Arabic is cut on its own marks', () => {
 assert.deepEqual(speechParts('Run this:\n```sh\nnpm run build\n```\nThen open [the report](https://example.com/r) or https://example.com/x.'),
  ['Run this: Then open the report or .']);
 const arabic=Array.from({length:60},()=>'الحملة جاهزة للنشر يوم الخميس؟').join(' ');
 const parts=speechParts(arabic);
 assert.ok(parts.length>1);
 for(const part of parts) { assert.ok(part.length<=speakLimit); assert.ok(part.endsWith('؟')); }
});

test('a fence closes only on a fence of its own kind at least as long, so a longer fence may hold a shorter one', () => {
 assert.deepEqual(speechParts('Before.\n````text\nhidden1\n```\nhidden2\n````\nAfter.'),['Before. After.']);
 assert.deepEqual(speechParts('Before.\n~~~\nhidden\n~~~\nAfter.'),['Before. After.']);
 assert.deepEqual(speechParts('Before.\n```\nnever closed'),['Before.']);
 assert.deepEqual(speechParts('Before.\n```js\nconst x = 1;\nconst y = 2;\n```\nAfter.'),['Before. After.']);
 assert.deepEqual(speechParts('Before.\n```\nnever\nclosed at all'),['Before.']);
 assert.deepEqual(speechParts('Before.\n```js\n```\nAfter.'),['Before. After.']);
 assert.deepEqual(speechParts('Before.\n~~~\n~~~\nAfter.'),['Before. After.']);
});

test('a reply with Windows line ends (CRLF or a lone CR) closes its fence as one with \\n does, so the words after it are read', () => {
 assert.deepEqual(speechParts('Before.\r\n```js\r\nconst x = 1;\r\n```\r\nAfter.'),['Before. After.']);
 assert.deepEqual(speechParts('Before.\r```\rhidden\r```\rAfter.'),['Before. After.']);
});

test('a reply with nothing to say has no part', () => {
 assert.deepEqual(speechParts(''),[]);
 assert.deepEqual(speechParts('```\ncode only\n```'),[]);
 assert.deepEqual(speechParts(/** @type {any} */(null)),[]);
});
