import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { companyAsked } from './screen-asked.mjs';

// #5786: what Settings is drawn from is one read for its frame and one for each section, which its page calls and
// GET /api/screens/settings and GET /api/screens/settings-section answer.
const gateKey='a'.repeat(64);
process.env.PLAN_BOARD_ADDRESS='http://plan-board.test'; process.env.PLAN_BOARD_KEY=gateKey; process.env.APP_ORIGIN='https://app.test'; process.env.GTMWORKS_VERSION='v1.2.3';
const {GET:frameRoute}=await import('../app/api/screens/settings/route.ts');
const {GET:sectionRoute}=await import('../app/api/screens/settings-section/route.ts');
const {settingsFrame,settingsSection}=await import('../app/c/[slug]/settings/screen-read.ts');
const {routePermissions}=await import('../lib/route-permissions.mjs');
const {settingsSections}=await import('../lib/settings-sections.mjs');
const {forgetKept,keepRead,keptKey}=await import('../lib/settings-part-kept.mjs');
const {engineOf}=await import('../lib/company-engine.mjs');

const place=await companyAsked(); const {company,agent,people,rows,addons,down,functions,install,grants,engine}=place;
after(()=>engine.close());
const roles=['owner','manager','contributor','viewer'];
const second=randomUUID(), secret='never-in-an-answer';
rows.companies[0]={...rows.companies[0],short_name:'Salt',website:'https://saltmarsh.test',description:'Boats and their sails',ai_enabled:true,default_effort:'high'};
rows.hermes_agents.push({id:second,company_id:company,connection_id:randomUUID(),name:'Nadir',is_default:false});
Object.assign(rows,{
 agent_looks:[{company_id:company,agent_id:agent,shape:'circle',colour:'blue',temperament:'neat',auto_shape:'circle',auto_colour:'blue',auto_temperament:'neat',picked_shape:null,picked_colour:null,picked_temperament:null,changed_at:null,kept_name:null}],
 member_agent_access:[{company_id:company,person_id:people.viewer,agent_id:second}],
 member_invitations:[{id:randomUUID(),company_id:company,email:'asked@saltmarsh.test',role:'viewer',claimed_at:null,ended_at:'2026-01-01T00:00:00Z'},{id:randomUUID(),company_id:company,email:'open@saltmarsh.test',role:'viewer',claimed_at:null,ended_at:null}],
 member_audit:[{id:1,company_id:company,actor_id:null,actor_name:'The first import',person_id:people.viewer,person_name:'Omid Vale',action:'UPDATE',created_at:'2026-01-02T00:00:00Z',before_data:{role:'manager',phone:'a column no line shows'},after_data:{role:'viewer',phone:'a column no line shows'}}],
 member_notes:roles.map(role=>({company_id:company,person_id:people[role],note:`Note of the ${role}`})),
 outside_assistant_uses:[{person_id:people.owner,client_id:'client-1',last_used_at:'2026-01-03T00:00:00Z'}],
 company_log:[{company_id:company,action:'company_knowledge_changed',details:{part:'voice'},actor_id:people.manager,actor_name:'An older name',created_at:'2026-01-04T00:00:00Z'}],
 provider_order:[{company_id:company,provider:'anthropic',account:'key',name:'The studio key',place:1,enabled:true}],
});
for(const person of rows.people) Object.assign(person,{bio:`Bio of ${person.name}`,answers_told:true,voice_longest_recording:60,voice_turn_end:null,voice_thinking_sound:'tick'});
// Every row holds a secret, as some tables do: no read names that column.
for(const table of Object.values(rows)) for(const row of table) Object.assign(row,{secret_hash:secret,key_encrypted:secret});
for(const role of roles) grants[people[role]]=[{client:{id:'client-1',name:`Desk helper of the ${role}`,secret},granted_at:'2026-01-01T00:00:00Z',refresh_token:secret}];
Object.assign(functions,{
 pending_invite_links:()=>[{id:'link-1',label:'The new writer',role:'contributor',made_by_name:'Nour Adel',ends_at:'2027-01-01T00:00:00Z',agents:['Nadir']}],
 invite_link_joins:()=>[{link:'link-2',label:'The old writer',role:'contributor',person_name:'Lina Park',used_at:'2026-01-01T00:00:00Z'}],
 company_addable_people:()=>[{person_id:people.stranger,name:'Ivo Lund',company:'Elsewhere'}],
 company_outside_assistants:()=>[{person_id:people.viewer,person_name:'Omid Vale',client_id:'client-2',assistant_name:'Phone helper',granted_at:'2026-01-01T00:00:00Z',last_used_at:null}],
 company_addons:()=>[{addon:'plan-board',on:true,removed:false,erasing:false,version:'v9.9.9',state:'idle',changedAt:null}],
 company_last_active:()=>[{person_id:people.manager,last_active_at:'2026-01-05T00:00:00Z'}],
 company_board_counts:()=>[{person_id:people.manager,boards:3}],
 agent_face_states:()=>[{agent:second,state:'stuck',working:false,waiting:false,failed_at:null,failed_conversation:null,last_work_at:null,created_at:null,woken_at:null}],
});
// So does every row a database function gives.
for(const [name,rowsOf] of Object.entries(functions)) functions[name]=(/** @type {any[]} */ ...given)=>{ const answer=rowsOf(...given); return Array.isArray(answer)?answer.map(row=>({...row,secret_hash:secret,key_encrypted:secret})):answer; };
addons.push('plan-board');

