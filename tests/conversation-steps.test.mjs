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

// #1885: a Routine the main Agent put on another Agent is named by the Agent its profile runs, as a Card is; one put on
// an Agent hidden from the reader, or on a profile that is no Agent the reader sees, draws no line; a Routine made on the
// speaker itself (no profile) is left as it is.
test('a Step\'s Routine put on another Agent names that Agent, drops a hidden one, and carries no profile', () => {
 const seen=[{agent:'a-hooks',name:'Thursday Hooks',connection:'c-1',profile:'ag-hooks'}];
 const step=(routine)=>({tool:'gtmworks_add_routine',preview:null,state:'done',routine});
 const [named]=namedMessages([{id:1,author:'agent',author_name:'Lead',body:'Done.',created_at:'2026-12-01T08:00:00Z',
  steps:{seconds:1,list:[step({name:'Weekly hooks',schedule:'0 9 * * 4',profile:'ag-hooks'}),step({name:'Hidden',schedule:'0 9 * * 4',profile:'ag-hidden'}),
   step({name:'Gone',schedule:'0 9 * * 4',profile:'ag-gone'}),{tool:'cronjob_manage',preview:null,state:'done',routine:{name:'Own',schedule:'0 9 * * *'}}]}}],seen,['ag-hooks','ag-hidden']);
 assert.deepEqual(named.steps.list,[
  step({name:'Weekly hooks',schedule:'0 9 * * 4',agent:{id:'a-hooks',name:'Thursday Hooks'}}),
  {tool:'gtmworks_add_routine',preview:null,state:'done'},
  {tool:'gtmworks_add_routine',preview:null,state:'done'},
  {tool:'cronjob_manage',preview:null,state:'done',routine:{name:'Own',schedule:'0 9 * * *'}},
 ]);
 assert.ok(!JSON.stringify(named).includes('ag-'),'no profile leaves the server');
});
