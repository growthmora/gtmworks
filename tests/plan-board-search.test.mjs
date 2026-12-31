import assert from 'node:assert/strict';
import test from 'node:test';
import { searchOf } from '../addons/plan-board/search-query.mjs';

// #1390: a search as typed, read into its words, its operators and its sort.

const terms=(/** @type {string} */ typed)=>searchOf(typed).terms.map(term=>`${term.not?'-':''}${term.op}=${term.value}`);

test('words and quoted phrases are words; each operator of the search is read with its value (#1390)',()=>{
 assert.deepEqual(terms('reel   "launch plan" advert'),['text=reel','text=launch plan','text=advert']);
 assert.deepEqual(terms('@me @"Mona Reviewer" #Video #green_bold board:Alpha list:"In review"'),
  ['member=me','member=Mona Reviewer','label=video','label=green_bold','board=Alpha','list=In review']);
 assert.deepEqual(terms('name:reel description:hook checklist:caption comment:"looks good"'),['name=reel','description=hook','checklist=caption','comment=looks good']);
 assert.deepEqual(terms('has:attachments has:Description has:cover has:members has:stickers has:checklists has:comments'),
  ['has=attachments','has=description','has=cover','has=members','has=stickers','has=checklists','has=comments']);
 assert.deepEqual(terms('due:day due:week due:month due:overdue due:complete due:incomplete due:14 created:week edited:3 is:archived is:starred is:open'),
  ['due=day','due=week','due=month','due=overdue','due=complete','due=incomplete','due=14','created=week','edited=3','is=archived','is=starred','is=open']);
 assert.deepEqual(terms('member:Mona label:Video label:red is:complete is:incomplete'),['member=Mona','label=video','label=red','is=complete','is=incomplete']);
 assert.deepEqual(terms('-#Urgent -@me -has:cover -"old plan" -word'),['-label=urgent','-member=me','-has=cover','-text=old plan','-text=word']);
});

test('the sort is read, edited by default; what is not understood is kept to tell and finds nothing (#1390)',()=>{
 assert.equal(searchOf('reel').sort,'edited');
 assert.equal(searchOf('reel sort:due').sort,'due');
 assert.equal(searchOf('sort:created').sort,'created');
 const read=searchOf('due:tomorrow has:votes is:closed sort:name created:99999 board: @ # reel');
 assert.deepEqual(read.unknown,['due:tomorrow','has:votes','is:closed','sort:name','created:99999','board:','@','#']);
 assert.deepEqual(read.terms.map(term=>term.value),['reel']);
 // A word with a colon that names no operator is a word as typed.
 assert.deepEqual(terms('time:10am https://example.com'),['text=time:10am','text=https://example.com']);
 assert.deepEqual(searchOf(''),{terms:[],sort:'edited',unknown:[]});
 assert.deepEqual(searchOf(undefined),{terms:[],sort:'edited',unknown:[]});
});

test('a search too long, or of too many terms, is refused (#1390)',()=>{
 assert.throws(()=>searchOf('a'.repeat(501)),{status:400,reason:'searchTooLong'});
 assert.throws(()=>searchOf(Array.from({length:21},(_,index)=>`w${index}`).join(' ')),{status:400,reason:'searchTooLong'});
 assert.equal(searchOf(Array.from({length:20},(_,index)=>`w${index}`).join(' ')).terms.length,20);
});
