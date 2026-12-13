import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// #2992 (was #2935): whether the page has hydrated is one hook, `useHydrated()` in lib/hydrated.ts, and a store that reads
// another value the browser alone knows uses the no-op subscribe it exports. No file writes its own copy of either.
const sources=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
 const path=join(dir,entry.name);
 if(entry.isDirectory()) return entry.name==='node_modules'?[]:sources(path);
 return /\.(tsx?|mjs)$/.test(entry.name)?[path]:[];
});

test('no file but lib/hydrated.ts writes the no-op subscribe or the hydrated store', () => {
 const copies=[];
 for(const file of ['app','lib','components','addons'].flatMap(sources)) {
  if(file===join('lib','hydrated.ts')) continue;
  const text=readFileSync(file,'utf8');
  if(/\(\)\s*=>\s*\(\)\s*=>\s*\{\s*\}/.test(text)) copies.push(`${file}: a no-op subscribe`);
  if(/useSyncExternalStore\([^)]*,\s*\(\)\s*=>\s*(true|false)\s*,\s*\(\)\s*=>\s*(true|false)\s*\)/.test(text)) copies.push(`${file}: a hydrated store`);
 }
 assert.deepEqual(copies,[],'use useHydrated() or noChange from lib/hydrated.ts');
});

test('lib/hydrated.ts exports the hook and the subscribe', () => {
 const text=readFileSync('lib/hydrated.ts','utf8');
 assert.match(text,/export const useHydrated=/);
 assert.match(text,/export const noChange=/);
});
