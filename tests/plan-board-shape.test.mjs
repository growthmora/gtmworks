import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

// The Plan board Add-on's code is a file per area (#1701): two tickets that change two areas never edit one file, so one's
// merge leaves the other's pull request without a conflict. A file past 600 lines holds more than one area; split it
// along addons/plan-board/README.md's map. Its migrations and its message catalogues are lists, not code, and are left out.
const root='addons/plan-board';
const longest=600;
const left=new Set(['migrations','messages','node_modules']);
/** @param {string} directory @returns {string[]} */
const files=directory=>readdirSync(directory,{withFileTypes:true}).flatMap(entry=>{
 if(entry.isDirectory()) return left.has(entry.name)&&directory===root?[]:files(`${directory}/${entry.name}`);
 return [`${directory}/${entry.name}`];
});

test('no file of the Plan board Add-on, but its migrations and catalogues, is longer than 600 lines (#1701)',()=>{
 const long=files(root).map(path=>({path,lines:readFileSync(path,'utf8').split('\n').length-1})).filter(file=>file.lines>longest);
 assert.deepEqual(long,[],`split each along ${root}/README.md: ${long.map(file=>`${file.path} (${file.lines} lines)`).join(', ')}`);
});
