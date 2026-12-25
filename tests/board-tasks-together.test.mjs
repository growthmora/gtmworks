import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { engineServing } from './engine-records.mjs';
import { readCompanyBoard, readCompanyCards } from '../lib/company-board.mjs';

// #4510: the Tasks a board's own answer cannot say enough of (what each waits for, who parked it, when it stopped, whose it
// once was) were a call to the Engine each, on every page. They are one read of a board, and what is the Company's (its
// lines, its workflow, its Agents and Members) is read once however many boards it has.
const company='10000000-0000-0000-0000-000000000001', me='20000000-0000-0000-0000-000000000001';
const seenProfile=`co-${company.replaceAll('-','')}`, hiddenProfile='ag-30000000000000000000000000000001';
const fake=await engineServing(company);
after(()=>fake.close());
beforeEach(()=>{ fake.settings.cardsGone=false; });
/** @param {{role?:string,rows?:string[]}} [who] */
function reader({role='member',rows=[]}={}) {
 /** @type {string[]} */ const asked=[];
 return {asked,rpc:async(/** @type {string} */ name)=>{ asked.push(name);
  return name==='company_engine_target'?{data:[{profile:seenProfile,profiles:[seenProfile,hiddenProfile]}],error:null}
   :name==='company_app_agents'?{data:[{agent:me,name:'Lead',profile:seenProfile,main:true}],error:null}:{data:null,error:{message:`unexpected ${name}`}}; },
 from:(/** @type {string} */ table)=>{ asked.push(table);
  const answer=table==='kanban_cards'?{data:rows.map(id=>({task_id:id,made_by:me})),error:null}:{data:[{person_id:me,role,people:{name:'Maya Chen'}}],error:null};
  /** @type {any} */ const read={select:()=>read,eq:()=>read,not:()=>read,is:()=>read,then:(/** @type {any} */ done)=>Promise.resolve(answer).then(done)};
  return read; }};
}
/** What the Engine was asked while `work` ran, by its path without the query. */
async function askedBy(work) {
 const before=fake.settings.managementRequests.length; const answer=await work();
 const paths=fake.settings.managementRequests.slice(before).map((/** @type {any} */ one)=>String(one.path).split('?')[0]);
 return {answer,together:paths.filter(path=>path==='/api/plugins/gtmworks/cards').length,apart:paths.filter(path=>path.startsWith('/api/plugins/kanban/tasks/')).length,
  workflow:paths.filter(path=>path==='/api/plugins/kanban/workflow').length};
}

test('the Tasks a board cannot say enough of are one read, the same as each read by itself',async()=>{
 const board=fake.settings.kanban;
 const first=board.task({title:'First',status:'ready'}).id, then=board.task({title:'Then',status:'todo'}).id; board.link(first,then);
 const parked=board.task({title:'Parked',status:'scheduled'}).id;
 const stopped=board.task({title:'Stopped',status:'blocked'}).id; board.run(stopped,{status:'blocked',outcome:'blocked',ended_at:1790000000,profile:seenProfile});
 const db=reader({role:'owner'});
 const read=await askedBy(()=>readCompanyBoard(db,{company,me,week:true}));
 assert.deepEqual([read.together,read.apart],[1,0]);
 const of=(/** @type {string} */ id)=>/** @type {any} */(read.answer).cards.find((/** @type {any} */ card)=>card.id===id);
 assert.equal(of(stopped).stoppedAt,1790000000);
 fake.settings.cardsGone=true;
 const before=await askedBy(()=>readCompanyBoard(reader({role:'owner'}),{company,me,week:true}));
 assert.ok(before.apart>=2&&of(parked)&&of(then),'a plugin from before it: each is asked by itself');
 // How long a Card has stood, and when its border next changes, are the clock's at each read, not the read's.
 const told=(/** @type {any} */ answer)=>answer.cards.map((/** @type {any} */ card)=>({...card,age:null,staleIn:null}));
 assert.deepEqual(told(before.answer),told(read.answer));
});

