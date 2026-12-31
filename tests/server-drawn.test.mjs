import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { pullState } from '../scripts/blocking-calls.mjs';
import { SERVER_DRAWN, readsForItself, serverDrawn, serverDrawnFaults, treeActions, treePages } from '../scripts/server-drawn.mjs';

// #5794 (ADR 0115): screens move to the Device app one at a time, so a new page that reads for itself, or a new server action
// the API does not answer, is refused; tests/server-drawn.json holds today's, and only shrinks.
registerHooks({ resolve: (specifier, context, next) => specifier === 'server-only' ? { url: 'data:text/javascript,', shortCircuit: true }
  : next(context.parentURL?.includes('/lib/device-actions') && specifier.startsWith('./') ? `${specifier}.ts` : specifier, context) });
const { deviceActions } = await import('../lib/device-actions.ts');
const answered = Object.keys(deviceActions);

const ownRead = "import { supabase } from '@/lib/supabase';\nexport default async function Reports() { const db=await supabase(); return <p>{(await db.from('reports').select()).data?.length}</p>; }";
const moved = "import { drawnFrom } from '@/lib/screen-read';\nimport { reportsScreen } from './screen-read';\nexport default async function Reports({params}) { const {slug}=await params; return <p>{drawnFrom(await reportsScreen({slug})).data.count}</p>; }";
const page = 'app/c/[slug]/reports/page.tsx', actionFile = 'app/report-actions.ts';
const none = { pages: [], actions: {}, stays: {} };
/** The faults of a stand-in tree. @param {object} tree */
const faults = tree => serverDrawnFaults({ pages: new Map(), actions: [], answered: [], listed: none, ...tree });

test('a new page that reads for itself and a new action the API does not answer are refused, each with the part of the docs that says how to build it', () => {
  const pages = treePages([page], () => ownRead);
  const actions = treeActions([actionFile], () => "// Reports\n'use server';\nexport const sendReport=async()=>{};\nexport async function dropReport() {}");
  assert.deepEqual(faults({ pages, actions, answered: ['dropReport'] }), [
    `${page}: the server draws this screen from reads of its own, and no new one is added. Read it through a ScreenRead, so that the Device app can open it: docs/agents/screen-reads.md, "In this order"`,
    `${actionFile}: the API does not answer the server action sendReport, so the Device app cannot call it: docs/agents/screen-reads.md, "A new server action"`,
  ]);
  assert.deepEqual(faults({ pages: treePages([page], () => moved), actions, answered: ['sendReport', 'dropReport'] }), []);
  // An exported function that says 'use server' itself is an action too; one that is not exported is not.
  assert.deepEqual(treeActions(['app/x.tsx'], () => "export async function one() { 'use server'; }\nexport const two=async()=>{ 'use server'; };\nasync function three() { 'use server'; }\nexport const four=()=>'use server';").map(([name]) => name), ['one', 'two']);
  // A second action of an answered name does not pass for the first.
  assert.deepEqual(faults({ actions: [['sendReport', 'app/other-actions.ts'], ['sendReport', actionFile]], answered: ['sendReport'] }),
    [`app/other-actions.ts: ${actionFile} has a server action named sendReport too, and the API answers one of a name: give it another name`]);
});

test('a page or an action that moved, or is gone, and still stands on the list is refused', () => {
  const listed = { ...none, pages: [page, 'app/c/[slug]/old/page.tsx'], actions: { sendReport: 'Reports', oldAction: 'Reports' } };
  assert.deepEqual(faults({ listed, pages: treePages([page], () => moved), actions: [['sendReport', actionFile]], answered: ['sendReport'] }), [
    `${page}: it no longer reads for itself and is still in ${SERVER_DRAWN}: remove its line`,
    `app/c/[slug]/old/page.tsx: it is gone and is still in ${SERVER_DRAWN}: remove its line`,
    `sendReport: this server action is answered by the API and is still in ${SERVER_DRAWN}: remove its line`,
    `oldAction: this server action is gone and is still in ${SERVER_DRAWN}: remove its line`,
  ]);
});

