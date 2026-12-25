import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { claimKey, eraseKeys, keptFor, keyTables, personKeyTables, sweepKeys } from '../addons/plan-board/store/request-keys.mjs';
import { ownTables } from '../addons/plan-board/store/erase.mjs';

// #3492: the Plan board's one request-key helper (a copy's #1814, a member Agent's #3421, a comment's #3522). The helper is
// asked through a scripted connection that keeps each table's rows by its primary key, as Postgres's `on conflict` does,
// and answers `fresh` as the claim's `xmax=0` and a day-old row do; each table it names is held to its migration.

const company='00000000-0000-4000-8000-000000000001';
const person='00000000-0000-4000-8000-000000000002';
const other='00000000-0000-4000-8000-000000000003';
const key='00000000-0000-4000-8000-0000000000ce';

/** The key tables' rows, keyed as each table's primary key keys them. */
function fake() {
 /** @type {Map<string,Record<string,any>>} */
 const rows=new Map();
 const statements=[];
 const db={query:async(/** @type {string} */ text,/** @type {unknown[]} */ values=[])=>{
  const sql=text.replace(/\s+/g,' ').trim();
  statements.push(sql);
  let match=sql.match(/^insert into plan_board\.(\w+)\(([^)]*)\) values .* on conflict \(company_id,(\w+),(\w+)\) do update set (\w+)=excluded\.\5 returning \*,\(xmax=0 or made_at < now\(\) - interval '1 day'\) as fresh$/);
  if(match) {
   const [,table,columns]=match;
   const at=`${table}:${values[0]}:${values[1]}:${values[2]}`;
   const held=rows.get(at);
   if(held) return [{...held,fresh:held.made_at<Date.now()-86400000}];
   const row={...Object.fromEntries(columns.split(',').map((column,index)=>[column,values[index]])),made_at:Date.now()};
   rows.set(at,row);
   return [{...row,fresh:true}];
  }
  match=sql.match(/^update plan_board\.(\w+) set (.*),made_at=now\(\) where company_id=\$1 and \w+=\$2 and \w+=\$3$/);
  if(match) {
   const row=rows.get(`${match[1]}:${values[0]}:${values[1]}:${values[2]}`);
   for(const set of match[2].split(',')) { const [column,place]=set.split('='); row[column]=values[Number(place.slice(1))-1]; }
   row.made_at=Date.now();
   return [];
  }
  match=sql.match(/^delete from plan_board\.(\w+) where made_at < now\(\) - interval '1 day' returning 1$/);
  if(match) {
   const gone=[...rows].filter(([at,row])=>at.startsWith(`${match[1]}:`)&&row.made_at<Date.now()-86400000).map(([at])=>at);
   for(const at of gone) rows.delete(at);
   return gone.map(()=>({}));
  }
  if(/^delete from plan_board\.\w+ r using public\.addon_erasures e/.test(sql)) return [];
  throw new Error(`a statement the test does not expect: ${sql}`);
 }};
 return {db,rows,statements};
}

test('a key claimed twice is fresh once, and the second claim reads the first one\'s row and what its write kept (#3492)',async()=>{
 const {db}=fake();
 const ref={table:'comment_requests',company,owner:person,key};
 const first=await claimKey(db,{...ref,scope:{card_id:'c1',body_digest:'d1'}});
 assert.equal(first.fresh,true);
 await keptFor(db,ref,{comment_id:'m1'});
 const second=await claimKey(db,{...ref,scope:{card_id:'c2',body_digest:'d2'}});
 assert.equal(second.fresh,false);
 assert.deepEqual([second.row.card_id,second.row.body_digest,second.row.comment_id],['c1','d1','m1']);
});

test('two people\'s same key are two keys, and an Agent\'s is held under the Agent (#3492)',async()=>{
 const {db,rows}=fake();
 assert.equal((await claimKey(db,{table:'copy_requests',company,owner:person,key})).fresh,true);
 assert.equal((await claimKey(db,{table:'copy_requests',company,owner:other,key})).fresh,true);
 assert.equal((await claimKey(db,{table:'agent_requests',company,owner:other,key:'agent-key-1',scope:{kind:'card',answer:'{}'}})).fresh,true);
 assert.equal(rows.size,3);
 assert.equal([...rows.values()].find(row=>row.agent_id)?.agent_id,other);
});

test('a key older than a day is fresh again and swept by the one hourly pass over every key table (#3492)',async()=>{
 const {db,rows,statements}=fake();
 const ref={table:'agent_requests',company,owner:person,key:'agent-key-1'};
 await claimKey(db,{...ref,scope:{kind:'card',answer:'{}'}});
 for(const row of rows.values()) row.made_at-=2*86400000;
 assert.equal((await claimKey(db,{...ref,scope:{kind:'card',answer:'{}'}})).fresh,true,'a day-old key is made again');
 assert.equal(await sweepKeys(db),1);
 assert.deepEqual(statements.filter(sql=>sql.startsWith('delete')).map(sql=>sql.split(' ')[2]),Object.keys(keyTables).map(table=>`plan_board.${table}`));
 statements.length=0;
 await eraseKeys(db,'e1');
 assert.deepEqual(statements.map(sql=>sql.split(' ')[2]),Object.keys(keyTables).map(table=>`plan_board.${table}`),'a Company\'s erasure reaches every key table');
});

test('each key table is its migration\'s, keyed by Company, owner and key with its time, and a person\'s go with their own rows (#3492)',async()=>{
 const migrations=readdirSync('addons/plan-board/migrations').filter(name=>name.endsWith('.sql')).map(name=>readFileSync(`addons/plan-board/migrations/${name}`,'utf8')).join('\n');
 for(const [table,shape] of Object.entries(keyTables)) {
  const made=migrations.match(new RegExp(`create table plan_board\\.${table} \\(([\\s\\S]*?)\\n\\);`));
  assert.ok(made,`${table} is made by a migration`);
  assert.match(made[1],new RegExp(`primary key \\(company_id,${shape.owner},${shape.key}\\)`),`${table}'s primary key`);
  assert.match(made[1],/made_at timestamptz not null default now\(\)/,`${table}'s time`);
 }
 assert.deepEqual(personKeyTables,['copy_requests','comment_requests','card_requests']);
 for(const table of personKeyTables) assert.ok(ownTables.includes(table),`${table} is erased with a person's own rows`);
 assert.ok(!ownTables.includes('agent_requests'),'an Agent\'s keys are not a person\'s own rows');
 await assert.rejects(claimKey(fake().db,{table:'cards',company,owner:person,key}),/Not a request key table: cards/);
});
