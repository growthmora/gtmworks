import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { makeNodeTask } from '../lib/whiteboards/tasks.mjs';
import { joinRead } from '../lib/whiteboards/joins.mjs';
import { opened, branches } from '../lib/whiteboards/doc.mjs';
import { taskWords } from '../lib/whiteboards/task-words.mjs';

// One node of a whiteboard made into a Task that waits for those of others (#5149), against the test Engine: the order is the
// Engine's own links, and nothing is made twice or without what it waits for. The database is stood in for.
const company = '10000000-0000-0000-0000-000000000001'; const profile = `co-${company.replaceAll('-', '')}`; const omar = '20000000-0000-0000-0000-000000000001'; const mona = '20000000-0000-0000-0000-000000000002';
const lead = '3b000000-0000-0000-0000-000000000001'; const hidden = '3b000000-0000-0000-0000-000000000021';
const id = (/** @type {number} */ n) => `b5149000-0000-4000-8000-${String(n).padStart(12, '0')}`; const whiteboard = id(999); const root = id(0);

/** The signed-in person's database: one whiteboard of `count` nodes, and what gtmworks keeps of Tasks made. */
function person({ count = 4, edits = true, role = 'contributor' } = {}) {
  const items = [{ id: root, kind: 'topic', parent: null, data: { title: 'Plan' } }, ...Array.from({ length: count }, (_, index) => ({ id: id(index + 1), kind: 'topic', parent: root, data: /** @type {any} */({ title: `N${index + 1}` }) }))].map((one, rank) => ({ ...one, seq: 1, rank, x: null, y: null }));
  /** @type {any[]} */ const rows = []; /** @type {any[]} */ const logged = []; let seq = 1; /** @type {{fail:string|null}} */ const next = { fail: null };
  const changes = (/** @type {number} */ since) => ({ data: { board: { id: whiteboard, company, root, seq, edits, archived: false }, items: items.filter(one => one.seq > since).map(one => ({ ...one })) }, error: null });
  /** @type {any} */ const db = {
    rpc: async (/** @type {string} */ name, /** @type {any} */ args) => {
      if (next.fail === name) { next.fail = null; return { data: null, error: { message: 'lost' } }; }
      if (name === 'company_engine_target') return { data: [{ profile, profiles: [profile, `ag-${hidden.replaceAll('-', '')}`] }], error: null };
      if (name === 'company_app_agents') return { data: [{ agent: lead, name: 'Lead', profile, main: true }], error: null };
      // As the function does: the maker is the one gtmworks's row names.
      if (name === 'log_kanban_card_made') { if (rows.find(one => one.task_id === args.task)?.made_by !== args.maker) return { data: null, error: { code: '42501' } }; logged.push(args); return { data: null, error: null }; }
      if (name === 'whiteboard_changes') return args.b === whiteboard ? changes(args.since) : { data: null, error: { code: 'P0002', message: 'whiteboardNotFound' } };
      if (name === 'whiteboard_kinds') return { data: Object.fromEntries(items.filter(one => args.ids.includes(one.id)).map(one => [one.id, one.kind])), error: null };
      if (name === 'whiteboard_apply') { seq += 1; for (const act of args.acts) { const item = items.find(one => one.id === act.id); if (item) Object.assign(item, { seq, data: { ...item.data, ...act.set.data } }); } return changes(args.since); }
      return { data: null, error: { message: `unexpected ${name}` } };
    },
    from: (/** @type {string} */ table) => {
      /** @type {any[]} */ let list = table === 'members' ? [{ person_id: omar, role, people: { name: 'Omar' } }] : rows; /** @type {any} */ const chain = {
        select: () => chain, eq: (/** @type {string} */ field, /** @type {any} */ value) => { if (field === 'task_id') list = list.filter(one => one.task_id === value); return chain; }, is: () => chain, in: () => chain, maybeSingle: async () => ({ data: list[0] ?? null, error: null }), then: (/** @type {any} */ done, /** @type {any} */ failed) => Promise.resolve({ data: list, error: null }).then(done, failed),
        insert: async (/** @type {any} */ row) => rows.some(one => one.task_id === row.task_id) ? { error: { code: '23505' } } : (rows.push(row), { error: null }) };
      return chain;
    },
  };
  return { db, rows, logged, next, node: (/** @type {number} */ n) => /** @type {any} */ (items.find(one => one.id === id(n))) };
}
/** @param {ReturnType<typeof person>} one @param {number} n @param {number[]} [after] @param {Record<string,any>} [more] */
const make = (one, n, after = [], more = {}) => makeNodeTask(one.db, { company, person: omar, board: whiteboard, kanban: 'default', node: id(n), after: after.map(id), title: `Task ${n}`, description: 'Words', assignee: `agent:${lead}`, line: null, since: 1, ...more }, { store: one.db });
const taskOf = (/** @type {any} */ join) => /** @type {any} */ (joinRead(join))?.id;

