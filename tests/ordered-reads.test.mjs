import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { apart, pageFiles, savedBeside, treeReads, unorderedReads, waiting } from '../scripts/ordered-reads.mjs';

// The source of the "several reads" flaky shape (#4455, spec #2749): a screen that asks for its state more than once and
// draws each answer as it lands goes back in time when an older answer lands last. Every such read goes through one order
// (lib/read-order.ts, ADR 0063), and this fails naming the read that does not, its file and its line.
const reads = (files, options) => unorderedReads(new Map(Object.entries(files)), options).map(({ file, line, reads }) => `${file}:${line} ${reads}`);

test('a read a component draws as it lands is named, and one asked through an order is not', () => {
  const list = body => ({ 'app/list.tsx': `import { useState } from 'react';\nexport function List() {\n${body}\n}` });
  assert.deepEqual(reads(list(` useEffect(()=>{ void fetch('/api/list').then(r=>r.json()).then(setRows); },[]);`)), [`app/list.tsx:3 fetch('/api/list')`]);
  // A flag of its own drops an answer after the part has gone, and still draws two answers in whichever order they land.
  assert.deepEqual(reads(list(` useEffect(()=>{ let live=true; void fetch('/api/list',{cache:'no-store'}).then(rows=>{ if(live) setRows(rows); }); return ()=>{ live=false; }; },[]);`)), [`app/list.tsx:3 fetch('/api/list')`]);
  assert.deepEqual(reads(list(` useEffect(()=>reads.ask(signal=>fetch('/api/list',{signal}).then(r=>r.json()),setRows),[reads]);`)), []);
  assert.deepEqual(reads(list(` const load=async()=>{ const taken=await reads.take(()=>fetch('/api/list')); if(taken?.answer) setRows(taken.answer); };`)), []);
});

test('a component\'s own function that reads is no read outside an order while each call of it is inside one', () => {
  const list = body => ({ 'app/list.tsx': `export function List() { const load=async signal=>{ const answer=await fetch('/api/list',{signal}); return answer.json(); }; ${body} }` });
  assert.deepEqual(reads(list(`useEffect(()=>reads.ask(load,setRows)); const again=()=>reads.ask(signal=>load(signal),setRows);`)), []);
  assert.deepEqual(reads(list(`useEffect(()=>reads.ask(load,setRows)); const again=async()=>setRows(await load());`)), [`app/list.tsx:1 fetch('/api/list')`]);
});

test('a write is no read, whatever its method is called', () => {
  assert.deepEqual(reads({ 'app/list.tsx': `export function List() { const save=method=>fetch('/api/list',{method,body:''}); void fetch('/api/list',{method:'DELETE'}); }` }), []);
});

test('a module\'s own function that hands an answer back is a read where a component calls it, in another file too', () => {
  const files = call => ({
    'app/runs.ts': `export async function readRuns(agent) { const answer=await fetch(\`/api/runs?agent=\${agent}\`); return answer.json(); }`,
    'app/agent.tsx': `import { readRuns as runsOf } from './runs';\nexport default function Agent() {\n ${call}\n}`,
  });
  assert.deepEqual(reads(files(`useEffect(()=>{ void runsOf(agent).then(setRuns); });`)), ['app/agent.tsx:3 runsOf(…)']);
  assert.deepEqual(reads(files(`useEffect(()=>reads.ask(()=>runsOf(agent),setRuns));`)), []);
  // A helper that takes its method reads only where it is given none, or GET.
  const helper = call => ({ 'app/addon.ts': `export async function addon(method,path) { return fetch(path,{method}); }`, 'app/bell.tsx': `import { addon } from '@/app/addon';\nexport function Bell() { ${call} }` });
  assert.deepEqual(reads(helper(`void addon('PUT','notes/1');`)), []);
  assert.deepEqual(reads(helper(`void addon('GET','notes').then(setNotes);`)), ['app/bell.tsx:2 addon(…)']);
});

