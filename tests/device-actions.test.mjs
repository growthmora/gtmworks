import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server.js';
import { companyAsked } from './screen-asked.mjs';
import { serverDrawn } from '../scripts/server-drawn.mjs';

// #5783: the Device app calls a server action by its name, at POST /api/actions/<name>, from a list. The gate is the one
// each action has: its own line of `actionPermissions`. tests/server-drawn.test.mjs holds every other action to a list.
const {POST}=await import('../app/api/actions/[name]/route.ts');
const {deviceActions,formActions}=await import('../lib/device-actions.ts');
const {actionPermissions}=await import('../lib/route-permissions.mjs');

const place=await companyAsked(); const {company,agent,people,engine}=place;
after(()=>engine.close());
Object.assign(place.functions,{set_voice_preferences:()=>null,save_member_note:()=>null});
/** @param {string|null} who @param {string} name @param {unknown} given @param {Record<string,string>} headers */
const call=(who,name,given,headers={})=>place.as(who,async()=>{
 const answer=await POST(new NextRequest(`http://app.test/api/actions/${name}`,{method:'POST',headers:{host:'app.test',origin:'http://app.test',...headers},body:typeof given==='string'?given:JSON.stringify(given)}),{params:Promise.resolve({name})});
 return {status:answer.status,cache:answer.headers.get('cache-control'),unknown:answer.headers.get('x-nextjs-action-not-found'),body:await answer.json()};
});

// What each action takes after the Company, in the shape its screen gives it, so a caller who may run it gets past its gate.
const chat=randomUUID(), link=randomUUID(), person=people.contributor;
const rest=/** @type {Record<string,unknown[]>} */({
 addMemberFromCompany:[person,'viewer',[]],archiveConversations:['archive',[chat],[]],cancelInviteLink:[link],changeAgentLook:[agent,'colour','blue'],
 changeMember:[person,{op:'remove'}],conversationListPage:['current',{},null],conversationSessionId:[chat],countBusinessLineCards:['retail'],
 deleteAddonData:['plan-board','Saltmarsh'],deleteConversation:[chat],editBusinessLine:['retail',{name:'Retail',description:''},'Shops',''],installAddon:['plan-board'],
 leaveCompany:[],makeBusinessLine:['Retail','Shops'],makeInviteLink:['Ada','viewer',[]],makePasswordLink:[person],markConversations:['pin',[chat],true],
 pickedAgentDetails:[agent,'saltmarsh'],readAgentSeers:[agent],readAgentSeersPage:[agent],removeAddon:['plan-board'],removeBusinessLine:['retail'],renameConversation:[chat,'Spring'],resetAgentLook:[agent],
 revokeCompanyOutsideAssistant:[person,randomUUID(),'2026-01-02T10:00:00.000Z'],saveCompanyKnowledge:['about','','Boats'],searchBoxConversations:[],searchBoxMessages:['spring'],
 searchBoxPeople:[],setAgentVisible:[person,agent,true],updateAddon:['plan-board'],
});
// Those that take their Company inside one thing: a form's pairs, or plain values.
const whole=/** @type {Record<string,unknown[]>} */({
 chooseWorkMode:[{},[['company',company],['slug','saltmarsh'],['choice','alone']]],saveMemberNote:[{company,note:'Answer in short points.'}],
 writeSkill:[{company,slug:'saltmarsh',agent,content:'---\nname: recap\ndescription: Weekly recap\n---\n\nWrite the recap.'}],
});
const given=(/** @type {string} */ name)=>whole[name]??[company,...rest[name]??[]];
const roles=['viewer','contributor','manager','owner'];
const levels=/** @type {Record<string,string>} */(/** @type {unknown} */(actionPermissions));
const ofACompany=Object.keys(deviceActions).filter(name=>roles.includes(levels[name]));
/** What the database was asked beyond who the caller is and their Role. */
const past=()=>{ const asked=place.asked().filter(name=>!['session_person','is_company_guest'].includes(name)), role=asked.indexOf('members'); return asked.filter((_,at)=>at!==role); };

test('each name on the list opens the action of that name',async()=>{
 for(const [name,load] of Object.entries(deviceActions)) assert.equal(typeof (/** @type {any} */(await load()))[name],'function',name);
});

test('each action is refused to every Role below its line, to a person of another Company and signed out',async t=>{
 t.mock.method(console,'error',()=>{});
 for(const name of ofACompany) {
  const below=roles.slice(0,roles.indexOf(levels[name]));
  for(const who of [...below,'left','stranger',null]) {
   const {status}=await call(who,name,given(name));
   assert.equal(status,200,`${name} answers ${who} its own refusal`);
   assert.deepEqual(past(),[],`${name} is refused to ${who} before it reads or writes anything`);
  }
  // The same call from the Role its line names gets past the gate, so the refusals above are the gate's.
  await call(levels[name],name,given(name));
  assert.notDeepEqual(past(),[],`${name} runs for ${levels[name]}`);
 }
});

