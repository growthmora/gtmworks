import { test } from 'node:test';
import assert from 'node:assert/strict';
import { htmlWords } from '../lib/html-words.mjs';

// #4062: the words a person reads from a link card or an artifact title: tags taken out, character references read, spaces made one.

test('tags are stripped and their place becomes one space', () => {
 assert.equal(htmlWords('<p>Hello <b>world</b></p>'), 'Hello world');
 assert.equal(htmlWords('<title>Week 2</title>'), 'Week 2');
});

test('named entities are read, including &lt;T&gt;', () => {
 assert.equal(htmlWords('Launch &amp; week'), 'Launch & week');
 assert.equal(htmlWords('&lt;T&gt;'), '<T>');
 assert.equal(htmlWords('&quot;a&quot; &apos;b&apos;'), '"a" \'b\'');
});

test('decimal and hex character references are read', () => {
 assert.equal(htmlWords('&#65;&#66;&#67;'), 'ABC');
 assert.equal(htmlWords('&#x41;&#x42;&#x43;'), 'ABC');
});

test('&nbsp; and runs of whitespace collapse to one space', () => {
 assert.equal(htmlWords('a&nbsp;b'), 'a b');
 assert.equal(htmlWords('  a \t\n  b  '), 'a b');
});

test('an unknown entity is left as written', () => {
 assert.equal(htmlWords('a &bogus; b'), 'a &bogus; b');
});

test('an empty string stays empty', () => {
 assert.equal(htmlWords(''), '');
});
