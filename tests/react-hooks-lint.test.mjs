import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { ESLint } from 'eslint';
import next from 'eslint-config-next/core-web-vitals';

// #2750: every rule of the installed eslint-plugin-react-hooks fails `npm run lint` (eslint.config.mjs), so a hook with a
// missing dependency, a render that sets state or a callback that changes every render is refused in seconds, not found a
// week later as a flaky test (#2225). A violation whose fix is not mechanical keeps an inline disable comment, and the
// baseline (tests/react-hooks-baseline.json: file → rule → number of comments) lists them all: a comment the baseline does
// not hold fails here, and so does a baseline entry the code no longer has, so the baseline only shrinks (the pattern of
// tests/test-ports.test.mjs). Fix a violation, delete its comment, and lower or remove its line in the baseline.
const roots = ['app', 'components', 'lib', 'scripts', 'tests'];
const rootFiles = ['middleware.ts'];
const sources = /\.(?:tsx?|mjs|jsx?)$/;
const files = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
 const path = `${dir}/${entry.name}`;
 return entry.isDirectory() ? files(path) : sources.test(entry.name) ? [path] : [];
}).sort();
const own = 'tests/react-hooks-lint.test.mjs';

/** The rules a file's disable comments name, as `rule → count`; a comment naming no rule disables all of them (`*`), and a
 * `/* eslint rule: off *\/` comment is the same as a disable. */
