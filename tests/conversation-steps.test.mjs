import { test } from 'node:test';
import assert from 'node:assert/strict';
import { namedMessages } from '../lib/conversation-steps.ts';

// #1135 (spec #1124): an App the main Agent gave that waits for a sign-in is named for the reader by the Agent its profile
// runs, and one given to an Agent the reader does not see is left out; the profile itself never leaves the server. A Card
// a Step made (#844) is named the same way.
test('a Step\'s waiting sign-ins name the Agent the reader sees, drop a hidden one, and carry no profile', () => {
 const seen=[{agent:'a-analyst',name:'Analyst',connection:'c-1',profile:'ag-analyst'}];
 const [named]=namedMessages([{id:1,author:'agent',author_name:'Lead',body:'Done.',created_at:'2026-12-01T08:00:00Z',
  steps:{seconds:1,list:[{tool:'gtmworks_give_apps',preview:null,state:'done',signIns:[{app:'notion',profile:'ag-analyst'},{app:'notion',profile:'ag-hidden'}]},
   {tool:'gtmworks_give_apps',preview:null,state:'done',signIns:[{app:'notion',profile:'ag-hidden'}]}]}}],seen,['ag-analyst','ag-hidden']);
 assert.deepEqual(named.steps.list,[
  {tool:'gtmworks_give_apps',preview:null,state:'done',signIns:[{app:'notion',agent:{id:'a-analyst',name:'Analyst'}}]},
  {tool:'gtmworks_give_apps',preview:null,state:'done'},
 ]);
 assert.ok(!JSON.stringify(named).includes('ag-'),'no profile leaves the server');
});
