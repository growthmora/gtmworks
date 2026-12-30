import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterWords } from '../lib/webhook-words.mjs';
import { i18n } from '../lib/i18n.mjs';

// #5330: what a webhook's filters say on its Agent's page. The rules are Hermes's own (gateway/platforms/webhook_filters.py).
const { t } = i18n();
const said = filters => filterWords(t, filters).map(words => words.replace(/[\u2068\u2069]/g, ''));

test('each rule an event must pass is said in plain words', () => {
 assert.deepEqual(said([{ field: 'state', equals: 'paid' }, { field: 'kind', not_equals: 'test' }, { field: 'note', contains: 'x' }, { field: 'id', regex: '^A' },
  { field: 'country', in: ['EG', 'SA'] }, { field: 'email', exists: true }, { field: 'email', exists: false }, { field: 'refund', missing: true }]),
 ['state is “paid”', 'kind is not “test”', 'note contains “x”', 'id matches the pattern “^A”', 'country is one of “EG”, “SA”', 'email is there', 'email is not there', 'refund is not there']);
 assert.deepEqual(said({ field: 'amount', equals: 100 }), ['amount is 100'], 'one rule outside a list, and a value that is no text');
 assert.deepEqual([said(null), said([]), said(undefined)], [[], [], []]);
});

test('rules held together say how, with brackets where the line could be read two ways', () => {
 assert.deepEqual(said([{ any: [{ field: 'a', equals: '1' }, { all: [{ field: 'b', exists: true }, { not: { field: 'c', equals: '2' } }] }] }]),
  ['a is “1” or (b is there and not c is “2”)']);
});

test('a rule of a later Engine says that it is there, and a sender\'s Arabic word is isolated in the line', () => {
 assert.deepEqual(said([{ field: 'a', newer: 1 }, 'odd']), ['a rule this page can’t read passes', 'a rule this page can’t read passes']);
 assert.equal(filterWords(t, [{ field: 'المدينة', equals: 'القاهرة' }])[0], '\u2068المدينة\u2069 is “\u2068القاهرة\u2069”');
});
