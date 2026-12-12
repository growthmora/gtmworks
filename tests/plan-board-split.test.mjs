import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutOf } from '../addons/plan-board/store/split.mjs';
import { longestPlan, stretchOf } from '../addons/plan-board/store/planner.mjs';
import { hasDrawer } from '../addons/plan-board/contract.mjs';

// #1394: what the split screen keeps of a layout, the stretch of time a Planner is read over, and who has a Drawer.

test('a layout keeps the panels open in their order and the Drawer\'s and the Planner\'s widths, and refuses anything else (#1394)',()=>{
 assert.deepEqual(layoutOf({open:['board','drawer'],widths:{planner:960,drawer:240}}),{open:['drawer','board'],widths:{drawer:240,planner:960}});
 for(const refused of [null,[],'board',{open:['board']},{open:[],widths:{drawer:320,planner:360}},{open:['board','board'],widths:{drawer:320,planner:360}},
  {open:['inbox'],widths:{drawer:320,planner:360}},{open:['board'],widths:{drawer:239,planner:360}},{open:['board'],widths:{drawer:320,planner:961}},
  {open:['board'],widths:{drawer:'320',planner:360}},{open:['board'],widths:{drawer:320,planner:360,board:500}},{open:['board'],widths:{drawer:320,planner:360},more:1}]) {
  assert.throws(()=>layoutOf(refused),{status:400,reason:'layoutInvalid'},JSON.stringify(refused));
 }
});

test('the Planner is read over a stretch of time of at most three weeks and a day, from before to (#1394, #2597)',()=>{
 assert.deepEqual(stretchOf({from:'2027-03-01T00:00:00+02:00',to:'2027-03-02T00:00:00+02:00'}),{from:new Date('2027-02-28T22:00:00Z'),to:new Date('2027-03-01T22:00:00Z')});
 assert.ok(stretchOf({from:'2027-03-01T00:00:00Z',to:'2027-03-23T00:00:00Z'}));
 for(const refused of [{},{from:'2027-03-01T00:00:00Z'},{from:'2027-03-01T00:00:00Z',to:'2027-03-01T00:00:00Z'},{from:'2027-03-02T00:00:00Z',to:'2027-03-01T00:00:00Z'},
  {from:'2027-03-01T00:00:00Z',to:'2027-03-23T00:00:01Z'},{from:'2027-03-01',to:'2027-03-02'},{from:'2027-03-01T00:00',to:'2027-03-02T00:00'}]) {
  assert.throws(()=>stretchOf(refused),{status:400,reason:'stretchInvalid'},JSON.stringify(refused));
 }
});

test('Plan my day lays blocks over at most a week and a day: the longer read of the days ahead does not widen it (#2597)',()=>{
 assert.ok(stretchOf({from:'2027-03-01T00:00:00Z',to:'2027-03-09T00:00:00Z'},longestPlan));
 assert.throws(()=>stretchOf({from:'2027-03-01T00:00:00Z',to:'2027-03-09T00:00:01Z'},longestPlan),{status:400,reason:'stretchInvalid'});
});

test('a Member of the Company who may write has a Drawer; a Viewer, a Guest and a visitor have none (#1394)',()=>{
 assert.deepEqual(['owner','manager','contributor','viewer','guest','visitor'].map(hasDrawer),[true,true,true,false,false,false]);
});
