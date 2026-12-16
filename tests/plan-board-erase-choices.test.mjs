import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { choices } from '../addons/plan-board/store/erase.mjs';

// #2893: a Company erasure takes each of a person's choices made before its request on its own, by the choice's own time
// (`<column>_at`), and puts it back to what a person who never chose has. The list the erasure walks
// (addons/plan-board/store/erase.mjs, `choices`) must name every choice the migrations give plan_board.person_settings,
// each with its column's default and a time column beside it: a choice added without its line would stay with a row a
// person changed after the request, as every choice did before #2893.
const folder='addons/plan-board/migrations';
const columns=new Map();
for(const name of readdirSync(folder).filter(file=>file.endsWith('.sql')).sort()) {
 const sql=readFileSync(`${folder}/${name}`,'utf8').replace(/--.*$/gm,'');
 const made=/create table plan_board\.person_settings \(([\s\S]*?)\n\);/.exec(sql);
 if(made) for(const line of made[1].split(',\n')) { const column=/^\s*(\w+) ([^\n]+)$/.exec(line.trim()); if(column&&!/^primary$/.test(column[1])) columns.set(column[1],column[2]); }
 for(const altered of sql.matchAll(/alter table plan_board\.person_settings([\s\S]*?);/g)) {
  for(const added of altered[1].matchAll(/add column (\w+) ([^,]+)/g)) columns.set(added[1],added[2].trim());
  for(const dropped of altered[1].matchAll(/drop column (\w+)/g)) columns.delete(dropped[1]);
 }
}
const defaultOf=type=>/default (\S+)/.exec(type)?.[1]??'null';

test('the erasure names every person\'s choice, with its default and its own time (#2893)',()=>{
 const chosen=[...columns.keys()].filter(column=>!['company_id','person_id','set_at'].includes(column)&&!column.endsWith('_at'));
 assert.ok(chosen.includes('colour_blind')&&chosen.includes('shortcuts')&&!chosen.includes('planner_weekends'),`the migrations were read: ${chosen}`);
 assert.deepEqual(choices.map(([column])=>column).sort(),chosen.sort());
 for(const [column,unchosen] of choices) {
  assert.equal(unchosen,defaultOf(columns.get(column)),`${column}'s default`);
  assert.match(columns.get(`${column}_at`)??'',/^timestamptz$/,`${column} has its own time`);
 }
});

test('each store write of a choice dates it with the choice (#2893)',()=>{
 const stores=['boards','workspace'].map(name=>readFileSync(`addons/plan-board/store/${name}.mjs`,'utf8')).join('\n');
 for(const write of stores.matchAll(/insert into plan_board\.person_settings\(([^)]*)\)[\s\S]*?on conflict \(company_id,person_id\) do update set ([\s\S]*?)(?:`|returning)/g)) {
  const written=write[1].split(',').filter(column=>choices.some(([choice])=>choice===column));
  assert.ok(written.length,write[1]);
  for(const column of written) {
   assert.ok(write[1].split(',').includes(`${column}_at`),`the insert of ${column} dates it`);
   assert.match(write[2],new RegExp(`\\b${column}_at=`),`the update of ${column} dates it`);
  }
 }
});

test('a choice made before its time was kept takes its row\'s time, so an erasure asked for before the upgrade keeps what it kept (#2893)',()=>{
 const sql=readFileSync(`${folder}/0032_choice_times.sql`,'utf8').replace(/--.*$/gm,'');
 const backfill=/update plan_board\.person_settings set ([\s\S]*?);/.exec(sql)?.[1]??'';
 for(const [column] of choices.filter(([column])=>sql.includes(`add column ${column}_at`))) assert.match(backfill,new RegExp(`\\b${column}_at=set_at\\b`),column);
});
