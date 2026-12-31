import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { companyAsked, provesScreen } from './screen-asked.mjs';

// #5790: a Routine's run is drawn from one read, which its page calls and GET /api/screens/routine-run answers.
const {GET}=await import('../app/api/screens/routine-run/route.ts');
const {routineRunScreen}=await import('../app/c/[slug]/routines/[agent]/runs/[session]/screen-read.ts');
const {createRoutine,triggerRoutine,readLastResult}=await import('../lib/engine/routines.mjs');

const place=await companyAsked(); const {company,agent:shared,engine}=place;
after(()=>engine.close());
// An Agent on a profile of its own, whose Routine ran once; the main Agent here has none of its own.
const {agent,at}=place.ownAgent('Reach');
const {routine}=/** @type {any} */(await createRoutine(at,{name:'Weekly report',prompt:'Write the weekly report',schedule:'0 9 * * 4'}));
engine.settings.cronReply='Spend 806, 22 leads.';
await triggerRoutine(at,{id:routine.id});
const {session}=/** @type {any} */(await readLastResult(at,{id:routine.id})).result;

const query=(over={})=>`&${new URLSearchParams({agent,session,routine:routine.id,...over})}`;
const ask=async(/** @type {string} */ who,over={})=>(await place.ask(GET,who,`?slug=saltmarsh${query(over)}`)).body;
provesScreen(place,{screen:'routine-run',GET,query:query(),back:`/c/saltmarsh/routines/${agent}/runs/${session}?routine=${routine.id}`,
 reads:[()=>routineRunScreen({slug:'saltmarsh',agent,session,routine:routine.id})]});

test('a run gives what was asked, how it ended and the Routine\'s runs, and whether the reader may write',async()=>{
 for(const role of ['owner','manager','contributor','viewer']) {
  const {run,earlier,canWrite,older,company:of}=(await ask(role)).data;
  assert.deepEqual([of,run.agentName,run.routineName,run.outcome,run.prompt,run.text],[company,'Reach','Weekly report','text','Write the weekly report','Spend 806, 22 leads.']);
  assert.deepEqual([earlier.runs.map((/** @type {any} */ one)=>one.session),older,canWrite],[[session],false,role!=='viewer'],role);
 }
});

test('what is no run of the Agent\'s own is "not found"',async()=>{
 for(const over of [{agent:'not-an-id'},{agent:randomUUID()},{agent:shared},{session:'cron_notarun_1'},{session:'../x'},{routine:'ff00000000ff'},{routine:''}]) assert.deepEqual(await ask('owner',over),{kind:'missing'},JSON.stringify(over));
});

test('a run the Engine does not say is said unread, never "not found"',async()=>{
 engine.settings.managedFail=(/** @type {string} */ method,/** @type {string} */ path)=>method==='GET'&&String(path).includes(`/routine-runs/${routine.id}`)?503:null;
 try { assert.deepEqual((await ask('owner')).data,{company,canWrite:true,run:null,older:false,earlier:null}); } finally { engine.settings.managedFail=null; }
});
