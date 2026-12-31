import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { companyAsked } from './screen-asked.mjs';

// #5787: what the Agents, an Agent's page, Skills and the Library are each drawn from is one read, which the page calls and
// GET /api/screens/<screen> answers.
const {GET:agentsRoute}=await import('../app/api/screens/agents/route.ts');
const {GET:agentRoute}=await import('../app/api/screens/agent/route.ts');
const {GET:skillsRoute}=await import('../app/api/screens/skills/route.ts');
const {GET:libraryRoute}=await import('../app/api/screens/library/route.ts');
const {agentPageTabs}=await import('../lib/agent-page.mjs');
const {routePermissions}=await import('../lib/route-permissions.mjs');

const place=await companyAsked(); const {company,agent,people,rows,down,engine}=place;
after(()=>engine.close());
// A second Agent, with a profile of its own, made at the Manager's request and not opened by them yet.
const writer=randomUUID(), own=`ag-${writer.replaceAll('-','')}`, made='2026-01-05T09:00:00.000Z', chat=randomUUID();
rows.hermes_agents.unshift({...rows.hermes_agents[0],id:writer,name:'Basil',is_default:false,created_at:made,requested_by:people.manager,requester:{name:'Sam Reed'},profile:own,own:true});
engine.settings.profiles.set(own,{soul:'',provider:'auto',model:'',key:engine.settings.key,config:{},credentials:{}});
engine.settings.skills.set(own,new Map([['weekly-recap','---\nname: weekly-recap\ndescription: Sums up the week\ntitle: The weekly recap\n---\nWrite it.']]));
rows.agent_faces.push({agent:writer,state:'asleep',working:false,waiting:false,failed_at:null,failed_conversation:null,last_work_at:null,created_at:made,woken_at:null});
rows.conversations.push({id:chat,company_id:company,agent_id:writer,person_id:people.contributor,last_message_at:made});
// What the log holds of it, newest first: a line of this week that names what it changed, one of who left, and one gtmworks wrote.
const entry=(/** @type {number} */ id,/** @type {string} */ at,/** @type {object} */ said)=>({id,created_at:at,company_id:company,actor_kind:'person',actor_id:people.owner,actor_name:null,subject:'agent',agent_id:writer,person_id:null,card_id:null,
 details:null,body:null,source:'company_audit',source_id:id,via:null,...said});
rows.company_log.push(entry(3,new Date().toISOString(),{action:'agent_setting_changed',details:{field:'name',old:'Bay',new:'Basil',kept_apart:'not on the page'}}),
 entry(2,'2026-01-06T09:00:00.000Z',{actor_id:people.left,action:'agent_setting_changed',details:{field:'name',old:'B',new:'Bay'},body:'Shorter'}),
 entry(1,made,{actor_kind:'system',actor_id:null,action:'agent_event_run',details:{webhook:'orders'}}));

const roles=['owner','manager','contributor','viewer'];
const agentQuery=(tab='',id=writer)=>`?slug=saltmarsh&agent=${id}${tab&&`&tab=${tab}`}`;
/** Each screen's route, its query, the address its page has, and the reads whose failure it cannot be drawn without.
 * @type {[string,(request:any)=>Promise<Response>,string,string,string[]][]} */
const screens=[
 ['agents',agentsRoute,'?slug=saltmarsh','/c/saltmarsh/agents',['hermes_agents']],
 ['agent',agentRoute,agentQuery('log'),`/c/saltmarsh/agents/${writer}/log`,['hermes_agents','company_log']],
 ['skills',skillsRoute,'?slug=saltmarsh','/c/saltmarsh/skills',[]],
 ['library',libraryRoute,'?slug=saltmarsh','/c/saltmarsh/library',[]],
];
const data=async(/** @type {(request:any)=>Promise<Response>} */ route,/** @type {string|null} */ who,/** @type {string} */ query)=>{
 const {status,cache,body}=await place.ask(route,who,query);
 assert.deepEqual([status,cache,body.kind,body.person],[200,'no-store','screen',who&&people[who]],`${who} ${query}`);
 return body.data;
};

