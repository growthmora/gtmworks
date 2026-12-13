import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppHistory } from '../lib/app-history.mjs';

// #2519: who added an App and who last signed it in, read from the Activity log's own rows with the reader's session.
// This fake answers the query as Postgres would over the rows the reader's policy lets it see.
const company='10000000-0000-0000-0000-000000000001';
function logOf(rows,{fails=false}={}) {
 const asked=[];
 return {asked,from(table) {
  assert.equal(table,'company_log');
  const filters=[]; const orders=[]; let limit=Infinity;
  const query={select(columns){ asked.push(columns); return query; },
   eq(column,value){ filters.push([column,value]); return query; },
   is(column,value){ filters.push([column,value]); return query; },
   order(column,{ascending}){ orders.push([column,ascending]); return query; },
   limit(n){ limit=n; return query; },
   async maybeSingle() {
    if(fails) return {data:null,error:{message:'no'}};
    const value=(row,column)=>column.startsWith('details->>')?row.details?.[column.slice(10)]??null:row[column];
    const found=rows.filter(row=>filters.every(([column,wanted])=>value(row,column)===wanted))
     .sort((a,b)=>{ for(const [column,ascending] of orders) { if(a[column]!==b[column]) return (a[column]<b[column]?-1:1)*(ascending?1:-1); } return 0; }).slice(0,limit);
    return {data:found[0]??null,error:null};
   }};
  return query;
 }};
}
const row=(id,at,{app='meta-ads',actor='Karim',source='company_audit',action='app_connected',details={}}={})=>({id,company_id:company,action,actor_name:actor,created_at:at,source,details:{app,...details}});

test('an App added through Settings names its adder and date, and its latest connect by hand (a sign-in, for an App that signs in) its person and date', async () => {
 const db=logOf([
  row(1,'2026-12-01T10:00:00Z'),
  row(2,'2026-12-05T10:00:00Z',{actor:'Mona'}),
  row(3,'2026-12-06T10:00:00Z',{actor:'Mona',action:'app_disconnected'}),
  row(4,'2026-12-02T10:00:00Z',{app:'klaviyo',actor:'Someone else'}),
 ]);
 assert.deepEqual(await readAppHistory(db,{company,app:'meta-ads'}),{added:{by:'Karim',at:'2026-12-01T10:00:00Z'},connected:{by:'Mona',at:'2026-12-05T10:00:00Z'}});
});

test('an App with no row in the log reads as unknown, never a guess', async () => {
 assert.deepEqual(await readAppHistory(logOf([row(4,'2026-12-02T10:00:00Z',{app:'klaviyo'})]),{company,app:'meta-ads'}),{added:null,connected:null});
});

test('an App the main Agent gave an Agent as it was made says so, and a give is never read as a connect by hand', async () => {
 const db=logOf([row(7,'2026-12-03T10:00:00Z',{source:'hermes_agent_audit',details:{given:true,waiting:true,agent_name:'Writer'}})]);
 assert.deepEqual(await readAppHistory(db,{company,app:'meta-ads'}),{added:{by:'Karim',at:'2026-12-03T10:00:00Z',given:{agent:'Writer'}},connected:null});
});

test('a person no longer named is not made up, and a log that cannot be read is not called unknown', async () => {
 assert.deepEqual((await readAppHistory(logOf([row(1,'2026-12-01T10:00:00Z',{actor:null})]),{company,app:'meta-ads'}))?.added,{by:null,at:'2026-12-01T10:00:00Z'});
 assert.equal(await readAppHistory(logOf([],{fails:true}),{company,app:'meta-ads'}),null);
 assert.equal(await readAppHistory(logOf([]),{company,app:'Not an app'}),null);
});

test('only who and when leave the read: no actor id, no key names, no other detail of the row', async () => {
 const read=await readAppHistory(logOf([row(1,'2026-12-01T10:00:00Z',{details:{keys:['API_TOKEN'],agent_name:'Lead'}})]),{company,app:'meta-ads'});
 assert.deepEqual(read,{added:{by:'Karim',at:'2026-12-01T10:00:00Z'},connected:{by:'Karim',at:'2026-12-01T10:00:00Z'}});
});

// #3111: a line a later step wrote for an Add whose own line was lost names whoever finished it and when, not the Add:
// an App whose first line is such a one reads as added by someone unknown, as one added before the log began.
test('an App whose first line was written later is never read as Added by whoever wrote it', async () => {
 const db=logOf([row(1,'2026-12-04T10:00:00Z',{actor:'Mona',details:{recorded_later:true,was:'absent'}}),row(2,'2026-12-05T10:00:00Z',{actor:'Karim'})]);
 assert.deepEqual((await readAppHistory(db,{company,app:'meta-ads'}))?.added,null);
 const ordinary=logOf([row(1,'2026-12-01T10:00:00Z'),row(2,'2026-12-04T10:00:00Z',{actor:'Mona',details:{recorded_later:true}})]);
 assert.deepEqual((await readAppHistory(ordinary,{company,app:'meta-ads'}))?.added,{by:'Karim',at:'2026-12-01T10:00:00Z'},'a later line after the first changes nothing');
});

// #3111 review: a line written later names whoever pressed Write the line and when, not a connect by hand: it is never
// read as the App's latest connect either.
test('a line written later is never read as the latest connect', async () => {
 const only=logOf([row(1,'2026-12-04T10:00:00Z',{actor:'Mona',details:{recorded_later:true}})]);
 assert.deepEqual(await readAppHistory(only,{company,app:'meta-ads'}),{added:null,connected:null});
 const after=logOf([row(1,'2026-12-01T10:00:00Z'),row(2,'2026-12-04T10:00:00Z',{actor:'Mona',details:{recorded_later:true}})]);
 assert.deepEqual((await readAppHistory(after,{company,app:'meta-ads'}))?.connected,{by:'Karim',at:'2026-12-01T10:00:00Z'},'the connect by hand before it');
});
