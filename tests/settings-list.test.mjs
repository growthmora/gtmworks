// The one search, sort and filter every long list of Settings shares (#3427): what a list shows for the words typed,
// the order chosen and the filter chosen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { listView, byText } from '../lib/settings-list.mjs';

const people = [
 { name: 'Mona', role: 'manager' },
 { name: 'karim', role: 'owner' },
 { name: 'Ahmed', role: 'viewer' },
 { name: 'Hana', role: 'manager' },
];
const rank = { owner: 0, manager: 1, viewer: 2 };
const spec = {
 text: person => `${person.name} ${person.role}`,
 sorts: [{ key: 'name', compare: byText(person => person.name) }, { key: 'role', compare: (a, b) => rank[a.role] - rank[b.role] }],
 filters: [{ key: 'manager', keep: person => person.role === 'manager' }, { key: 'owner', keep: person => person.role === 'owner' }],
};
const names = view => view.shown.map(person => person.name);

test('with nothing chosen the list is in its first order, whole', () => {
 const view = listView(people, spec, {});
 assert.deepEqual(names(view), ['Ahmed', 'Hana', 'karim', 'Mona']);
 assert.equal(view.total, 4);
 assert.equal(view.narrowed, false);
});

test('a list given no order keeps the order it came in until one is chosen', () => {
 const kept = { ...spec, sorts: [{ key: 'given', compare: null }, ...spec.sorts] };
 assert.deepEqual(names(listView(people, kept, {})), ['Mona', 'karim', 'Ahmed', 'Hana']);
 assert.deepEqual(names(listView(people, kept, { sort: 'name' })), ['Ahmed', 'Hana', 'karim', 'Mona']);
});

test('the search finds what the row shows, a word at its start, in any case', () => {
 assert.deepEqual(names(listView(people, spec, { query: 'MAN' })), ['Hana', 'Mona']);
 assert.deepEqual(names(listView(people, spec, { query: 'ona' })), [], 'inside a word is no match');
 assert.equal(listView(people, spec, { query: 'man' }).narrowed, true);
});

test('Arabic is searched as Settings searches it: hamza seats and the article aside', () => {
 const rows = [{ name: 'الإعلانات' }, { name: 'المحتوى' }];
 const view = listView(rows, { text: row => row.name, sorts: [{ key: 'given', compare: null }] }, { query: 'اعلانات' });
 assert.deepEqual(view.shown.map(row => row.name), ['الإعلانات']);
});

test('sort and filter work together with the search', () => {
 assert.deepEqual(names(listView(people, spec, { sort: 'role' })), ['karim', 'Mona', 'Hana', 'Ahmed']);
 assert.deepEqual(names(listView(people, spec, { filter: 'manager' })), ['Hana', 'Mona']);
 assert.deepEqual(names(listView(people, spec, { filter: 'manager', query: 'h' })), ['Hana']);
});

test('a choice the list does not offer is its first one', () => {
 assert.deepEqual(names(listView(people, spec, { sort: 'nope', filter: 'nope' })), ['Ahmed', 'Hana', 'karim', 'Mona']);
 assert.equal(listView(people, spec, { filter: 'nope' }).filter, 'all');
 assert.equal(listView(people, spec, { sort: 'nope' }).sort, 'name');
});

test('the order holds two rows that compare alike in the order they came', () => {
 const twins = [{ name: 'b', role: 'manager' }, { name: 'a', role: 'manager' }];
 assert.deepEqual(names(listView(twins, spec, { sort: 'role' })), ['b', 'a']);
});

test('every row stays in `ordered`, in the order chosen, so a list can hide the rows a search leaves out (#3479 review)', () => {
 const view = listView(people, spec, { query: 'man' });
 assert.deepEqual(view.ordered.map(person => person.name), ['Ahmed', 'Hana', 'karim', 'Mona']);
 assert.deepEqual(names(view), ['Hana', 'Mona']);
});

test('a name order follows the language of the interface, not the browser’s (#3479 review)', () => {
 const arabic = [{ name: 'أحمد', role: 'viewer' }, { name: 'إبراهيم', role: 'viewer' }];
 const ar = names(listView(arabic, spec, { locale: 'ar' }));
 assert.deepEqual(ar, [...arabic].sort((a, b) => a.name.localeCompare(b.name, 'ar', { sensitivity: 'base', numeric: true })).map(each => each.name));
 const order = byText(person => person.name);
 assert.equal(order(arabic[0], arabic[1], 'ar'), arabic[0].name.localeCompare(arabic[1].name, 'ar', { sensitivity: 'base', numeric: true }));
});