for(const [name,route,query,address,needed] of screens) {
 test(`${name}: the route is in the permission table`,()=>assert.deepEqual(routePermissions[`app/api/screens/${name}/route.ts`],{GET:'public'}));

 test(`${name}: signed out is sent to sign in and back, a removed Member where they are told so, and anyone else finds nothing`,async()=>{
  const answer=(/** @type {string|null} */ who,asked=query)=>place.ask(route,who,asked).then(({status,body})=>[status,body]);
  assert.deepEqual(await answer(null),[200,{kind:'go',to:`/sign-in?next=${encodeURIComponent(address)}`}]);
  assert.deepEqual(await answer('left'),[200,{kind:'go',to:'/no-company?removed=Saltmarsh'}]);
  assert.deepEqual(await answer('stranger'),[200,{kind:'missing'}]);
  assert.deepEqual(await answer('owner',query.replace('saltmarsh','nowhere')),[200,{kind:'missing'}]);
 });

 test(`${name}: a read that failed is 503, and never signed out or "not found"`,async t=>{
  t.mock.method(console,'error',()=>{});
  for(const part of ['session_person','companies','members',...needed]) {
   down.add(part);
   try { assert.deepEqual(await place.ask(route,'owner',query),{status:503,cache:'no-store',body:{error:'screenUnread'}},part); } finally { down.delete(part); }
  }
 });
}

test('every value of each read is one JSON carries unchanged',async()=>{
 const {agentScreen,agentsScreen}=await import('../app/c/[slug]/agents/[[...rest]]/screen-read.ts');
 const {libraryScreen,skillsScreen}=await import('../app/c/[slug]/[[...section]]/screen-read.ts');
 const slug='saltmarsh';
 const reads=/** @type {[string,()=>Promise<unknown>][]} */([['agents',()=>agentsScreen({slug})],['library',()=>libraryScreen({slug})],['skills',()=>skillsScreen({slug,add:false})],['add',()=>skillsScreen({slug,add:true})],
  ...[agent,writer].flatMap(id=>agentPageTabs.map((/** @type {string} */ tab)=>[`${id} ${tab}`,()=>agentScreen({slug,parts:[id,tab],view:'advanced'})]))]);
 for(const who of [...roles,'left','stranger',null]) for(const [name,ask] of reads) {
  const read=await place.as(who,ask);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(read)),read,`${who} ${name}`);
 }
});

test('the Agents: the main one first, each with its state for the reader',async()=>{
 for(const role of roles) assert.deepEqual(await data(agentsRoute,role,'?slug=saltmarsh'),
  {company,role,agents:[{id:agent,name:'Mira',is_default:true,state:'idle'},{id:writer,name:'Basil',is_default:false,state:'asleep'}]});
});

test('an Agent\'s page: who it is, who asked for it, and only what its open tab shows',async()=>{
 for(const role of roles) {
  const read=await data(agentRoute,role,agentQuery('tools'));
  assert.deepEqual(read,{company:{id:company,name:'Saltmarsh'},role,personName:rows.people.find(row=>row.id===people[role])?.name,agent:{id:writer,name:'Basil',is_default:false},state:'asleep',
   made:{at:made,by:'Sam Reed',mine:role==='manager'},isNew:role==='manager',tab:'tools',advanced:false,activity:null,log:null,lastChat:null});
  // The person's own last chat is for whoever may write in it, and is theirs alone.
  assert.equal((await data(agentRoute,role,agentQuery('learning'))).lastChat,role==='contributor'?chat:null,role);
  // Advanced settings are an Administrator's, on Settings alone.
  assert.equal((await data(agentRoute,role,`${agentQuery('settings')}&view=advanced`)).advanced,role==='owner',role);
  assert.equal((await data(agentRoute,role,`${agentQuery('tools')}&view=advanced`)).advanced,false);
 }
 assert.deepEqual([(await data(agentRoute,'owner',agentQuery('',agent))).tab,(await data(agentRoute,'owner',agentQuery('',agent))).made],['activity',null]);
});