const query=(/** @type {Record<string,string>} */ values)=>`?${new URLSearchParams({slug:'saltmarsh',...values})}`;
const frame=(/** @type {string|null} */ who,values={})=>place.ask(frameRoute,who,query(values));
const section=(/** @type {string|null} */ who,values={})=>place.ask(sectionRoute,who,query(values));
/** What `who` opens at `name`. @param {string} who @param {string} name @returns {Promise<any>} */
const opened=async(who,name)=>{ const {status,body}=await section(who,{section:name}); assert.deepEqual([status,body.kind],[200,'screen'],`${who} ${name}`); return body.data; };
/** Runs `work` with the reads named not answering. @param {string[]} names @param {()=>Promise<void>} work */
const without=async(names,work)=>{ names.forEach(name=>down.add(name)); try { await work(); } finally { names.forEach(name=>down.delete(name)); } };

const every=settingsSections.map(([key])=>key);
const viewers=['members','lines','agents','profile','account','about'];
const contributors=[...viewers,'company','knowledge','learning','routines','apps','models','capabilities','your-voice'];
const managers=[...contributors,'usage','voice'];
/** @type {Record<string,string[]>} */
const opens={viewer:viewers,contributor:contributors,manager:managers,owner:[...managers,'addons','sign-ins','tools']};

test('both routes are in the permission table',()=>{
 for(const screen of ['settings','settings-section']) assert.deepEqual(routePermissions[`app/api/screens/${screen}/route.ts`],{GET:'public'},screen);
});

test('the frame is each Role\'s own, whichever section the address names',async()=>{
 for(const role of roles) for(const values of [{},{section:'models'}]) {
  const {status,cache,body}=await frame(role,values);
  assert.deepEqual([status,cache,body.kind,body.person],[200,'no-store','screen',people[role]],role);
  assert.deepEqual({...body.data,looks:Object.keys(body.data.looks.agents)},{company:{id:company,name:'Saltmarsh'},role,installOwner:false,looks:[agent]},role);
 }
 install.owner=people.viewer;
 try { assert.equal((await frame('viewer')).body.data.installOwner,true); } finally { install.owner=null; }
});

