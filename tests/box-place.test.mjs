import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxPlaceKey, keptPlace, placeWithin, nudged } from '../lib/box-place.mjs';

// The floating box of a private Conversation (#1507, A20): where a person put it, kept in their browser and held inside
// the window it is drawn in.
const view={width:1280,height:800};
const box={width:600,height:120};

test('the place is kept for one person in their browser, and a missing or broken one is the dock', () => {
 assert.equal(boxPlaceKey('p-1'),'gw-box-place:p-1');
 assert.notEqual(boxPlaceKey('p-1'),boxPlaceKey('p-2'));
 assert.deepEqual(keptPlace(JSON.stringify({x:40,y:300})),{x:40,y:300});
 for(const raw of [null,'','not json','null','{}','{"x":"1","y":2}','{"x":1}',JSON.stringify({x:Number.NaN,y:1}),'[1,2]']) assert.equal(keptPlace(raw),null,String(raw));
});

test('a place is held inside the window, its edge kept clear', () => {
 assert.deepEqual(placeWithin({x:100,y:200},view,box),{x:100,y:200});
 assert.deepEqual(placeWithin({x:-50,y:-20},view,box),{x:8,y:8});
 assert.deepEqual(placeWithin({x:5000,y:5000},view,box),{x:1280-600-8,y:800-120-8});
 // A box wider than the window sits at its start edge.
 assert.deepEqual(placeWithin({x:300,y:100},{width:400,height:800},box),{x:8,y:100});
});

test('the arrow keys move it, by more with Shift, and no other key moves it', () => {
 assert.deepEqual(nudged({x:100,y:100},'ArrowLeft',false),{x:84,y:100});
 assert.deepEqual(nudged({x:100,y:100},'ArrowRight',false),{x:116,y:100});
 assert.deepEqual(nudged({x:100,y:100},'ArrowUp',true),{x:100,y:36});
 assert.deepEqual(nudged({x:100,y:100},'ArrowDown',true),{x:100,y:164});
 assert.equal(nudged({x:100,y:100},'Home',false),null);
});