test('its Activity and its Log are the lines as they read, with no more of a row than its line says',async()=>{
 for(const role of ['owner','viewer']) {
  const {activity,log}=await data(agentRoute,role,agentQuery('activity'));
  assert.equal(log,null);
  assert.deepEqual([activity.run,activity.recent.map((/** @type {any} */ said)=>[said.id,said.by,said.to])],[null,[[3,'Nour Adel','Basil']]]);
  // The name it had is the Log's to say.
  assert.equal(JSON.stringify(activity).includes('Bay'),false);
  const shown=await data(agentRoute,role,agentQuery('log'));
  assert.equal(shown.activity,null);
  assert.equal(shown.log.count,3);
  assert.deepEqual(shown.log.entries.map((/** @type {any} */ said)=>[said.id,said.who.kind,said.who.name,said.from,said.to,said.note,said.obj]),[
   [3,'person','Nour Adel','Bay','Basil',null,null],[2,'person','Tess Moor','B','Bay','Shorter',null],[1,'system','gtmworks',null,null,null,'orders']]);
  assert.equal(JSON.stringify(shown).includes('not on the page'),false);
 }
});

test('an address that names no Agent the reader sees, or no tab, is "not found"',async()=>{
 for(const query of [agentQuery('',randomUUID()),agentQuery('nowhere'),`${agentQuery('log')}&tab=log`,'?slug=saltmarsh','?slug=saltmarsh&tab=log'])
  for(const who of ['owner','viewer']) assert.deepEqual((await place.ask(agentRoute,who,query)).body,{kind:'missing'},query);
 // Before anyone is asked who they are, as the page answers it.
 assert.deepEqual((await place.ask(agentRoute,null,agentQuery('nowhere'))).body,{kind:'missing'});
});

test('Skills: every Agent\'s, with the switches a Manager\'s and Add a skill for who may add one',async()=>{
 for(const role of roles) {
  const manage=role==='owner'||role==='manager', list=await data(skillsRoute,role,'?slug=saltmarsh');
  assert.deepEqual([list.company,list.manage,list.canAdd,list.adding],[company,manage,manage,null],role);
  // The Engine answers nothing for the main Agent's profile here, which the list says in its place.
  assert.deepEqual(list.skills.agents,[{id:agent,name:'Mira',own:false,read:false},{id:writer,name:'Basil',own:true,read:true}],role);
  assert.deepEqual(list.skills.skills.map((/** @type {any} */ skill)=>[skill.name,skill.title,skill.description,skill.on]),[['weekly-recap','The weekly recap','Sums up the week',{[writer]:true}]],role);
  // Add a skill opens for those alone, with the Agents that have a profile of their own; anyone else gets the list.
  for(const query of ['?slug=saltmarsh&add=1','?slug=saltmarsh&add']) {
   const add=await data(skillsRoute,role,query);
   assert.deepEqual([add.adding,add.skills],manage?[{writers:[{id:writer,name:'Basil'}],hub:role==='owner'},null]:[null,list.skills],role);
  }
 }
});

test('Skills the Engine could not be asked for are the screen\'s own to say',async()=>{
 down.add('company_app_agents');
 try {
  // With no Agent to write one into, only the hub is left to add from.
  assert.deepEqual(await data(skillsRoute,'owner','?slug=saltmarsh'),{company,manage:true,canAdd:true,adding:null,skills:null});
  assert.deepEqual(await data(skillsRoute,'manager','?slug=saltmarsh&add=1'),{company,manage:true,canAdd:false,adding:null,skills:null});
 } finally { down.delete('company_app_agents'); }
});

test('the Library names its Company, and leaves its files to the browser',async()=>{
 const calls=engine.settings.batches.length;
 for(const role of roles) assert.deepEqual(await data(libraryRoute,role,'?slug=saltmarsh'),{company});
 assert.equal(engine.settings.batches.length,calls,'the Engine is not asked');
});