const disabled = text => {
 const found = {};
 const add = name => { found[name] = (found[name] ?? 0) + 1; };
 for (const line of text.split('\n')) {
  const directive = /eslint-disable(?:-next-line|-line)?(?![\w-])(.*)$/.exec(line);
  if (directive) {
   const names = directive[1].split(/\s--\s|\*\//)[0].split(',').map(name => name.trim()).filter(Boolean);
   if (!names.length) add('*');
   for (const name of names) if (name.startsWith('react-hooks/')) add(name);
  }
  for (const set of line.matchAll(/\/\*\s*eslint\s+([^*]*)\*\//g)) {
   for (const [, name] of set[1].matchAll(/(react-hooks\/[\w-]+)\s*:\s*(?:0|["']?off["']?)/g)) add(name);
  }
 }
 return found;
};
const present = (read, list) => Object.fromEntries(list.flatMap(file => {
 const found = disabled(read(file));
 return Object.keys(found).length ? [[file, found]] : [];
}));
/** What the baseline does not hold (a comment added) and what it holds that the code no longer has (a comment removed). */
const drift = (found, baseline) => {
 const grown = [], stale = [];
 for (const file of new Set([...Object.keys(found), ...Object.keys(baseline)])) {
  for (const rule of new Set([...Object.keys(found[file] ?? {}), ...Object.keys(baseline[file] ?? {})])) {
   const now = found[file]?.[rule] ?? 0, held = baseline[file]?.[rule] ?? 0;
   if (now > held) grown.push(`${file}: ${now - held} more disable of ${rule} than the baseline holds`);
   if (now < held) stale.push(`${file}: the baseline holds ${held - now} disable of ${rule} that is gone`);
  }
 }
 return { grown, stale };
};

test('a disable comment of a react-hooks rule, a blanket disable and an eslint comment turning one off are all counted', () => {
 const sample = [
  `useEffect(()=>{},[]); // ${'eslint-disable'}-line react-hooks/exhaustive-deps -- once`,
  `// ${'eslint-disable'}-next-line @next/next/no-img-element, react-hooks/refs, react-hooks/purity`,
  `/* ${'eslint-disable'} */`,
  `/* ${'eslint'} react-hooks/set-state-in-effect: "off" */`,
  `// ${'eslint-disable'}-next-line @next/next/no-img-element -- the picture`,
 ].join('\n');
 assert.deepEqual(disabled(sample), { 'react-hooks/exhaustive-deps': 1, 'react-hooks/refs': 1, 'react-hooks/purity': 1, '*': 1, 'react-hooks/set-state-in-effect': 1 });
});

test('a comment the baseline lacks and a baseline entry the code lost are both named', () => {
 const baseline = { 'app/a.tsx': { 'react-hooks/exhaustive-deps': 2 }, 'app/gone.tsx': { 'react-hooks/refs': 1 } };
 const found = { 'app/a.tsx': { 'react-hooks/exhaustive-deps': 3 }, 'app/new.tsx': { 'react-hooks/purity': 1 } };
 assert.deepEqual(drift(found, baseline), {
  grown: ['app/a.tsx: 1 more disable of react-hooks/exhaustive-deps than the baseline holds', 'app/new.tsx: 1 more disable of react-hooks/purity than the baseline holds'],
  stale: ['app/gone.tsx: the baseline holds 1 disable of react-hooks/refs that is gone'],
 });
 assert.deepEqual(drift(baseline, baseline), { grown: [], stale: [] });
});

test('no react-hooks rule is switched off beyond the baseline, and the baseline holds nothing the code lost', () => {
 const baseline = JSON.parse(readFileSync('tests/react-hooks-baseline.json', 'utf8'));
 const found = present(file => readFileSync(file, 'utf8'), [...roots.flatMap(files), ...rootFiles].filter(file => file !== own));
 const { grown, stale } = drift(found, baseline);
 assert.deepEqual(grown, [], 'fix the violation, or (when the fix is not mechanical) add the comment to tests/react-hooks-baseline.json with the reason beside it in the code');
 assert.deepEqual(stale, [], 'lower or remove these lines in tests/react-hooks-baseline.json');
});

// The rules the lint leaves out: the compiler reporting a piece of syntax it does not handle yet is no fault of the code.
const compilerLimits = ['todo', 'invariant'];
const eslint = new ESLint({ cwd: process.cwd() });

test('every rule of the installed plugin is an error, but the compiler\'s own limits', async () => {
 const hooks = next.find(config => config.plugins?.['react-hooks']).plugins['react-hooks'];
 const config = await eslint.calculateConfigForFile('app/sample.tsx');
 const wrong = Object.keys(hooks.rules).filter(rule => !compilerLimits.includes(rule) && config.rules[`react-hooks/${rule}`]?.[0] !== 2);
 assert.deepEqual(wrong, [], 'these rules of eslint-plugin-react-hooks are not errors in eslint.config.mjs');
 assert.deepEqual(compilerLimits.filter(rule => config.rules[`react-hooks/${rule}`]?.[0] === 2), []);
});

// A violation of each kind, as the component a person might write; each must come back as an error of its rule.
const violations = {
 'rules-of-hooks': `import { useState } from 'react';\nexport function A({on}:{on:boolean}) { if(on) { useState(0); } return null; }`,
 'exhaustive-deps': `import { useEffect } from 'react';\nexport function A({id}:{id:string}) { useEffect(()=>{ console.log(id); },[]); return null; }`,
 'set-state-in-render': `import { useState } from 'react';\nexport function A() { const [n,setN]=useState(0); setN(n+1); return <p>{n}</p>; }`,
 'set-state-in-effect': `import { useEffect, useState } from 'react';\nexport function A({v}:{v:number}) { const [n,setN]=useState(0); useEffect(()=>{ setN(v); },[v]); return <p>{n}</p>; }`,
 refs: `import { useRef } from 'react';\nexport function A() { const r=useRef(0); return <p>{r.current}</p>; }`,
 purity: `export function A() { return <p>{Math.random()}</p>; }`,
 'static-components': `export function A() { const B=()=><p/>; return <B/>; }`,
 globals: `let n=0;\nexport function A() { n=1; return <p>{n}</p>; }`,
 'error-boundaries': `export function A() { try { return <B/>; } catch { return null; } }\nfunction B() { return null; }`,
 'memo-dependencies': `import { useMemo } from 'react';\nexport function A({a,b}:{a:number,b:number}) { const v=useMemo(()=>a,[a,b]); return <p>{v}</p>; }`,
 'callback changing every render': `import { useEffect } from 'react';\nexport function A({id}:{id:string}) { const read=()=>id; useEffect(()=>{ read(); },[read]); return null; }`,
};

for (const [kind, code] of Object.entries(violations)) {
 test(`a ${kind} violation fails the lint`, async () => {
  const [result] = await eslint.lintText(code, { filePath: 'app/sample.tsx' });
  const hooks = result.messages.filter(message => message.ruleId?.startsWith('react-hooks/'));
  assert.ok(hooks.length, `no react-hooks rule reported ${kind}`);
  assert.ok(hooks.every(message => message.severity === 2), 'a react-hooks rule reported only a warning');
  assert.ok(result.errorCount > 0);
 });
}

test('a hook written correctly passes', async () => {
 const code = `import { useEffect, useState } from 'react';\nexport function A({id}:{id:string}) { const [n,setN]=useState(0); useEffect(()=>{ const t=setTimeout(()=>setN(id.length),0); return ()=>clearTimeout(t); },[id]); return <p>{n}</p>; }`;
 const [result] = await eslint.lintText(code, { filePath: 'app/sample.tsx' });
 assert.deepEqual(result.messages.filter(message => message.ruleId?.startsWith('react-hooks/')), []);
});