test('each Role is opened its own sections, and for another\'s its first, which names the one asked for',async()=>{
 for(const role of roles) for(const name of every) {
  const {section:open,refused,readOnly}=await opened(role,name), theirs=opens[role].includes(name);
  assert.deepEqual([open,refused],theirs?[name,null]:[role==='viewer'?'agents':'company',settingsSections.find(([key])=>key===name)?.[1]],`${role} ${name}`);
  assert.equal(readOnly===null,role==='owner'||role==='manager',`${role} ${name}`);
 }
 // Who may change the section is named by its own permission (#3404).
 assert.deepEqual([(await opened('contributor','company')).readOnly,(await opened('contributor','knowledge')).readOnly],['settingsRO','settingsROManagers']);
 for(const values of [{},{section:'no-such-section'}]) assert.deepEqual((({section:open,refused})=>[open,refused])((await section('owner',values)).body.data),['company',null]);
 // The install owner's two are theirs, Backup whatever their Role.
 install.owner=people.viewer;
 try { assert.deepEqual([(await opened('viewer','backup')).section,(await opened('viewer','hermes')).section],['backup','agents']); } finally { install.owner=null; }
 install.owner=people.owner;
 try { assert.equal((await opened('owner','hermes')).section,'hermes'); } finally { install.owner=null; }
});

test('each section\'s read has what the section shows',async()=>{
 const of=async(/** @type {string} */ name,who='owner')=>{ const {readAt,kept,query,...own}=await opened(who,name); for(const shared of ['section','refused','readOnly']) delete own[shared]; assert.ok(Math.abs(Date.now()-readAt)<60000); assert.deepEqual(query,{section:name}); assert.deepEqual(kept,name==='usage'?{company,reads:{}}:{company,reads:{},section:name},name); return own; };
 assert.deepEqual(await of('company'),{solo:false,count:4,details:{shortName:'Salt',website:'https://saltmarsh.test',description:'Boats and their sails',logo:null,ai:true}});
 assert.deepEqual(await of('agents'),{agents:[{id:agent,name:'Mira',is_default:true,state:'idle'},{id:second,name:'Nadir',is_default:false,state:'stuck'}]});
 assert.deepEqual(await of('capabilities'),{main:{id:agent,name:'Mira'}});
 // The last editor by the name they have now (#3418), and none for a part nobody edited.
 const knowledge=async(/** @type {string} */ part)=>(await section('owner',{section:'knowledge',part})).body.data;
 assert.deepEqual((({part,edit,agents})=>[part,edit,agents.length])(await knowledge('voice')),['voice',{actor_id:people.manager,actor_name:'Sam Reed',created_at:'2026-01-04T00:00:00Z'},2]);
 assert.equal((await knowledge('banned')).edit,null);
 assert.deepEqual(await of('learning'),{stored:{state:'found',agents:[{id:agent,name:'Mira',learned:null}]}});
 assert.deepEqual(await of('models'),{names:{'anthropic:key':'The studio key'},order:{'anthropic:key':{place:1,enabled:true}},defaultEffort:'high'});
 assert.match((await of('apps')).engineApi,/^http:\/\/127\.[0-9.]+:\d+\/p\/[^/]+\/v1$/);
 assert.deepEqual(await of('profile'),{profile:{person:people.owner,name:'Nour Adel',username:null,bio:'Bio of Nour Adel',photo:null}});
 assert.deepEqual(await of('your-voice'),{preferences:{longestRecording:60,turnEnd:null,thinkingSound:'tick'}});
 assert.deepEqual(await of('account'),{personName:'Nour Adel',note:'Note of the owner',planBoard:true,push:true,choices:{reduceMotion:false,showSuggestions:true,answersTold:true},
  assistants:[{id:'client-1',name:'Desk helper of the owner',granted_at:'2026-01-01T00:00:00Z',last_used_at:'2026-01-03T00:00:00Z'}],usesUnread:false});
 assert.deepEqual(await of('addons'),{rows:[{addon:'plan-board',on:true,removed:false,erasing:false,version:'v9.9.9',state:'idle',changedAt:null}],available:true,bySource:false});
 const about=await of('about'); assert.deepEqual([about.version,about.notes.length,about.notesInAll>5],['v1.2.3',5,true]);
 for(const name of ['lines','routines','sign-ins','tools','usage','voice']) assert.deepEqual(await of(name),{},name);
 const members=await of('members');
 // The strongest Role first, each with their last active time and their Plan boards.
 assert.deepEqual(members.members.map((/** @type {any} */ one)=>[one.role,one.people.name,one.last_active_at,one.boards]),[['owner','Nour Adel',null,0],['manager','Sam Reed','2026-01-05T00:00:00Z',3],['contributor','Lina Park',null,0],['viewer','Omid Vale',null,0]]);
 assert.deepEqual([members.access,members.ended.map((/** @type {any} */ one)=>one.email),members.audit.count,members.audit.entries[0].before_data],[[`${people.viewer}:${second}`],['asked@saltmarsh.test'],1,{role:'manager'}]);
});

