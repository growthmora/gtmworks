import { test } from 'node:test';
import assert from 'node:assert/strict';
import { menuPlace } from '../lib/menu-place.mjs';

// A menu opened from a button (#1777; design-reference-card/app.js: openCwPop): wholly inside the viewport, under its
// button when it fits, above it when not, else on the side with more room and no taller than that room.
const button=(top,left=16,width=160,height=36)=>({top,bottom:top+height,left,right:left+width});

test('a menu that fits under its button opens under it, at its start side', () => {
 assert.deepEqual(menuPlace(button(300),{width:240,height:320},{width:1440,height:900}),{top:340,left:16,height:320});
});

test('a menu with no room under its button but room above opens above it', () => {
 // The phone of #1777: 390×844, the Assignee button low in New card.
 const place=menuPlace(button(510),{width:240,height:320},{width:390,height:844});
 assert.deepEqual(place,{top:186,left:16,height:320});
 assert.ok(place.top>=8&&place.top+place.height<=510-4);
});

test('a menu with room on neither side takes the side with more room, no taller than it', () => {
 assert.deepEqual(menuPlace(button(400),{width:240,height:600},{width:390,height:700}),{top:8,left:16,height:388});
 assert.deepEqual(menuPlace(button(200),{width:240,height:600},{width:390,height:700}),{top:240,left:16,height:452});
});

test('across, it starts at the button\'s start or end side and stays clear of the viewport\'s edges', () => {
 assert.equal(menuPlace(button(100,300,80),{width:240,height:100},{width:1440,height:900},{atEnd:true}).left,140);
 assert.equal(menuPlace(button(100,300,80),{width:240,height:100},{width:1440,height:900},{rtl:true}).left,140);
 assert.equal(menuPlace(button(100,300,80),{width:240,height:100},{width:1440,height:900},{atEnd:true,rtl:true}).left,300);
 assert.equal(menuPlace(button(100,250,80),{width:240,height:100},{width:390,height:900}).left,142);
 assert.equal(menuPlace(button(100,4,80),{width:240,height:100},{width:390,height:900},{atEnd:true}).left,8);
});
