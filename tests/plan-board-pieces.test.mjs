import assert from 'node:assert/strict';
import test from 'node:test';
import { channelOf, entriesOf } from '../addons/plan-board/public/pieces.mjs';

// #5556: cards said to be one piece on several channels are one entry on the Calendar while they are due at the same
// minute, and a piece is never read from a title.
const piece='90000000-0000-4000-8000-000000000001', other='90000000-0000-4000-8000-000000000002';
const card=(/** @type {string} */ id,/** @type {string} */ due,over={})=>({id,due,piece:/** @type {string|null} */(null),name:'Launch',number:1,...over});
const ids=(/** @type {{id:string}[][]} */ entries)=>entries.map(entry=>entry.map(one=>one.id));

test('joined cards due at the same minute are one entry, due at two times they are two, and cards of one title that nobody joined stay apart (#5556)',()=>{
 const at='2027-01-14T10:00:00.000Z';
 assert.deepEqual(ids(entriesOf([card('a',at,{piece}),card('x',at),card('b',at,{piece}),card('y',at),card('c',at,{piece:other})])),[['a','b'],['x'],['y'],['c']]);
 // Seconds within the minute do not part them; the next minute does.
 assert.deepEqual(ids(entriesOf([card('a',at,{piece}),card('b','2027-01-14T10:00:59.000Z',{piece})])),[['a','b']]);
 assert.deepEqual(ids(entriesOf([card('a',at,{piece}),card('b','2027-01-14T10:01:00.000Z',{piece})])),[['a'],['b']]);
});

test('one moment written in two zones is one entry, and either side of midnight is two (#5556)',()=>{
 // 23:30 on the 14th in London is 01:30 on the 15th in Cairo: the same minute wherever it is read.
 assert.deepEqual(ids(entriesOf([card('a','2027-01-14T23:30:00Z',{piece}),card('b','2027-01-15T01:30:00+02:00',{piece})])),[['a','b']]);
 assert.deepEqual(ids(entriesOf([card('a','2027-01-14T23:59:00Z',{piece}),card('b','2027-01-15T00:00:00Z',{piece})])),[['a'],['b']]);
});

test('a card of a piece is named by the channels it was submitted for, or by its number and name (#5556)',()=>{
 assert.equal(channelOf({...card('a','',{piece}),channels:[{name:'Instagram',platform:'instagram'},{name:'Our page',platform:null}]}),'Instagram, Our page');
 assert.equal(channelOf({...card('a','',{piece}),channels:null,number:12}),'#12 Launch');
 assert.equal(channelOf({...card('a','',{piece}),number:null}),'Launch');
});