test('a Company worked alone is told of its first invitation alone, and only an Administrator is',async()=>{
 rows.companies[0].work_mode='alone';
 try {
  const [owner,manager]=[await opened('owner','members'),await opened('manager','members')];
  assert.deepEqual([owner.solo,owner.members,owner.access,owner.audit,owner.agents.length,owner.links.length],[true,null,null,null,2,1]);
  assert.deepEqual(['members','agents','access','ended','links','joined','candidates','assistants','audit'].map(name=>manager[name]),Array(9).fill(null));
  assert.equal((await opened('owner','company')).count,0);
 } finally { rows.companies[0].work_mode=null; }
});

// Each value is somewhere in a section; who is told it, and nobody else in any section's answer.
test('a value a Role may not see is in none of its answers',async()=>{
 const admins=['owner'], leads=['owner','manager'], writers=['owner','manager','contributor'];
 /** @type {[string,string[]][]} */
 const told=[['asked@saltmarsh.test',leads],[`${people.viewer}:${second}`,leads],['The new writer',admins],['The old writer',admins],['Ivo Lund',admins],['Phone helper',admins],['v9.9.9',admins],
  ['The first import',writers],['Boats and their sails',writers],['The studio key',writers],[(await opened('owner','apps')).engineApi,writers],['2026-01-04T00:00:00Z',writers],
  ...roles.map(role=>/** @type {[string,string[]]} */([`Note of the ${role}`,[role]])),...rows.people.filter(person=>roles.some(role=>people[role]===person.id)).map(person=>/** @type {[string,string[]]} */([`Bio of ${person.name}`,roles.filter(role=>people[role]===person.id)])),
  ...roles.map(role=>/** @type {[string,string[]]} */([`Desk helper of the ${role}`,[role]])),['v1.2.3',roles]];
 for(const role of roles) {
  const answers=await Promise.all([undefined,...every].map(async name=>JSON.stringify([(await frame(role,name?{section:name}:{})).body,(await section(role,name?{section:name}:{})).body])));
  for(const [value,who] of told) assert.equal(answers.some(answer=>answer.includes(value)),who.includes(role),`${role}: ${value}`);
 }
 // The Members' own list: a Contributor and a Viewer are handed no part of a change they may not make.
 for(const role of ['contributor','viewer']) {
  const data=await opened(role,'members');
  assert.deepEqual(['agents','access','ended','links','joined','candidates','assistants'].map(name=>data[name]),Array(7).fill(null),role);
  assert.equal(data.audit===null,role==='viewer',role);
 }
});

