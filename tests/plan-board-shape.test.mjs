import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { visitorPath } from '../addons/plan-board/contract.mjs';

// The Plan board Add-on's code is a file per area (#1701): two tickets that change two areas never edit one file, so one's
// merge leaves the other's pull request without a conflict. A file past 600 lines holds more than one area; split it
// along addons/plan-board/README.md's map. Its migrations and its message catalogues are lists, not code, and are left out,
// and so is its part of the design system (DESIGN.md, ADR 0053, #2524): a list of tokens and components that the
// ticket on a Plan board look edits, and that no other area's ticket does.
const root='addons/plan-board';
const longest=600;
const skipped=new Set(['migrations','messages','node_modules']);
const lists=new Set([`${root}/DESIGN.md`]);
/** @param {string} directory @returns {string[]} */
const files=directory=>readdirSync(directory,{withFileTypes:true}).flatMap(entry=>{
 if(entry.isDirectory()) return skipped.has(entry.name)&&directory===root?[]:files(`${directory}/${entry.name}`);
 return lists.has(`${directory}/${entry.name}`)?[]:[`${directory}/${entry.name}`];
});

/** A file's lines, its last counted whether or not it ends in a newline (#1772). @param {string} text */
const linesOf=text=>text.split('\n').length-(text===''||text.endsWith('\n')?1:0);

test('a file\'s lines are counted with its last, ended by a newline or not, so 601 lines with no final newline are too long (#1772)',()=>{
 const lines=(/** @type {number} */ count)=>Array.from({length:count},(_,at)=>`line ${at}`).join('\n');
 assert.equal(linesOf(`${lines(600)}\n`),600);
 assert.ok(linesOf(`${lines(600)}\n`)<=longest,'600 lines ending in a newline pass');
 assert.equal(linesOf(lines(601)),601);
 assert.ok(linesOf(lines(601))>longest,'601 lines with no final newline fail');
 assert.equal(linesOf(''),0);
 assert.equal(linesOf('x'),1);
});

test('no file of the Plan board Add-on, but its migrations, catalogues and design part, is longer than 600 lines (#1701)',()=>{
 const long=files(root).map(path=>({path,lines:linesOf(readFileSync(path,'utf8'))})).filter(file=>file.lines>longest);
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
