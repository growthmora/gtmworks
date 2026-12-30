import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readCatalogues } from '../addons/plan-board/messages.mjs';
import { catalogues } from '../addons/plan-board/pages.mjs';

// The Plan board's words are a catalogue per area (#1821), addons/plan-board/messages/<area>.en.json, read together when
// the Add-on starts: each word is said once in the whole Add-on, in English, the interface's one language (ADR 0070).

test('the Plan board\'s catalogues say each word once, in English (#1821, ADR 0070)',()=>{
 const {faults}=readCatalogues('addons/plan-board/messages');
 assert.deepEqual(faults,[]);
 assert.deepEqual(Object.keys(catalogues),['en']);
 assert.ok(Object.keys(catalogues.en).length>800,`${Object.keys(catalogues.en).length} words`);
 for(const [key,value] of Object.entries(catalogues.en)) assert.ok(value.trim(),`${key} says nothing`);
});

test('a word said twice, in one file or two areas, or a catalogue in another language, is a fault (#1821, ADR 0070)',()=>{
 const folder=mkdtempSync(join(tmpdir(),'plan-board-messages-'));
 try {
  const write=(/** @type {string} */ name,/** @type {string} */ text)=>writeFileSync(join(folder,name),text);
  write('lists.en.json','{"addList":"Add a list","listName":"List name"}');
  write('lists.ar.json','{"addList":"Add a list too","listName":"The name of it"}');
  write('cards.en.json','{"addList":"Add a list again","cardName":"Card title","cardName":"Card title twice"}');
  write('board.en.json','{"boardName":"Board name","count":3}');
  write('Notes.json','{}');
  const {faults,catalogues:read}=readCatalogues(folder);
  assert.deepEqual(faults.sort(),[
   'Notes.json is not named <area>.en.json: the interface is English only (ADR 0070)',
   'addList is in both cards and lists',
   'cardName is twice in cards.en.json',
   'count of board is not a sentence',
   'lists.ar.json is not named <area>.en.json: the interface is English only (ADR 0070)',
  ].sort());
  assert.equal(read.en.listName,'List name');
 } finally { rmSync(folder,{recursive:true,force:true}); }
});

test('a word whose key an object already has, as constructor, is read as any other word (#1821)',()=>{
 const folder=mkdtempSync(join(tmpdir(),'plan-board-messages-'));
 try {
  const write=(/** @type {string} */ name,/** @type {string} */ text)=>writeFileSync(join(folder,name),text);
  write('lists.en.json','{"constructor":"Built by","toString":"As words"}');
  const {faults,catalogues:read}=readCatalogues(folder);
  assert.deepEqual(faults,[]);
  assert.equal(read.en.constructor,'Built by');
  assert.equal(read.en.toString,'As words');
 } finally { rmSync(folder,{recursive:true,force:true}); }
});
