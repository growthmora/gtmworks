import assert from 'node:assert/strict';
import test from 'node:test';
import { joinAt, joinCard, joinOf, joinRead, joinTask } from '../lib/whiteboards/joins.mjs';
import { worksOf } from '../lib/whiteboards/works.mjs';

// #5053 (ADR 0092): what a person is told of the Tasks and the Plan cards nodes are joined to. The Engine and the Plan board are
// stood in for here by what each answers; both are real in whiteboards-work.spec.ts.
const company = '10000000-0000-0000-0000-000000000001'; const person = '20000000-0000-0000-0000-000000000001'; const card = (/** @type {number} */ at) => `30000000-0000-4000-8000-${String(at).padStart(12, '0')}`;
const db = (/** @type {string} */ role) => ({ from: (/** @type {string} */ table) => { const one = { select: () => one, eq: () => one, is: () => one, maybeSingle: async () => ({ data: table === 'companies' ? { id: company, slug: 'rs', name: 'RS' } : { role }, error: null }) }; return one; }, rpc: async () => ({ data: null, error: null }) });
const workflow = { columns: [{ key: 'ready', label: 'Ready' }, { key: 'running', label: 'Running' }, { key: 'done', label: 'Done' }] };
/** @param {Record<string,object>} cards */
const reads = (cards, over = {}) => { const calls = /** @type {string[][]} */([]); const on = { tasks: async (/** @type {string[]} */ ids) => { calls.push(ids); return new Map(ids.map(id => [id, cards[id] ? { state: 'found', card: { id, ...cards[id] } } : { state: 'missing', card: null }])); }, workflow: async () => ({ state: 'found', workflow }) };
 return { calls, of: /** @type {any} */({ engine: async () => ({ board: on, boardFor: () => on, profiles: ['ag-seen', 'ag-hidden'] }), seen: async () => [{ agent: 'a1', name: 'Mona', profile: 'ag-seen' }], reached: async (/** @type {any} */ _, /** @type {any} */ __, /** @type {any} */ { cards: all }) => new Set(all.filter((/** @type {any} */ one) => !one.assignee && one.id === 't_own').map((/** @type {any} */ one) => one.id)), plan: async () => { throw new Error('not asked'); }, ...over }) }; };

test('a Task says its status and its Agent, all the Tasks of a board in one read; one of an Agent hidden from the reader says nothing of itself', async () => {
 const { calls, of } = reads({ t_a: { title: 'Print', status: 'running', assignee: 'ag-seen', waitsFor: [{ id: 't_done' }, { id: 't_not_asked' }] }, t_b: { title: 'Salary', status: 'ready', assignee: 'ag-hidden' }, t_own: { title: 'Loose', status: 'ready', assignee: null }, t_theirs: { title: 'Was theirs', status: 'ready', assignee: null }, t_done: { title: 'Over', status: 'done', assignee: 'ag-seen' }, t_old: { title: 'Old', status: 'archived', assignee: 'ag-seen' } });
 const ids = ['t_a', 't_b', 't_own', 't_theirs', 't_done', 't_old', 't_none']; const read = await worksOf(db('contributor'), { company, person, joins: ids.map(id => `task:default:${id}`) }, of); const at = (/** @type {string} */ id) => /** @type {any} */(read?.works[`task:default:${id}`]);
 assert.equal(calls.length, 1); assert.deepEqual(at('t_a'), { state: 'found', title: 'Print', status: 'Running', done: false, who: [{ id: 'a1', name: 'Mona', agent: true }], after: ['task:default:t_done'] });
 assert.deepEqual(at('t_b'), { state: 'closed' }); assert.deepEqual(at('t_theirs'), { state: 'closed' }); assert.equal(at('t_own').state, 'found'); assert.equal(at('t_done').done, true); assert.deepEqual([at('t_old'), at('t_none')], [{ state: 'gone' }, { state: 'gone' }]); assert.doesNotMatch(JSON.stringify(read), /Salary|Was theirs/);
});

