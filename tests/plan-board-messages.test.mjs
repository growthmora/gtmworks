import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readCatalogues } from '../addons/plan-board/messages.mjs';
import { catalogues } from '../addons/plan-board/pages.mjs';

// The Plan board's words are a catalogue per area (#1821), addons/plan-board/messages/<area>.<language>.json, read
// together when the Add-on starts: each word is said once in the whole Add-on, and in English and Egyptian Arabic both.

test('the Plan board\'s catalogues say each word once, in both languages (#1821)',()=>{
 const {faults}=readCatalogues('addons/plan-board/messages');
 assert.deepEqual(faults,[]);
 assert.deepEqual(Object.keys(catalogues.ar).sort(),Object.keys(catalogues.en).sort());
 assert.ok(Object.keys(catalogues.en).length>800,`${Object.keys(catalogues.en).length} words`);
 for(const language of /** @type {const} */(['en','ar'])) for(const [key,value] of Object.entries(catalogues[language])) assert.ok(value.trim(),`${key} in ${language} says nothing`);
});

test('a word said twice, in one file or two areas, or in one language alone, is a fault (#1821)',()=>{
 const folder=mkdtempSync(join(tmpdir(),'plan-board-messages-'));
 try {
  const write=(/** @type {string} */ name,/** @type {string} */ text)=>writeFileSync(join(folder,name),text);
  write('lists.en.json','{"addList":"Add a list","listName":"List name"}');
  write('lists.ar.json','{"addList":"ضيف ليستة","listName":"اسم الليستة"}');
  write('cards.en.json','{"addList":"Add a list again","cardName":"Card title","cardName":"Card title twice","onlyEnglish":"English alone"}');
  write('cards.ar.json','{"addList":"ضيف ليستة تاني","cardName":"عنوان الكارت","onlyArabic":"عربي بس"}');
  write('board.en.json','{"boardName":"Board name"}');
  write('Notes.json','{}');
  const {faults,catalogues:read}=readCatalogues(folder);
  assert.deepEqual(faults.sort(),[
   'Notes.json is not named <area>.en.json or <area>.ar.json',
   'addList is in both cards and lists',
   'board has no ar catalogue',
   'cardName is twice in cards.en.json',
   'onlyArabic of cards is in ar and not in en',
   'onlyEnglish of cards is in en and not in ar',
  ].sort());
  assert.equal(read.en.listName,'List name');
 } finally { rmSync(folder,{recursive:true,force:true}); }
});

test('a word whose key an object already has, as constructor, is read as any other: missing in one language is a fault, said in both is a word (#1821)',()=>{
 const folder=mkdtempSync(join(tmpdir(),'plan-board-messages-'));
 try {
  const write=(/** @type {string} */ name,/** @type {string} */ text)=>writeFileSync(join(folder,name),text);
  write('lists.en.json','{"constructor":"Built by","toString":"As words"}');
  write('lists.ar.json','{"constructor":"اتعمل بإيد"}');
  const {faults,catalogues:read}=readCatalogues(folder);
  assert.deepEqual(faults,['toString of lists is in en and not in ar']);
  assert.equal(read.en.constructor,'Built by');
  assert.equal(read.ar.constructor,'اتعمل بإيد');
 } finally { rmSync(folder,{recursive:true,force:true}); }
});
