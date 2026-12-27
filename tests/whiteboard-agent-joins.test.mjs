import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { makeCompanyCard } from '../lib/company-board-cards.mjs';
import { agentWhiteboardAnswer } from '../lib/whiteboards/agent.mjs';
import { opened, play } from '../lib/whiteboards/doc.mjs';
import { makeNodeTask, nodeTaskKey } from '../lib/whiteboards/tasks.mjs';
import { deedOf, reverse } from '../lib/whiteboards/undo.mjs';

// An Agent joins a node of a whiteboard to a Task (#5425, ADR 0092), by gtmworks's own route against the test Engine: which Tasks it may
// name, and the one key that a person's press and the Engine's kanban_create both make the node's Task with. The database is stood in for.
const company = '10000000-0000-0000-0000-000000000001'; const profile = `co-${company.replaceAll('-', '')}`; const [omar, mona] = ['20000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002'];
const lead = '3b000000-0000-0000-0000-000000000001'; const hidden = `ag-${'d'.repeat(32)}`; const whiteboard = 'b5425000-0000-4000-8000-000000000999';
const id = (/** @type {number} */ n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`; const root = id(0);

let calls = 0;
/** One whiteboard, for the page's session and for an Agent's call, where Mona alone may not see one Agent. */
function database({ edits = true } = {}) {
  const topic = (/** @type {number} */ n, /** @type {string|null} */ parent, /** @type {any} */ data) => ({ id: id(n), seq: 1, kind: 'topic', parent, rank: n, x: null, y: null, data });
  let state = opened(/** @type {any} */ ({ board: { id: whiteboard, company, title: 'Plan', shared: true, grows: null, root, seq: 1, archived: false, mine: true, maker: 'x', edits, restores: false }, items: [topic(0, null, { title: 'Plan' }), topic(1, root, { title: 'Flyers' }), topic(2, root, { title: 'Posters' }), topic(3, root, { title: 'Radio' }), { ...topic(4, null, { title: 'A note', w: 100, h: 100 }), kind: 'note', x: 0, y: 0 }] }));
  /** @type {any[]} */ const rows = []; /** @type {any[]} */ const logged = []; const spent = new Set(); /** @type {any} */ let deed = null;
  const answer = () => ({ board: state.board, items: [...state.things.values()] }); const apply = (/** @type {any[]} */ acts) => { const was = state; state = play(state, acts); state = { ...state, board: { ...state.board, seq: was.board.seq + 1 } }; deed = deedOf(was, state, acts); };
  const asked = (/** @type {string|null} */ person) => async (/** @type {string} */ name, /** @type {any} */ args = {}) => {
    const data = {
      company_engine_target: () => person ? [{ profile, profiles: [profile, hidden] }] : [], company_app_agents: () => [{ agent: lead, name: 'Lead', profile, main: true }, ...person === omar ? [{ agent: '3b000000-0000-0000-0000-000000000021', name: 'Payroll', profile: hidden, main: false }] : []],
      log_kanban_card_made: () => { logged.push(args); return null; }, whiteboard_who: () => ({ agent: lead, person, slug: 'acme' }), whiteboard_spent: () => spent.has(args.key) ? whiteboard : null,
      whiteboard_changes: answer, whiteboard_kinds: () => Object.fromEntries(args.ids.map((/** @type {string} */ one) => [one, state.things.get(one)?.kind])), whiteboard_apply: () => { spent.add(args.key); apply(args.acts); return answer(); },
    }[name];
    return data ? { data: data(), error: null } : { data: null, error: { message: `unexpected ${name}` } };
  };
  const from = (/** @type {string} */ table) => {
    let list = { members: [{ person_id: omar, role: 'contributor', people: { name: 'x' } }], companies: [{ id: company, company_id: company, slug: 'acme', name: 'Acme' }], company_engines: [{ company_id: company }] }[table] ?? rows; /** @type {any} */ const chain = {
      select: () => chain, eq: (/** @type {string} */ field, /** @type {any} */ value) => { if (field === 'task_id') list = list.filter((/** @type {any} */ one) => one.task_id === value); return chain; }, is: () => chain, in: () => chain, maybeSingle: async () => ({ data: list[0] ?? null, error: null }), then: (/** @type {any} */ done, /** @type {any} */ failed) => Promise.resolve({ data: list, error: null }).then(done, failed),
      insert: async (/** @type {any} */ row) => rows.some(one => one.task_id === row.task_id) ? { error: { code: '23505' } } : (rows.push(row), { error: null }) };
    return chain;
  };
  const page = (/** @type {string} */ person) => /** @type {any} */ ({ rpc: asked(person), from });
  const service = /** @type {any} */ ({ from, rpc: (/** @type {string} */ name, /** @type {any} */ given) => { assert.equal(name, 'whiteboard_for_agent'); return asked(given.who.person ?? null)(given.call, given.args); } });
  const call = async (/** @type {string} */ what, /** @type {any} */ ask, /** @type {string|null} */ person = omar) => {
    const by = person ? { how: 'writer', writer: person, sessions: ['chat'], began: 0 } : { how: 'nobody', sessions: ['chat'], began: 0 };
    const said = await agentWhiteboardAnswer(new Request('http://x/', { method: 'POST', headers: { authorization: 'Bearer the-key', 'x-gtmworks-profile': profile }, body: JSON.stringify({ call: what, by, turn: 't', session: `chat-${person}`, ask: { board: whiteboard, ...what === 'change' ? { key: `call-number-${calls += 1}` } : {}, ...ask } }) }), { service, engine: async () => ({ key: 'the-key' }) });
    return /** @type {any} */ (await said.json());
  };
  return { rows, logged, page, node: (/** @type {number} */ n) => /** @type {any} */ (state.things.get(id(n))).data, set: (/** @type {number} */ n, /** @type {any} */ data) => apply([{ op: 'patch', id: id(n), set: { data } }]), undo: () => apply(reverse(state, deed)), things: () => state.things.size,
    change: (/** @type {any[]} */ acts, /** @type {string|null} */ person = omar) => call('change', { acts }, person), read: async (/** @type {number} */ n, /** @type {string|null} */ person = omar) => (await call('read', { node: id(n) }, person)).outline };
}
const keyIn = (/** @type {string} */ outline) => /no Task, key: ([0-9a-f-]{36})/.exec(outline)?.[1];
/** The Engine's own kanban_create as an Agent calls it (tools/kanban_tools.py _handle_create), which answers a Task that has the key already. @param {any} kanban @param {Record<string,any>} args */
const kanbanCreate = (kanban, args) => { const before = kanban.tasks.length; const task = kanban.create(args); if (kanban.tasks.length > before) task.created_by = profile; return task; };

test('an Agent joins nodes to Tasks by an id or an address, on whichever Kanban board they are, as nodes are added and edited; one press takes the join back and the Task stays', async () => {
  const fake = await engineServing(company);
  try {
    const { kanban } = fake.settings; const one = database(); const [a, b] = ['Print', 'Post'].map(title => kanban.task({ title, status: 'ready', assignee: profile }));
    const said = await one.change([{ do: 'edit', id: id(1), task: a.id, color: 'pink' }, { do: 'add', to: id(2), title: 'Post them', task: `http://localhost:3000/c/acme/work/kanban?card=${b.id}` }]);
    assert.equal(said.refused, undefined); assert.deepEqual([one.node(1).join, one.node(1).color], [`task:default:${a.id}`, 'pink']); assert.match(said.changed[0].what, /joined to its Task/);
    assert.match(await one.read(2), new RegExp('- Post them \\[\\w+\\] \\(Task "Post": ')); assert.doesNotMatch((await one.read(1)).split('\nVersion')[0], /key:/, 'a joined node gives no key'); assert.deepEqual(Object.keys(one.node(1)).sort(), ['color', 'join', 'title'], 'the node keeps the id alone');
    await one.change([{ do: 'edit', id: id(3), task: a.id }]); one.undo(); assert.equal(one.node(3).join ?? null, null); assert.equal(kanban.tasks.length, 2);
  } finally { await fake.close(); }
});