test('an Engine that does not answer leaves each Task unread, and the Plan board that is off or silent says which', async () => {
 const joins = [`task:default:t_a`, `card:${card(1)}`]; const read = async (/** @type {object} */ over) => Object.values((await worksOf(db('contributor'), { company, person, joins }, reads({}, over).of))?.works ?? {}).map(one => one.state);
 assert.deepEqual(await read({ engine: async () => null, plan: async () => ({ state: 'off' }) }), ['unread', 'off']); assert.deepEqual(await read({ engine: async () => null, plan: async () => ({ state: 'failed' }) }), ['unread', 'unread']);
 assert.equal(await worksOf(db(''), { company, person, joins }, reads({}).of), null);
});

test('a Plan card says its list, whether it is complete and its people, as the Plan board answers for the person; a closed one brings nothing', async () => {
 const asked = /** @type {any[]} */([]); const plan = async (/** @type {any} */ _, /** @type {any} */ who, /** @type {any} */ what) => { asked.push([who.person, what]); return { state: 'answered', status: 200, answer: { cards: [{ id: card(1), state: 'found', name: 'Flyers', list: 'Doing', complete: true, people: [{ id: person, name: 'Omar', agent: false }, { id: 'x', name: null }] }, { id: card(2), state: 'closed' }, { id: card(3), state: 'gone' }] } }; };
 const read = await worksOf(db('contributor'), { company, person, joins: [1, 2, 3, 4].map(at => `card:${card(at)}`) }, reads({}, { plan }).of);
 assert.deepEqual(Object.values(read?.works ?? {}), [{ state: 'found', title: 'Flyers', status: 'Doing', done: true, who: [{ id: person, name: 'Omar' }] }, { state: 'closed' }, { state: 'gone' }, { state: 'unread' }]); assert.equal(asked.length, 1); assert.equal(asked[0][0], person);
});

test('who may make neither is told so without the Plan board being asked, and a card needs a board to go on', async () => {
 const places = (/** @type {object[]} */ boards) => reads({}, { plan: async () => ({ state: 'answered', status: 200, answer: { boards } }) }).of; const may = async (/** @type {string} */ role, /** @type {any} */ of) => (await worksOf(db(role), { company, person, joins: [], may: true }, of))?.may;
 assert.deepEqual(await may('viewer', reads({}).of), { task: false, card: false }); assert.deepEqual(await may('contributor', places([])), { task: true, card: false }); assert.deepEqual(await may('contributor', places([{ id: 'b' }])), { task: true, card: true }); assert.deepEqual(await may('contributor', reads({}, { plan: async () => ({ state: 'off' }) }).of), { task: true, card: false });
});

test('only the address of a Task or a Plan card of this Company, on this install, joins; a node keeps its id and no more', () => {
 const here = { origin: 'https://work.example', slug: 'rs' }; const at = (/** @type {string} */ text) => joinAt(text, here);
 assert.equal(at(' https://work.example/c/rs/work/kanban?card=t_12ab '), 'task:default:t_12ab'); assert.equal(at('https://work.example/c/rs/work/kanban?card=t_1&board=ads'), 'task:ads:t_1'); assert.equal(at(`https://work.example/c/rs/plan/c/${card(1)}/a-name`), `card:${card(1)}`);
 for (const other of ['https://else.example/c/rs/work/kanban?card=t_1', 'https://work.example/c/other/work/kanban?card=t_1', 'https://work.example/c/rs/work/kanban', 'Print the flyers', `see https://work.example/c/rs/plan/c/${card(1)}`, 'javascript:alert(1)']) assert.equal(at(other), null, other);
 assert.deepEqual(joinRead('task:ads:t_1'), { kind: 'task', board: 'ads', id: 't_1' }); assert.equal(joinTask('', 't_1'), 'task:default:t_1'); assert.equal(joinCard(card(1).toUpperCase()), `card:${card(1)}`); for (const bad of ['task:t_1', 'card:x', 'task:a b:t', 5, null, 'task:default:t_1\n']) assert.equal(joinOf(bad), null, String(bad));
});