test('no key, token or secret is in any answer',async()=>{
 const kept=[secret,gateKey,engine.settings.key,process.env.SUPABASE_SERVICE_ROLE_KEY,process.env.WEBHOOK_ENCRYPTION_KEY].filter(value=>typeof value==='string'&&value!=='');
 assert.ok(kept.length>=4);
 install.owner=people.owner;
 try {
  for(const role of roles) for(const name of every) for(const {body} of [await frame(role,{section:name}),await section(role,{section:name})]) {
   const text=JSON.stringify(body);
   for(const value of kept) assert.equal(text.includes(value),false,`${role} ${name}`);
   JSON.stringify(body,(key,value)=>{ assert.doesNotMatch(key,/secret|token|password|encrypted/i,`${role} ${name}`); return value; });
  }
 } finally { install.owner=null; }
});

test('opening a section reads no other\'s: each asks for its own beside who the reader is',async()=>{
 /** @param {string} name */
 const asked=async name=>{ await opened('owner',name); return place.asked().slice(); };
 const reader=await asked('lines');
 /** @type {Record<string,string[]>} */
 const own={company:['companies','members'],members:['members','hermes_agents','member_agent_access','member_invitations','pending_invite_links','invite_link_joins','company_addable_people','company_outside_assistants','member_audit','company_last_active','addons_on','company_board_counts'],
  knowledge:['company_log','hermes_agents','people'],addons:['company_addons'],agents:['hermes_agents','agent_face_states'],learning:['company_app_agents'],models:['provider_order','provider_order','companies'],capabilities:['hermes_agents'],
  profile:['people'],account:['member_notes','listGrants','outside_assistant_uses','addons_on','people'],'your-voice':['people']};
 for(const name of opens.owner) {
  const left=(await asked(name)).filter(one=>one!=='touch_member_activity'); for(const one of reader) { const at=left.indexOf(one); if(at>=0) left.splice(at,1); }
  assert.deepEqual(left.sort(),(own[name]??[]).sort(),name);
 }
 // The frame asks for the looks its faces wear, and for no section.
 await frame('owner',{section:'members'}); const all=place.asked().slice();
 for(const one of reader) { const at=all.indexOf(one); if(at>=0) all.splice(at,1); }
 assert.deepEqual(all.filter(one=>one!=='touch_member_activity'),['agent_looks']);
});

test('a signed-out reader is sent to sign in, with the way back to what they asked for',async()=>{
 /** @type {[Record<string,string>,string][]} */
 const ways=[[{},'/c/saltmarsh/settings'],[{section:'usage',period:'30'},'/c/saltmarsh/settings?section=usage&period=30'],[{app:'notion',section:'apps',signin:'failed'},'/c/saltmarsh/settings?section=apps&app=notion'],
  [{section:'routines',agent:'a-1',routine:'r-1'},'/c/saltmarsh/settings?section=routines&agent=a-1&routine=r-1']];
 for(const ask of [frame,section]) for(const [values,back] of ways) assert.deepEqual(await ask(null,values),{status:200,cache:'no-store',body:{kind:'go',to:`/sign-in?next=${encodeURIComponent(back)}`}});
});

test('an old address of an Agent\'s settings goes to the Agent\'s own page',async()=>{
 /** @type {[Record<string,string>,string][]} */
 const ways=[[{agent},`/c/saltmarsh/agents/${agent}/settings`],[{section:'agents',agent,tab:'memory'},`/c/saltmarsh/agents/${agent}/memory`],[{agent,tab:'advanced'},`/c/saltmarsh/agents/${agent}/settings?view=advanced`]];
 for(const ask of [frame,section]) for(const [values,to] of ways) assert.deepEqual((await ask('owner',values)).body,{kind:'go',to});
});

test('a removed Member is sent where they are told so, and a person of another Company, or an address of none, is "not found"',async()=>{
 for(const route of [frameRoute,sectionRoute]) {
  assert.deepEqual((await place.ask(route,'left','?slug=saltmarsh&section=about')).body,{kind:'go',to:'/no-company?removed=Saltmarsh'});
  for(const asked of ['?slug=saltmarsh','?slug=saltmarsh&section=about','?slug=nowhere','']) assert.deepEqual(await place.ask(route,'stranger',asked),{status:200,cache:'no-store',body:{kind:'missing'}},asked);
 }
});

