import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { visitorPath } from '../addons/plan-board/contract.mjs';

// The Plan board Add-on's code is a file per area (#1701): two tickets that change two areas never edit one file, so one's
// merge leaves the other's pull request without a conflict. A file past 600 lines holds more than one area; split it
// along addons/plan-board/README.md's map. Its migrations and its message catalogues are lists, not code, and are left out.
const root='addons/plan-board';
const longest=600;
const skipped=new Set(['migrations','messages','node_modules']);
/** @param {string} directory @returns {string[]} */
const files=directory=>readdirSync(directory,{withFileTypes:true}).flatMap(entry=>{
 if(entry.isDirectory()) return skipped.has(entry.name)&&directory===root?[]:files(`${directory}/${entry.name}`);
 return [`${directory}/${entry.name}`];
});

test('no file of the Plan board Add-on, but its migrations and catalogues, is longer than 600 lines (#1701)',()=>{
 const long=files(root).map(path=>({path,lines:readFileSync(path,'utf8').split('\n').length-1})).filter(file=>file.lines>longest);
 assert.deepEqual(long,[],`split each along ${root}/README.md: ${long.map(file=>`${file.path} (${file.lines} lines)`).join(', ')}`);
});

test('the page\'s modules, one per area under public/page/, are the Add-on\'s own scripts a visitor is passed for, and nothing else is (#1701)',()=>{
 const modules=readdirSync(`${root}/public/page`);
 assert.ok(modules.length>10,`${modules.length} modules`);
 for(const name of modules) { assert.match(name,/^[a-z-]+\.js$/); assert.ok(visitorPath.test(`/page/${name}`),name); }
 // The Add-on's server code is not under public/: a top-level name of the page's files' shape (pages.mjs) is the missing
 // page (tests/plan-board-addon.test.mjs), and anything deeper the gate refuses.
 for(const path of ['/page/start.mjs','/page/a/b.js','/page/../app.mjs','/page/.js','/store/frame.mjs','/routes/boards.mjs']) assert.ok(!visitorPath.test(path),path);
});

test('every module of public/ a page\'s module imports is passed for a visitor too, or a public board\'s page never starts (#1392)',()=>{
 const imported=new Set(readdirSync(`${root}/public/page`).flatMap(name=>[...readFileSync(`${root}/public/page/${name}`,'utf8').matchAll(/from\s+'\.\.\/([^']+)'/g)].map(match=>match[1])));
 assert.ok(imported.has('workdays.mjs'),[...imported].join(', '));
 for(const name of imported) assert.ok(visitorPath.test(`/${name}`),name);
});