test('a join that cannot be made changes nothing and says why', async () => {
  const fake = await engineServing(company);
  try {
    const { kanban } = fake.settings; const one = database(); const task = kanban.task({ title: 'Print', status: 'ready', assignee: profile }); const secret = kanban.task({ title: 'Salaries', status: 'ready', assignee: hidden }); const old = kanban.task({ title: 'Old', status: 'archived', assignee: profile });
    one.set(2, { join: `task:default:${secret.id}` }); const things = one.things(); const before = JSON.stringify([1, 2, 3, 4].map(one.node));
    const acts = [{ do: 'edit', id: id(1), task: 't_nowhere', title: 'New words' }, { do: 'edit', id: id(1), task: old.id }, { do: 'edit', id: id(1), task: secret.id }, { do: 'edit', id: id(2), task: task.id }, { do: 'edit', id: 'root', task: task.id }, { do: 'edit', id: id(4), task: task.id }, { do: 'add', kind: 'note', title: 'x', task: task.id },
      { do: 'add', to: 'root', title: 'x', task: 'http://localhost:3000/c/acme/plan/c/b5425000-0000-4000-8000-000000000001' }, { do: 'add', to: 'root', title: 'x', task: `https://elsewhere.example/c/acme/work/kanban?card=${task.id}` }];
    const said = await one.change(acts, mona); assert.deepEqual(said.refused.map((/** @type {any} */ no) => no.reason), ['taskGone', 'taskGone', 'taskClosed', 'alreadyJoined', 'joinNotANode', 'joinNotANode', 'joinNotANode', 'taskInvalid', 'taskInvalid']);
    assert.equal(JSON.stringify([1, 2, 3, 4].map(one.node)), before); assert.equal(one.things(), things);
    // It names the Task that is there, by its title only to a person who may read it.
    assert.equal(said.refused[3].joined, `joined to a Task this person may not read [${secret.id}]`); assert.doesNotMatch(JSON.stringify(said), /Salaries/); assert.match((await one.change([acts[3]])).refused[0].joined, new RegExp(`^Task "Salaries": .* \\[${secret.id}\\]$`));
    // The person who may open it joins it. Without a person, it is enough that the Task is there.
    assert.equal((await one.change([{ do: 'edit', id: id(1), task: secret.id }])).refused, undefined); assert.deepEqual((await one.change([{ do: 'edit', id: id(3), task: 't_nowhere' }, { do: 'edit', id: id(3), task: task.id }], null)).refused.map((/** @type {any} */ no) => no.reason), ['taskGone']); assert.equal(one.node(3).join, `task:default:${task.id}`);
    // Who may only read the board joins nothing, and is given no key.
    const reader = database({ edits: false }); assert.equal((await reader.change([{ do: 'edit', id: id(1), task: task.id }])).error, 'whiteboardReadOnly'); assert.equal(keyIn(await reader.read(1)), undefined);
  } finally { await fake.close(); }
  // The Engine does not answer: that is not a Task that is gone.
  const one = database(); assert.deepEqual((await one.change([{ do: 'edit', id: id(1), task: 't_any' }])).refused.map((/** @type {any} */ no) => no.reason), ['taskUnread']); assert.equal(one.node(1).join, undefined);
});