test('an owner that numbers its reads and asks the order before it draws is not named', () => {
  assert.deepEqual(reads({ 'app/chat.ts': `export function useChat() { const load=()=>{ const mine=order.next(); void fetch('/api/chat').then(rows=>{ if(order.draw(mine)) set(rows); }); }; }` }), []);
  // One read it orders hides no other of the same screen.
  assert.deepEqual(reads({ 'app/chat.ts': `export function useChat() { const load=()=>{ const mine=order.next(); void fetch('/api/chat').then(rows=>{ if(order.draw(mine)) set(rows); }); }; void fetch('/api/names').then(setNames); }` }), [`app/chat.ts:1 fetch('/api/names')`]);
  assert.deepEqual(reads({ 'app/chat.ts': `export function useChat() { const mine=++asked.current; void fetch('/api/chat').then(rows=>{ if(mine===asked.current) set(rows); }); }` }), [`app/chat.ts:1 fetch('/api/chat')`]);
});

test('on the Plan board\'s page each read of its API is asked through an order', () => {
  const page = text => reads({ 'addons/plan-board/public/page/rules.js': text }, { page: true });
  assert.deepEqual(page(`export async function load() { rules = await api('GET', 'rules'); draw(); }`), [`addons/plan-board/public/page/rules.js:1 api('GET', 'rules')`]);
  assert.deepEqual(page(`export const load = () => ruleReads.ask(() => api('GET', 'rules'), read => { rules = read; draw(); }); export const add = () => api('POST', 'rules', {});`), []);
  // A read of gtmworks's own, and one a module makes as it loads, are reads of the page too.
  assert.deepEqual(page(`const open = () => { fetch('/api/whats-new').then(show); }; if (list) api('GET', 'saved').then(draw);`), [`addons/plan-board/public/page/rules.js:1 fetch('/api/whats-new')`, `addons/plan-board/public/page/rules.js:1 api('GET', 'saved')`]);
});

test('no screen of the tree draws a read outside an order, but the ones still waiting to be moved, a list that only shrinks', () => {
  const found = treeReads(), before = waiting();
  const more = found.filter(({ file }) => !before.includes(file))
    .map(({ file, line, reads }) => `${file}:${line}: ${reads.slice(0, 120)}: ask it through the screen's order (\`reads.ask\` of lib/read-order.ts, or \`useReads()\` of app/settled.tsx; page/read-order.js on the Plan board), so an older answer never replaces a newer one`);
  assert.deepEqual(more, []);
  assert.deepEqual(before.filter(file => !found.some(one => one.file === file)), [], 'every read of these is asked through an order: take them out of scripts/ordered-reads-waiting.json');
});

test('a change of the board the Plan board\'s page holds is saved by the board\'s own write, so no read on its way takes it back', () => {
  const page = text => savedBeside(new Map([['page/star.js', text]])).map(({ file, line, reads }) => `${file}:${line} ${reads}`);
  // #4455: the star was drawn on the board and saved beside its writes, and a read asked before the press drew it back.
  assert.deepEqual(page("export function star() {\n held.board.you.starred = true;\n api('PUT', `boards/${id}/star`, {});\n}"), ['page/star.js:3 api(\'PUT\', `boards/${id}/star`)']);
  assert.deepEqual(page("export function star() { held.board.you.starred = true; write('PUT', `boards/${id}/star`, {}); }"), []);
  // A save that changes no part of the board held is nobody's to order.
  assert.deepEqual(page("export function view() { held.view = 'table'; api('PUT', `boards/${id}/view`, {}); }"), []);
  assert.deepEqual(savedBeside(pageFiles()).map(({ file, line, reads }) => `${file}:${line}: ${reads}: save it with \`write\` of page/board.js, which a read of the board on its way asks about`), []);
});

test('each read kept apart from the orders is still there, with its reason', () => {
  for (const [place, why] of Object.entries(apart)) {
    assert.ok(why.length > 20, `${place} says why no screen draws it`);
    const [, file, by, words] = /^([^#:]+)(#|: )(.+)$/s.exec(place) ?? [];
    assert.ok(file && existsSync(file), `${place} names a file`);
    assert.ok(readFileSync(file, 'utf8').includes(by === '#' ? `function ${words}` : words) || readFileSync(file, 'utf8').includes(`const ${words}`), `${place} is no longer in ${file}: take its line out of scripts/ordered-reads.mjs`);
  }
});