test('each node becomes its Task, joined to it, waiting for several others as links of the Engine', async () => {
  const fake = await engineServing(company);
  try {
    const { kanban } = fake.settings; const one = person();
    for (const [n, after] of /** @type {[number,number[]][]} */ ([[1, []], [2, []], [3, [1, 2]]])) { const made = await make(one, n, after); assert.equal(made.state, 'made'); assert.equal(/** @type {any} */ (made).answer.items.find((/** @type {any} */ item) => item.id === id(n)).data.join, one.node(n).data.join); }
    const [a, b, c] = [1, 2, 3].map(n => taskOf(one.node(n).data.join)); const status = (/** @type {string} */ task) => kanban.tasks.find(row => row.id === task)?.status;
    assert.deepEqual(kanban.detail(c).links.parents.sort(), [a, b].sort()); assert.equal(status(c), 'todo');
    kanban.status(a, 'done', { summary: 'ok' }); assert.equal(status(c), 'todo'); kanban.status(b, 'done', { summary: 'ok' }); assert.equal(status(c), 'ready', 'it becomes ready by itself');
    assert.deepEqual(one.logged.map(row => [row.maker, row.title]), [1, 2, 3].map(n => [omar, `Task ${n}`])); assert.equal(one.rows.length, 3);
  } finally { await fake.close(); }
});

test('a second press, two people at once and a lost answer never make a Task twice', async () => {
  const fake = await engineServing(company);
  try {
    const { kanban } = fake.settings; const one = person({ count: 5 });
    const both = await Promise.all([make(one, 1), make(one, 1, [], { title: 'Theirs' })]); assert.deepEqual(both.map(made => made.state), ['made', 'joined']); assert.equal(kanban.tasks.length, 1);
    // The Task is made and the node could not be told: the same press again takes that Task, with what it waits for.
    one.next.fail = 'whiteboard_apply'; assert.equal((await make(one, 2, [1])).state, 'notJoined'); assert.equal(one.node(2).data.join, undefined); assert.equal(kanban.tasks.length, 2);
    assert.equal((await make(one, 2, [1], { title: 'Renamed since' })).state, 'made'); assert.equal(kanban.tasks.length, 2); assert.equal(taskOf(one.node(2).data.join), kanban.tasks[1].id);
    // Made before it had to wait for another: the link is added, so it is not left without it.
    one.next.fail = 'whiteboard_apply'; await make(one, 3, [], { assignee: '' }); assert.equal((await make(one, 3, [2], { assignee: '' })).state, 'made'); assert.deepEqual(kanban.detail(taskOf(one.node(3).data.join)).links.parents, [taskOf(one.node(2).data.join)]);
    // Refused by the Engine, for this one would wait for what waits for it: it is not joined as if it waited. One whose work has begun is.
    one.next.fail = 'whiteboard_apply'; await make(one, 5, [], { assignee: '' }); const five = kanban.tasks.at(-1); kanban.link(five.id, taskOf(one.node(3).data.join)); assert.equal((await make(one, 5, [3], { assignee: '' })).state, 'parentInvalid'); assert.equal(one.node(5).data.join, undefined);
    five.status = 'running'; assert.equal((await make(one, 5, [3], { assignee: '' })).state, 'made');
    // Made by one person whose answer was lost, and asked for again by another: it is the first one's still, and is joined.
    one.next.fail = 'whiteboard_apply'; await make(one, 4); assert.equal((await make(one, 4, [], { person: mona })).state, 'made'); assert.deepEqual(one.rows.filter(row => row.task_id === taskOf(one.node(4).data.join)).map(row => row.made_by), [omar]); assert.equal(one.logged.some(row => row.maker === mona), false);
    // Unjoined by a person, a node becomes a Task of its own again.
    const was = one.node(1).data.join; one.node(1).data = { title: 'N1', past: was }; await make(one, 1); assert.notEqual(one.node(1).data.join, was); assert.equal(kanban.tasks.length, 6);
  } finally { await fake.close(); }
});