test('a person\'s press, on one node or a branch, and an Agent\'s kanban_create with the key it read answer one Task, whoever is first; unjoined, the node has another key', async () => {
  const fake = await engineServing(company);
  try {
    const { kanban } = fake.settings; const one = database(); const db = one.page(omar); const words = { title: 'Flyers', description: '', assignee: `agent:${lead}`, line: null };
    const branch = (/** @type {number} */ n) => makeNodeTask(db, { company, person: omar, board: whiteboard, kanban: 'default', node: id(n), after: [], since: 0, ...words }, { store: db });
    const form = async (/** @type {number} */ n) => { const own = /** @type {any} */ (await nodeTaskKey(db, { company, board: whiteboard, node: id(n) })); return /** @type {any} */ (await makeCompanyCard(db, { company, person: omar, key: own.key, ...words }, { store: db })); };
    // The Agent first, then the form; the Task stays the Agent's.
    const key = keyIn(await one.read(1)); const made = kanbanCreate(kanban, { title: 'Print the flyers', assignee: profile, idempotency_key: key }); assert.equal(keyIn(await one.read(1, mona)), key, 'the same whoever asks');
    assert.deepEqual(await form(1), { state: 'alreadyMade', id: made.id }); assert.equal(kanban.tasks.length, 1); assert.deepEqual([one.rows, one.logged], [[], []]);
    // The branch's window joins the node to it, and the Agent is told so.
    assert.equal((await branch(1)).state, 'made'); assert.equal(one.node(1).join, `task:default:${made.id}`); assert.equal(kanban.tasks.length, 1); assert.match((await one.change([{ do: 'edit', id: id(1), task: made.id }])).refused[0].joined, new RegExp(made.id));
    // The form first, then the Agent, in two Runs.
    const theirs = await form(2); assert.equal(theirs.state, 'made'); const second = keyIn(await one.read(2)); for (let run = 0; run < 2; run += 1) assert.equal(kanbanCreate(kanban, { title: 'Posters', assignee: profile, idempotency_key: second }).id, theirs.id); assert.equal(kanban.tasks.length, 2); assert.deepEqual(one.rows.map(row => row.made_by), [omar]);
    // Unjoined by a person, as the page does it.
    one.set(1, { join: null, past: one.node(1).join }); const next = keyIn(await one.read(1)); assert.ok(next && next !== key); assert.notEqual(kanbanCreate(kanban, { title: 'Again', assignee: profile, idempotency_key: next }).id, made.id);
    assert.deepEqual(await nodeTaskKey(db, { company, board: whiteboard, node: root }), { state: 'invalid' }); assert.deepEqual(await nodeTaskKey(db, { company, board: whiteboard, node: id(77) }), { state: 'gone' }); assert.deepEqual(await nodeTaskKey(database({ edits: false }).page(omar), { company, board: whiteboard, node: id(1) }), { state: 'readOnly' });
  } finally { await fake.close(); }
});
