import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxPlaceKey, floatWidth, keptPlace, liftedPlace, menuRoom, nearDock, nudged, placeWithin } from '../lib/box-place.mjs';

// The floating box of a private Conversation (#1507, A20; design-reference-conversation/9-projects-floating-box.html):
// where a person put it, kept in their browser and held inside the Conversation it floats over.
const chat={width:1100,height:800};
const box={width:480,height:120};

test('the place is kept for one person in their browser, and a missing or broken one is the dock', () => {
 assert.equal(boxPlaceKey('p-1'),'gw-box-place:p-1');
 assert.notEqual(boxPlaceKey('p-1'),boxPlaceKey('p-2'));
 assert.deepEqual(keptPlace(JSON.stringify({x:40,y:300})),{x:40,y:300});
 for(const raw of [null,'','not json','null','{}','{"x":"1","y":2}','{"x":1}',JSON.stringify({x:Number.NaN,y:1}),'[1,2]']) assert.equal(keptPlace(raw),null,String(raw));
});

test('a place is held inside the Conversation, its edge kept clear', () => {
 assert.deepEqual(placeWithin({x:100,y:200},chat,box),{x:100,y:200});
 assert.deepEqual(placeWithin({x:-50,y:-20},chat,box),{x:8,y:8});
 assert.deepEqual(placeWithin({x:5000,y:5000},chat,box),{x:1100-480-8,y:800-120-8});
 // A box wider than the Conversation sits at its start edge.
 assert.deepEqual(placeWithin({x:300,y:100},{width:400,height:800},box),{x:8,y:100});
});

test('pressed, it floats 480 wide at the Conversation\'s end side, above its foot', () => {
 assert.equal(floatWidth(chat),480);
 assert.equal(floatWidth({width:420,height:800}),404);
 assert.deepEqual(liftedPlace(chat),{x:1100-480-32,y:600});
});

test('the arrow keys move it, by more with Shift, the other way across in Arabic, and no other key moves it', () => {
 assert.deepEqual(nudged({x:100,y:100},'ArrowLeft',false),{x:84,y:100});
 assert.deepEqual(nudged({x:100,y:100},'ArrowRight',false),{x:116,y:100});
 assert.deepEqual(nudged({x:100,y:100},'ArrowUp',true),{x:100,y:36});
 assert.deepEqual(nudged({x:100,y:100},'ArrowDown',true),{x:100,y:164});
 assert.deepEqual(nudged({x:100,y:100},'ArrowLeft',false,true),{x:116,y:100});
 assert.equal(nudged({x:100,y:100},'Home',false),null);
});

test('a drag is near the dashed dock within its margin, and not beyond it', () => {
 const dock={left:200,top:700,right:820,bottom:746};
 assert.ok(nearDock({x:500,y:720},dock));
 assert.ok(nearDock({x:160,y:660},dock));
 assert.ok(!nearDock({x:500,y:600},dock));
 assert.ok(!nearDock({x:900,y:720},dock));
});

test('its menus open to the side with more room, no taller than that room', () => {
 assert.deepEqual(menuRoom({x:100,y:600},chat,120),{above:586,below:66,room:586});
 assert.deepEqual(menuRoom({x:100,y:20},chat,120),{above:6,below:646,room:646});
 assert.deepEqual(menuRoom({x:100,y:8},{width:1100,height:130},120),{above:0,below:0,room:0});
});