test('a Task with no Agent that was once a hidden Agent\'s stays hidden, read with the others',async()=>{
 const board=fake.settings.kanban;
 const own=board.task({title:'Mine',status:'ready'}).id, was=board.task({title:'Was theirs',status:'ready'}).id, ran=board.task({title:'They ran it',status:'ready'}).id;
 board.event(was,'assigned',{assignee:hiddenProfile}); board.run(ran,{status:'done',outcome:'completed',profile:hiddenProfile,ended_at:1790000000});
 for(const gone of [false,true]) {
  fake.settings.cardsGone=gone;
  const read=await askedBy(()=>readCompanyBoard(reader({rows:[own,was,ran]}),{company,me}));
  const shown=/** @type {any} */(read.answer).cards.map((/** @type {any} */ card)=>card.id);
  assert.deepEqual([own,was,ran].map(id=>shown.includes(id)),[true,false,false],gone?'an older plugin':'this plugin');
 }
});

test('what is the Company\'s is read once for all of its boards',async()=>{
 for(const slug of ['launch','nile','spring']) fake.settings.kanban.makeBoard({slug,name:slug});
 const db=reader({role:'owner'});
 const read=await askedBy(()=>readCompanyCards(db,{company,me}));
 assert.equal(/** @type {any} */(read.answer).boards.length,4);
 assert.equal(read.workflow,1);
 assert.deepEqual([db.asked.filter(name=>name==='company_app_agents').length,db.asked.filter(name=>name==='members').length,db.asked.filter(name=>name==='kanban_cards').length],[1,1,4]);
});

// The plugin's own part, over its Python with stand-ins of the Engine's board.
test('the plugin tells the Tasks named, with no description, comment, summary or error, and nothing of a board that is gone',()=>{
 const script=String.raw`
import importlib.util, json, sys, types
from dataclasses import dataclass
@dataclass
class Task: id: str; title: str; status: str; assignee: str = 'ag-a'; body: str = 'secret'
@dataclass
class Event: id: int; kind: str; payload: dict
@dataclass
class Run: id: int; profile: str; status: str; outcome: str; started_at: int; ended_at: int; summary: str = 'secret'; error: str = 'secret'
held = {'t_1': Task('t_1', 'One', 'ready'), 't_2': Task('t_2', 'Two', 'todo')}; opened = []
class Conn:
    def close(self): opened.append('closed')
db = types.SimpleNamespace(board_exists=lambda board: board != 'gone', read_board_metadata=lambda board: {'archived': board == 'old'}, init_db=lambda board: None,
    get_task=lambda conn, id: held.get(id), parent_ids=lambda conn, id: ['t_1', 't_9'] if id == 't_2' else [], child_ids=lambda conn, id: ['t_2'] if id == 't_1' else [],
    list_events=lambda conn, id: [Event(1, 'created', {'assignee': 'ag-a'})], list_runs=lambda conn, id: [Run(3, 'ag-a', 'done', 'completed', 1, 2)])
def connect(board): opened.append(board); return Conn()
spec = importlib.util.spec_from_file_location('cards', sys.argv[1]); cards = importlib.util.module_from_spec(spec); spec.loader.exec_module(cards)
kanban = types.SimpleNamespace(db=db, connect=connect)
print(json.dumps([cards.whole('default', ['t_2', 't_2', 't_7'], kanban), cards.whole('gone', ['t_1'], kanban), cards.whole('old', ['t_1'], kanban), opened]))
`;
 const ran=spawnSync('python3',['-c',script,'lib/engine/gtmworks-plugin/cards.py'],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 assert.deepEqual(JSON.parse(ran.stdout),[{t_2:{task:{id:'t_2',title:'Two',status:'todo',assignee:'ag-a'},links:{parents:['t_1','t_9'],children:[]},link_tasks:[{id:'t_1',title:'One',status:'ready'}],
  events:[{id:1,kind:'created',payload:{assignee:'ag-a'}}],runs:[{id:3,profile:'ag-a',status:'done',outcome:'completed',started_at:1,ended_at:2}]}},null,null,['default','closed']]);
});
