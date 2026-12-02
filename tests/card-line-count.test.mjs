import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { countCardLines, shareRight, correction, correctionAuthor } from '../docs/engine-probes/card-lines/count.mjs';

// #1163 (spec #1050, decision 0092 س8): the count behind the 90% measure, read over the Engine's own Kanban routes
// (GET /board?include_archived=true and GET /tasks/<id>), here a stand-in that answers in their shape. The probe runs the
// same count on the pinned Engine (docs/engine-probes/card-lines.md, question 4).
const lead=`co-${'1'.repeat(32)}`, writer=`ag-${'a'.repeat(32)}`;
const day=text=>Date.parse(`${text}T00:00:00Z`)/1000;
const card=(id,{by=writer,tenant=null,at='2026-12-16',comments=[],status='done'}={})=>({id,title:`Card ${id}`,created_by:by,tenant,created_at:day(at)+3600,status,comments});
const corrected=(old,now,person='Omar Abdo')=>({author:'gtmworks',body:`Line changed: ${old} -> ${now}, by ${person}`});

function engine(cards) {
 const asked=[];
 const fetch=async(url,init)=>{
  asked.push(url);
  assert.equal(init.headers.Authorization,'Bearer test-only-key');
  const path=url.replace('http://engine:9119/api/plugins/kanban','');
  if(path==='/board?include_archived=true') {
   const columns=[...new Set(cards.map(one=>one.status))].map(name=>({name,tasks:cards.filter(one=>one.status===name).map(({comments,...one})=>({...one,comment_count:comments.length}))}));
   return new Response(JSON.stringify({columns}));
  }
  const one=cards.find(item=>path===`/tasks/${item.id}`);
  if(!one) return new Response('{}',{status:404});
  return new Response(JSON.stringify({task:one,comments:one.comments}));
 };
 return {fetch,asked};
}
const count=(cards,extra={})=>countCardLines({manage:'http://engine:9119',key:'test-only-key',from:'2026-12-15',to:'2026-12-29',...engine(cards),...extra});

test('the Cards an Agent made in the window are counted, a person\'s Cards and those outside the window are not', async () => {
 const read=await count([
  card('t_lead',{by:lead,tenant:'rs-learning'}),
  card('t_worker',{tenant:'live-courses'}),
  card('t_archived',{status:'archived',tenant:'rs-learning'}),
  card('t_person',{by:'dashboard',tenant:'rs-learning'}),
  card('t_before',{at:'2026-12-14'}),
  card('t_after',{at:'2026-12-29'}),
  card('t_named',{by:'worker'}),
 ]);
 assert.equal(read.made,3);
 assert.equal(read.corrected,0);
 assert.equal(read.wholeCompany,0);
 assert.equal(shareRight(read,0),1);
});

test('a Card a person corrected counts once, whatever the number of corrections, and only the line route\'s comment counts', async () => {
 const read=await count([
  card('t_twice',{tenant:'rs-learning',comments:[corrected('none','live-courses'),corrected('live-courses','rs-learning','Mona Said')]}),
  card('t_to_whole',{comments:[corrected('rs-learning','none')]}),
  card('t_said',{tenant:'rs-learning',comments:[{author:'Omar Abdo',body:'Line changed: none -> rs-learning, by Omar Abdo'},{author:'gtmworks',body:'Moved to another column.'}]}),
  card('t_right',{tenant:'rs-learning'}),
 ]);
 assert.deepEqual(read.correctedCards.sort(),['t_to_whole','t_twice']);
 assert.equal(read.corrected,2);
 // A Card corrected to Whole Company is counted as corrected, not sampled again.
 assert.equal(read.wholeCompany,0);
 assert.equal(shareRight(read,0),0.5);
});

test('the Whole Company sample is every uncorrected Agent-made Card with no line, drawn the same again with the same seed', async () => {
 const cards=Array.from({length:30},(_,n)=>card(`t_whole_${n}`,{tenant:n%3?null:''}));
 cards.push(card('t_line',{tenant:'rs-learning'}),card('t_person_whole',{by:'dashboard'}));
 const read=await count(cards);
 assert.equal(read.made,31);
 assert.equal(read.wholeCompany,30);
 assert.equal(read.sample.length,20);
 assert.ok(read.sample.every(one=>one.id.startsWith('t_whole_')));
 assert.deepEqual((await count(cards)).sample,read.sample);
 assert.notDeepEqual((await count(cards,{seed:'another'})).sample.map(one=>one.id),read.sample.map(one=>one.id));
 // Four of the twenty read belong to a line: a fifth of the thirty is taken as wrong.
 assert.equal(shareRight(read,4),(31-0-6)/31);
 // Fewer than the sample's size: every one is read, and the count is exact.
 const few=await count(cards.slice(0,5));
 assert.equal(few.sample.length,5);
 assert.equal(shareRight(few,1),(5-1)/5);
});

test('it asks a Card\'s comments only when the board counts some, and a window of no Agent Card has no share', async () => {
 const {fetch,asked}=engine([card('t_quiet'),card('t_spoken',{comments:[corrected('none','rs-learning')]})]);
 await countCardLines({manage:'http://engine:9119',key:'test-only-key',from:'2026-12-15',to:'2026-12-29',fetch});
 assert.deepEqual(asked.map(url=>url.replace('http://engine:9119/api/plugins/kanban','')),['/board?include_archived=true','/tasks/t_spoken']);
 assert.equal(shareRight(await count([]),0),null);
 await assert.rejects(count([],{from:'15 December'}),/a day is YYYY-MM-DD/);
});

test('the form counted is the one the plugin\'s line route writes', () => {
 // lines.py's own comment(), run as the plugin runs it, for a change to a line, to none, and from a name before lines.
 const run=spawnSync('python3',['-c',[
  'import sys, json; sys.path.insert(0, "lib/engine/gtmworks-plugin"); import lines',
  'print(json.dumps([lines.AUTHOR, lines.comment(None, "rs-learning", "Omar Abdo"), lines.comment("rs-learning", None, "Mona Said"), lines.comment("Old Project", "live-courses", "Omar Abdo")]))'].join('\n')],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const [author,...bodies]=JSON.parse(run.stdout);
 assert.equal(author,correctionAuthor);
 for(const body of bodies) assert.match(body,correction);
});

test('run piped on stdin with no Engine named, it says what it needs and changes nothing', () => {
 const run=spawnSync(process.execPath,['--input-type=module','-','--from','2026-12-15'],{input:readFileSync('docs/engine-probes/card-lines/count.mjs','utf8'),encoding:'utf8',env:{PATH:process.env.PATH}});
 assert.equal(run.status,2);
 assert.match(run.stderr,/ENGINE_MANAGE=… ENGINE_KEY=… node count\.mjs --from YYYY-MM-DD --to YYYY-MM-DD/);
});
