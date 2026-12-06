import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import test from 'node:test';

// The Conversation's code is a file per concern (#1753): two tickets that change two concerns of a Turn never edit one
// file, so one's merge leaves the other's pull request without a conflict. A file past 600 lines holds more than one
// concern; split it along docs/conversation-code.md's map, which says where each concern lives.
const longest=600;
// The files #1753 split and the folders they were split into: the Engine side, the page, its stylesheets and the tests.
const places=[
 'lib/engine/turns.mjs','lib/engine/turns','lib/engine/handle.mjs',
 'lib/conversations.ts','lib/conversation-messages.ts','lib/conversation-messages',
 'app/c/[slug]/conversations/[id]/conversation.tsx','app/conversation-thread.tsx','app/conversation',
 'app/shell.css','app/shell','app/conversation.css',
 'tests/fake-hermes-socket.mjs','tests/fake-hermes-socket',
];
/** @param {string} path @returns {string[]} */
const files=path=>!existsSync(path)?[]:statSync(path).isDirectory()?readdirSync(path).flatMap(name=>files(`${path}/${name}`)):[path];
const turnsTests=readdirSync('tests').filter(name=>/^conversation-turns.*\.mjs$/.test(name)).map(name=>`tests/${name}`);
const all=[...places.flatMap(files),...turnsTests];

test('no file of the Conversation\'s code that #1753 split is longer than 600 lines',()=>{
 assert.ok(all.length>20,`${all.length} files`);
 // A last line with no newline after it counts too.
 const long=all.map(path=>{ const text=readFileSync(path,'utf8'); return {path,lines:text.split('\n').length-(text.endsWith('\n')?1:0)}; }).filter(file=>file.lines>longest);
 assert.deepEqual(long,[],`split each along docs/conversation-code.md: ${long.map(file=>`${file.path} (${file.lines} lines)`).join(', ')}`);
});

test('the map of where each concern of the Conversation lives names every file it holds, and the agents\' docs send a session there',()=>{
 const map=readFileSync('docs/conversation-code.md','utf8');
 // A file is named by its name, or with its folder when another file of the map shares its name (handle.mjs, turns.mjs).
 const name=path=>path.replace(/^.*\//,'');
 const shared=new Set(all.map(name).filter((each,at,names)=>names.indexOf(each)!==at));
 // Named whole: `reopen.mjs` does not name open.mjs.
 const named=word=>new RegExp(`(?<![\\w.-])${word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}(?![\\w-])`).test(map);
 const unnamed=all.filter(path=>!named(shared.has(name(path))?path.split('/').slice(-2).join('/'):name(path))&&!named(path));
 assert.deepEqual(unnamed,[],'name each in docs/conversation-code.md');
 assert.match(readFileSync('AGENTS.md','utf8'),/docs\/conversation-code\.md/);
 const guides=readdirSync('docs/agents').filter(file=>file.endsWith('.md')&&readFileSync(`docs/agents/${file}`,'utf8').includes('docs/conversation-code.md'));
 assert.ok(guides.length>0,'a guide under docs/agents/ sends a session to docs/conversation-code.md');
});