test('a read that failed is 503, and a part the section says it could not read stays in its answer',async t=>{
 t.mock.method(console,'error',()=>{});
 const unread={status:503,cache:'no-store',body:{error:'screenUnread'}};
 for(const name of ['session_person','companies','members']) await without([name],async()=>{ for(const ask of [frame,section]) assert.deepEqual(await ask('owner',{section:'about'}),unread,name); });
 // The lists Members and Agents are: never a team of nobody, or Agents nobody sees (#777).
 await without(['hermes_agents'],async()=>{ for(const name of ['members','agents']) assert.deepEqual(await section('owner',{section:name}),unread,name); });
 await without(['member_agent_access'],async()=>assert.deepEqual(await section('owner',{section:'members'}),unread));
 await without(['member_audit','company_outside_assistants','addons_on','company_last_active','company_addable_people'],async()=>{
  const data=await opened('owner','members');
  assert.deepEqual([data.audit,data.assistants,data.candidates,data.members[1].boards,data.members[1].last_active_at],[{entries:null,count:0},{all:null},[],null,null]);
 });
 // How many Members there are is unknown, never none (#5820).
 await without(['count members'],async()=>assert.deepEqual((({solo,count,details})=>[solo,count,details.shortName])(await opened('owner','company')),[false,null,'Salt']));
 await without(['company_log'],async()=>assert.equal((await opened('owner','knowledge')).edit,false));
 await without(['company_addons'],async()=>assert.equal((await opened('owner','addons')).rows,null));
 await without(['provider_order'],async()=>assert.deepEqual((({names,order})=>[names,order])(await opened('owner','models')),[{},null]));
 await without(['company_app_agents'],async()=>assert.deepEqual((await opened('owner','learning')).stored,{state:'failed',agents:null}));
 await without(['member_notes','listGrants','addons_on'],async()=>assert.deepEqual((({note,assistants,usesUnread,planBoard})=>[note,assistants,usesUnread,planBoard])(await opened('owner','account')),[null,null,false,false]));
 await without(['outside_assistant_uses'],async()=>assert.deepEqual((({assistants,usesUnread})=>[assistants[0].last_used_at,usesUnread])(await opened('owner','account')),[null,true]));
 // The looks alone unread draw every face plain.
 await without(['agent_looks'],async()=>assert.deepEqual((await frame('owner')).body.data.looks,{agents:{},removed:{}}));
});

test('every value of both reads is one JSON carries unchanged, what the web process kept of a part among them',async()=>{
 const record=await engineOf(company); assert.ok(record);
 // A kept read is what the Engine's answer became here, which may name a value it has none of.
 keepRead(keptKey({company,engine:record.address,person:people.owner,role:'owner',seen:[{agent,profile:place.profile}],part:'models'}),
  {data:{state:'found',models:[{id:'m-1',note:undefined}]},readAt:Date.now(),engine:record.address,profiles:1,good:true,company,person:people.owner,section:'models'});
 install.owner=people.owner;
 try {
  for(const who of [...roles,'left','stranger',null]) for(const name of [undefined,...every]) for(const read of [settingsFrame,settingsSection]) {
   const answer=await place.as(who,()=>read({slug:'saltmarsh',query:name?{section:name}:{}}));
   assert.deepStrictEqual(JSON.parse(JSON.stringify(answer)),answer,`${who} ${name}`);
  }
  assert.deepEqual((await opened('owner','models')).kept.reads['models|||0']?.data,{state:'found',models:[{id:'m-1'}]});
  // It is that reader's alone.
  assert.deepEqual((await opened('manager','models')).kept.reads,{});
 } finally { install.owner=null; forgetKept(); }
});
