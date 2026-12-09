import assert from 'node:assert/strict';
import test from 'node:test';
import { neighbours, stoodAt } from '../addons/plan-board/store/positions.mjs';

// #1838: a Plan card's move records the cards it stood between, and undo (Z) puts it back between where they stand now,
// since the move's own spread may have given its recorded position to a neighbour. The store without its database: each
// read is answered as the list stands.

const list='00000000-0000-4000-8000-000000000001';
const [B,A,C]='00000000-0000-4000-8000-00000000000b,00000000-0000-4000-8000-00000000000a,00000000-0000-4000-8000-00000000000c'.split(',');

/** A connection whose reads answer what the test says stands where; any other statement fails the test. @param {{around?:unknown,bounds?:unknown,above?:number|null,below?:number|null}} [said] */
function connection({around,bounds,above=null,below=null}={}) {
 const db={
  locked:[],changes:[],turns:new Map(),mirrors:new Set(),notes:[],mailing:false,
  took:()=>{},gaveBack:()=>{},
  query:async(/** @type {string} */ text)=>{
   if(text.includes('lag(id) over w')) return around===undefined?[]:[around];
   if(text.includes('w.id=$2 and w.list_id=$1')) return bounds===undefined?[]:[bounds];
   if(text.includes('min(position) as next')) return [{next:above}];
   if(text.includes('max(position) as previous')) return [{previous:below}];
   throw new Error(`a statement the test does not expect: ${text}`);
  },
 };
 return db;
}

test('a move keeps the cards a Plan card stood between, and none at either end of its list (#1838)',async()=>{
 assert.deepEqual(await neighbours(/** @type {any} */(connection({around:{previous:B,next:C}})),list,A),{previous:B,next:C});
 assert.deepEqual(await neighbours(/** @type {any} */(connection({around:{previous:null,next:C}})),list,B),{previous:null,next:C});
 assert.deepEqual(await neighbours(/** @type {any} */(connection({around:{previous:B,next:null}})),list,C),{previous:B,next:null});
 // The card is not in its list (an id the test does not stand there): no neighbours.
 assert.deepEqual(await neighbours(/** @type {any} */(connection()),list,A),{previous:null,next:null});
});

test('undo puts a card back between where its neighbours stand now, beside the one left, or where it recorded it (#1838)',async()=>{
 const stood={list,position:101,previous:B,next:C};
 // Both there: halfway between them, though the list was spread out since.
 assert.equal(await stoodAt(/** @type {any} */(connection({bounds:{previous:2**47,next:2**47+16384}})),stood),2**47+8192);
 // Two neighbours so large their sum overflows a double: the place between them is still a number.
 const huge=await stoodAt(/** @type {any} */(connection({bounds:{previous:1.5e308,next:1.7e308}})),stood);
 assert.ok(Number.isFinite(huge)&&huge>1.5e308&&huge<1.7e308,`the middle of two huge positions is finite: ${huge}`);
 // The next card gone: just after the one before it, closing the gap it stood in.
 assert.equal(await stoodAt(/** @type {any} */(connection({bounds:{previous:100,next:null},above:150})),stood),125);
 assert.equal(await stoodAt(/** @type {any} */(connection({bounds:{previous:100,next:null},above:null})),stood),100+16384);
 // The card before it gone: just before the one after it, from the top of the list too.
 assert.equal(await stoodAt(/** @type {any} */(connection({bounds:{previous:null,next:200},below:100})),stood),150);
 assert.equal(await stoodAt(/** @type {any} */(connection({bounds:{previous:null,next:200},below:null})),stood),100);
 // Neither left, or none recorded (an entry from before #1838, a move from another board): the position it recorded.
 assert.equal(await stoodAt(/** @type {any} */(connection({bounds:{previous:null,next:null}})),stood),101);
 assert.equal(await stoodAt(/** @type {any} */(connection()),{list,position:101}),101);
});
