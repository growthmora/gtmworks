import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// The Shell is on every page of a Company, so what it imports is on every page too. It took two small providers from the
// composer's own file, and Home, Settings and the Activity log each downloaded and ran the whole composer, its voice, its
// microphone and its attachments (#4325). What it needs of them is in app/composer-place.tsx.
const fileOf=(from,asked)=>{
 const base=asked.startsWith('@/')?asked.slice(2):asked.startsWith('.')?join(dirname(from),asked):null;
 return base&&['','.tsx','.ts','.mjs','/index.tsx','/index.ts'].map(end=>base+end).find(path=>/\.(?:tsx|ts|mjs)$/.test(path)&&existsSync(path));
};
// What a file loads as it is loaded itself: a type leaves nothing in the build, and an `import()` loads later.
const imported=path=>[...readFileSync(path,'utf8').matchAll(/^(?:import|export)\s+(?!type\b)(?:[^;'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map(found=>fileOf(path,found[1])).filter(Boolean);
function reached(start) {
 const from=new Map([[start,null]]);
 for(const path of from.keys()) for(const next of imported(path)) if(!from.has(next)) from.set(next,path);
 return from;
}
const way=(from,path)=>{ const steps=[]; for(let at=path;at;at=from.get(at)) steps.unshift(at); return steps.join(' > '); };

test('the Shell loads nothing of the composer on a page that has none',()=>{
 // The walk itself: it follows a chat's page to the composer.
 assert.ok(reached('app/c/[slug]/chat/[[...agent]]/agent-chat.tsx').has('app/conversation-composer.tsx'));
 const from=reached('app/shell.tsx');
 assert.ok(from.has('app/composer-place.tsx'));
 for(const path of ['app/conversation-composer.tsx','app/composer-attachments.tsx','app/composer-mic.tsx','app/live-voice.tsx']) assert.ok(!from.has(path),way(from,path));
});
