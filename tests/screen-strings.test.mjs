import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// #714, ADR 0020: an Agent may publish and pay on its Screen when a Member asks, so the note of an older drawing, that
// any "Publish" or payment on the Screen stops and is handed over, and that the Agent never presses it on its own, is
// drawn nowhere. No catalogue holds it.
const note='Any “Publish” or payment on the screen stops and is handed to you. The Agent never presses it on its own.';
const terms=[/never presses/i,/payment on the screen stops/i];

test('the terms find the note\'s own words',()=>{
 for(const term of terms) assert.match(note,term);
});

test('no catalogue holds the line that an Agent never presses Publish or pays',()=>{
 const names=readdirSync('lib/messages',{recursive:true}).map(String).filter(name=>name.endsWith('.en.json'));
 assert.ok(names.length>0,'the scan sees the catalogues');
 const found=names.flatMap(name=>Object.entries(JSON.parse(readFileSync(`lib/messages/${name}`,'utf8')))
  .flatMap(([key,value])=>typeof value==='string'&&terms.some(term=>term.test(value))?[`${name}: ${key}: ${value}`]:[]));
 assert.deepEqual(found,[]);
});