test('an action of the person\'s own is refused signed out',async()=>{
 const own=Object.keys(deviceActions).filter(name=>!ofACompany.includes(name));
 assert.deepEqual(own.map(name=>[name,levels[name]]),[['revokeOutsideAssistant','signedIn'],['saveVoicePreferences','signedIn']]);
 const chosen={longestRecording:60,turnEnd:null,thinkingSound:'tick'};
 for(const [name,sent] of /** @type {[string,unknown][]} */([['revokeOutsideAssistant','client'],['saveVoicePreferences',chosen]])) {
  await call(null,name,[sent]);
  assert.deepEqual(past(),[],name);
 }
 // Signed in, the person's choices are kept as they were sent, and one the page does not offer is refused before anything is.
 assert.equal((await call('viewer','saveVoicePreferences',[chosen])).body,'');
 assert.deepEqual(past(),['set_voice_preferences']);
 for(const other of [{...chosen,longestRecording:45},{...chosen,thinkingSound:'bell'},{...chosen,turnEnd:true},{longestRecording:60},{},'x',null]) {
  assert.match((await call('viewer','saveVoicePreferences',[other])).body,/^Could/);
  assert.deepEqual(past(),[],JSON.stringify(other));
 }
});

test('a page of another site runs none of them',async()=>{
 for(const name of Object.keys(deviceActions)) for(const origin of ['https://elsewhere.test','null']) {
  assert.deepEqual(await call('owner',name,given(name),{origin}),{status:403,cache:'no-store',unknown:null,body:{error:'notAllowed'}},name);
  assert.deepEqual(place.asked(),[],name);
 }
});

test('a name not on the list is "not found", one left to its screen among them, said as Next says it',async()=>{
 for(const name of ['nothingHere','toString','__proto__','constructor',...Object.keys(serverDrawn().actions)])
  assert.deepEqual(await call('owner',name,[]),{status:404,cache:'no-store',unknown:'1',body:{error:'actionNotFound'}},name);
});

test('an action asked by the files of another build is "not found", as Next\'s own are, and never run',async t=>{
 process.env.NEXT_DEPLOYMENT_ID='gserving'; t.after(()=>{ delete process.env.NEXT_DEPLOYMENT_ID; });
 assert.equal((await call('viewer','searchBoxPeople',[company],{'x-deployment-id':'gbefore'})).unknown,'1');
 assert.deepEqual(place.asked(),[]);
 assert.equal((await call('viewer','searchBoxPeople',[company],{'x-deployment-id':'gserving'})).status,200);
});

test('the note for the Agents is refused as its box says before it is kept',async()=>{
 const save=async(/** @type {unknown} */ note)=>{ const {body}=await call('viewer','saveMemberNote',[{company,note}]); return [body,past()]; };
 assert.deepEqual(await save('Answer in short points.'),['memberNoteSaved',['save_member_note']]);
 assert.deepEqual(await save('x'.repeat(4001)),['memberNoteTooLong',[]]);
 assert.deepEqual(await save('my api key: sk-abcdefghijklmnopqrstuvwx'),['memberNoteSecret',[]]);
 assert.deepEqual(await save(null),['memberNoteFailed',[]]);
 for(const sent of [[],[null]]) assert.deepEqual([(await call('viewer','saveMemberNote',sent)).body,past()],['memberNoteFailed',[]]);
});

test('a Skill refused by the Role, by what was sent or by its text says so to its box',async t=>{
 t.mock.method(console,'error',()=>{});
 const write=async(/** @type {string} */ who,/** @type {unknown[]} */ sent)=>(await call(who,'writeSkill',sent)).body;
 const notAllowed={state:'problem',problem:'skillProblemNotAllowed'};
 assert.deepEqual(await write('contributor',given('writeSkill')),notAllowed);
 assert.deepEqual(await write('manager',[null]),notAllowed);
 assert.deepEqual(await write('manager',[{company,slug:'saltmarsh',agent,content:''}]),{state:'problem',problem:'skillProblemHeader'});
});

test('a picked Agent\'s details are answered as plain data to a Member who sees the Agent (#5784)',async()=>{
 const {status,body}=await call('viewer','pickedAgentDetails',[company,agent,'saltmarsh']);
 assert.deepEqual([status,body.tab,body.of.agent,body.of.name,body.of.role,body.unread,body.log],[200,'activity',agent,'Mira','viewer',false,{entries:[],count:0}]);
});

test('what the action returns is the answer, and what is no list of arguments is refused',async()=>{
 const listed=await call('viewer','searchBoxPeople',[company]);
 assert.deepEqual([listed.status,listed.cache,listed.body.map((/** @type {any} */ one)=>one.name).sort()],[200,'no-store',['Lina Park','Nour Adel','Omid Vale','Sam Reed']]);
 for(const body of ['{"0":1}','not json','null','']) assert.deepEqual((await call('viewer','searchBoxPeople',body)).body,{error:'actionInvalid'},body);
 assert.deepEqual(await call('viewer','searchBoxPeople',[company,'x'.repeat(1024*1024)]),{status:413,cache:'no-store',unknown:null,body:{error:'actionInvalid'}});
 // A form's fields are pairs of words.
 assert.deepEqual([...formActions],['chooseWorkMode']);
 for(const fields of [[],[{}],[{},'company=1'],[{},[['company']]],[{},[['company',1]]]]) assert.equal((await call('owner','chooseWorkMode',fields)).status,400,JSON.stringify(fields));
 assert.deepEqual((await call('manager','chooseWorkMode',given('chooseWorkMode'))).body,{error:'firstRunFailed'});
});