test('a line the base did not hold is refused, and so is a comparison that could not be made', () => {
  const listed = { ...none, pages: [page], actions: { sendReport: 'Reports' } };
  const tree = { listed, pages: new Map([[page, true]]), actions: [['sendReport', actionFile]] };
  assert.deepEqual(faults(tree), []);
  assert.deepEqual(faults({ ...tree, wasListed: listed }), []);
  const grown = faults({ ...tree, wasListed: none });
  assert.equal(grown.length, 2);
  for (const fault of grown) assert.match(fault, /the list only shrinks: docs\/agents\/screen-reads\.md/);
  assert.deepEqual(faults({ error: 'no base' }), ['no base']);
  // The base's list is this one, read from the commit the pull request is compared with.
  const state = pullState('a'.repeat(40), args => args[0] === 'show' ? (assert.equal(args[1], `${'a'.repeat(40)}:${SERVER_DRAWN}`), JSON.stringify(none)) : '', SERVER_DRAWN);
  assert.deepEqual(state.wasListed, none);
});

test('what stays drawn by the server is no screen of a Company, stands in the tree and says why', () => {
  const stays = { [page]: 'a reason', 'app/gone/page.tsx': 'a reason', 'app/sign-in/page.tsx': ' ' };
  const found = faults({ listed: { ...none, stays }, pages: new Map([[page, true], ['app/sign-in/page.tsx', true]]) });
  assert.deepEqual(found.map(fault => fault.split(': ')[0]), [page, 'app/gone/page.tsx', 'app/sign-in/page.tsx']);
});

test('a page reads for itself unless it draws from a screen read alone, or only sends an old address on', () => {
  const head = "import { drawnFrom } from '@/lib/screen-read';\nimport { headers } from 'next/headers';\nimport { frame, section } from './home-read';\nimport { extra } from '@/lib/extra';\nimport { redirect } from 'next/navigation';\nimport { use } from 'react';\n";
  const reads = (/** @type {string} */ body) => readsForItself(`${head}export default async function Page({params,searchParams}) { ${body} }`);
  assert.equal(reads('const [a,b]=await Promise.all([frame().then(read=>{ extra(); return read; }),section()]); await headers(); return <p>{drawnFrom(a).data}{drawnFrom(b).data}</p>;'), false);
  assert.equal(reads('const {slug}=await params; redirect(`/c/${slug}/conversations`);'), false);
  // A read of its own beside the screen read, alone, in a list, behind a choice or in a component of the same file.
  for (const own of ['await extra()', 'await Promise.all([frame(),extra()])', 'await (params?extra():null)', 'await (params&&extra())', 'await extra().catch(()=>null)', "await fetch('/x')", 'await (extra() as any)', 'await extra()!', 'await frame().then(()=>extra())', 'await frame().then(()=>{ return extra(); })', 'use(extra())', 'await (async()=>{ await extra(); })()'])
    assert.equal(reads(`const a=drawnFrom(await frame()); const b=${own}; return <p>{a.data}{b}</p>;`), true, own);
  // One started first and awaited later, and one awaited as it comes.
  for (const own of ['const p=extra(); await p;', 'const l=[extra()]; await Promise.all(l);', 'for await (const x of extra()) {}']) assert.equal(reads(`const a=drawnFrom(await frame()); ${own} return <p>{a.data}</p>;`), true, own);
  assert.equal(reads('const later=frame(), {rest}=drawnFrom(await later); return <p>{await rest}</p>;'), false);
  assert.equal(readsForItself(moved.replace('{ drawnFrom }', '{ drawnFrom as draw }').replace('drawnFrom(await', 'draw(await')), false);
  // The database reached with no await of its own, and a screen read named from the root.
  assert.equal(readsForItself(`import { supabase } from '@/lib/supabase';\n${moved}`), true);
  assert.equal(readsForItself(moved.replace('./screen-read', '@/app/c/[slug]/reports/screen-read')), false);
  // Reads hidden in what the page draws, a page that is another file's, and one that redirects some and draws for the rest.
  assert.equal(reads('return <Reports/>;'), true);
  assert.equal(readsForItself("export { default } from './reports';"), true);
  assert.equal(reads("if(!params) redirect('/sign-in'); return <p/>;"), true);
});

test('the app holds no page that reads for itself and no action the API does not answer past the lists', t => {
  const pages = treePages(), actions = treeActions(), listed = serverDrawn();
  assert.ok(pages.size > 20 && actions.length > 30, 'the pages and the actions were found');
  assert.deepEqual(serverDrawnFaults({ pages, actions, answered, listed, ...pullState(undefined, undefined, SERVER_DRAWN) }), []);
  t.diagnostic(`drawn by the server from their own reads: ${listed.pages.length} pages; not answered by the API: ${Object.keys(listed.actions).length} actions`);
});
