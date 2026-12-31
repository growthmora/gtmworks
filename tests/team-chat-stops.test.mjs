import { test } from 'node:test';
import assert from 'node:assert/strict';
import { namedStops, stopWindow } from '../lib/team-chat-stops.mjs';

// #2082, ADR 0041 item 7: who stopped a Team chat Turn is read through the row gtmworks keeps (the Member and the moment of the
// stop) and joined to the Engine's own line for the stopped Turn by the moment, since the Engine's stored row names no
// generation. Each line takes the nearest stop within the window, each stop one line.
const at=seconds=>new Date(Date.UTC(2026,11,11,10,0,0)+seconds*1000).toISOString();

test('a stopped Turn\'s line is named for the stop nearest in time, and a line with no stop near it has none',()=>{
 const named=namedStops([{id:1,at:at(10)},{id:2,at:at(500)},{id:3,at:at(2000)}],[{at:at(9),name:'Omar'},{at:at(498),name:'Nour'}]);
 assert.deepEqual([...named],[[1,'Omar'],[2,'Nour']]);
});

test('two stops close together are one each, in order, and a stop is never used twice',()=>{
 const named=namedStops([{id:7,at:at(20)},{id:8,at:at(40)}],[{at:at(21),name:'Omar'},{at:at(39),name:'Nour'}]);
 assert.deepEqual([...named],[[7,'Omar'],[8,'Nour']]);
 assert.deepEqual([...namedStops([{id:7,at:at(20)},{id:8,at:at(22)}],[{at:at(21),name:'Omar'}])],[],'a stop equally near two lines names neither (#2745)');
 assert.deepEqual([...namedStops([{id:7,at:at(20)},{id:8,at:at(24)}],[{at:at(21),name:'Omar'}])],[[7,'Omar']],'one stop names one line: the nearer');
});

test('a line no stop was kept for never takes the name of the stop beside it that belongs to the next line',()=>{
 // Line 1 was stopped from elsewhere (no row); line 2 is the Turn Omar stopped 5 s after it, and line 1 lies within the window of that stop too.
 assert.deepEqual([...namedStops([{id:1,at:at(0)},{id:2,at:at(60)}],[{at:at(61),name:'Omar'}])],[[2,'Omar']]);
});

test('the window is a minute and a half either side, a time or a name that is no time or name names nothing',()=>{
 assert.equal(stopWindow,90000);
 assert.deepEqual([...namedStops([{id:1,at:at(0)}],[{at:at(90),name:'Omar'}])],[[1,'Omar']]);
 assert.deepEqual([...namedStops([{id:1,at:at(0)}],[{at:at(91),name:'Omar'}])],[]);
 assert.deepEqual([...namedStops([{id:1,at:at(0)}],[{at:at(-90),name:'Omar'}])],[[1,'Omar']],'the Engine may stamp its line before the stop is kept');
 assert.deepEqual([...namedStops([{id:1,at:'not a time'}],[{at:at(0),name:'Omar'}])],[]);
 assert.deepEqual([...namedStops([{id:1,at:at(0)}],[{at:'not a time',name:'Omar'},{at:at(0),name:''}])],[]);
 assert.deepEqual([...namedStops([],[{at:at(0),name:'Omar'}])],[]);
});

// #5828: a stop whose connection dropped as it was sent is written up to a minute later, when another Turn may have been stopped.
test('a stop written late names the Turn it stopped by the moment it was sent, not the one stopped meanwhile',()=>{
 const lines=[{id:1,at:at(1)},{id:2,at:at(56)}];
 assert.deepEqual([...namedStops(lines,[{at:at(0),name:'Nour'}])],[[1,'Nour']]);
 assert.deepEqual([...namedStops(lines,[{at:at(58),name:'Nour'}])],[[2,'Nour']],'the moment of the write gives it to the other');
});

// #2725: a page with earlier lines unread cannot tell that the nearer line of a stop near its top edge is not on the page.
test('a stop outside what the page can answer for, its earlier or later lines unread, names no line',()=>{
 const lines=[{id:1,at:at(100)},{id:2,at:at(400)}];
 const stops=[{at:at(60),name:'Omar'},{at:at(420),name:'Nour'}];
 assert.deepEqual([...namedStops(lines,stops)],[[1,'Omar'],[2,'Nour']],'a whole chat in view names both');
 assert.deepEqual([...namedStops(lines,stops,{from:Date.parse(at(0))+stopWindow})],[[2,'Nour']],'the line before the page may be Omar\'s');
 assert.deepEqual([...namedStops(lines,stops,{to:Date.parse(at(500))-stopWindow})],[[1,'Omar']],'the line after the page may be Nour\'s');
});