test('a Task is not made when what it waits for was not, or is elsewhere', async () => {
  const fake = await engineServing(company);
  try {
    const { kanban } = fake.settings; const one = person();
    assert.equal((await make(one, 2, [1])).state, 'before'); one.node(1).data.join = 'task:other:t_1'; assert.equal((await make(one, 2, [1])).state, 'before'); one.node(1).data.join = 'card:00000000-0000-4000-8000-000000000001'; assert.equal((await make(one, 2, [1])).state, 'before');
    const theirs = kanban.task({ title: 'Hidden', status: 'todo', assignee: `ag-${hidden.replaceAll('-', '')}` }).id; one.node(1).data.join = `task:default:${theirs}`; assert.equal((await make(one, 2, [1])).state, 'parentInvalid', 'what this person may not see');
    assert.equal(kanban.tasks.length, 1);
  } finally { await fake.close(); }
});

test('what cannot be made says why, and makes nothing', async () => {
  const fake = await engineServing(company);
  try {
    const { kanban } = fake.settings; const one = person();
    assert.equal((await make(one, 0)).state, 'invalid', 'the central topic'); assert.equal((await make(one, 77)).state, 'gone');
    for (const wrong of [{ node: 'x' }, { after: 'x' }, { after: ['x'] }, { after: [id(1)] }, { title: ' ' }]) assert.equal((await make(one, 1, [], wrong)).state, 'invalid', JSON.stringify(wrong));
    assert.equal((await make(one, 1, [], { assignee: `agent:${hidden}` })).state, 'assigneeInvalid'); assert.equal((await make(one, 1, [], { line: 'no-such' })).state, 'lineInvalid');
    assert.deepEqual(/** @type {any} */ (await make(one, 1, [], { board: id(998) })).error.code, 'P0002'); assert.equal((await make(one, 1, [], { company: id(5) })).state, 'gone', 'a whiteboard of another Company');
    assert.equal((await make(person({ edits: false }), 1)).state, 'readOnly'); assert.equal(kanban.tasks.length, 0);
    const none = await make(one, 1, [], { assignee: '' }); assert.equal(none.state, 'made'); assert.equal(kanban.tasks[0].assignee, null);
  } finally { await fake.close(); }
});

test('a Task of Work whose Strategy, Decision and own details are as long as they may be, in Arabic, is taken by the Engine (#5239)', async () => {
  const fake = await engineServing(company);
  try {
    const one = person({ count: 3 }); const long = (/** @type {number} */ most) => 'ضمان '.repeat(most).slice(0, most - 1).padEnd(most, 'ض');
    ['strategy', 'decision', 'work'].forEach((level, at) => { const node = one.node(at + 1); node.parent = at ? id(at) : root; node.data = { title: `${level} ${long(500 - level.length - 1)}`, level, note: `لأن ${at} ${long(9994)}` }; });
    const { data } = await one.db.rpc('whiteboard_changes', { b: whiteboard, since: 0 }); const state = opened(data); const description = taskWords({ state, kids: branches(state) }, id(3), { back: 'From a whiteboard: x', under: headings => `Under: ${headings}` });
    assert.equal((await make(one, 3, [], { description })).state, 'made'); const kept = /** @type {any} */ (fake.settings.kanban.tasks[0]).body; assert.equal(kept, description); assert.ok(kept.length > 19_000);
    for (const n of [1, 2]) { assert.equal(kept.split(one.node(n).data.title).length, 2, 'its title, once'); assert.equal(kept.split(one.node(n).data.note.slice(0, 1000)).length, 2, 'its summary, once'); } assert.ok(kept.includes(one.node(3).data.note));
  } finally { await fake.close(); }
});
