import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { companyAsked, provesScreen } from './screen-asked.mjs';

// #5783: what the frame around every page of a Company is drawn from is one read, which its layout calls and
// GET /api/screens/frame answers.
const {GET}=await import('../app/api/screens/frame/route.ts');
const {frameScreen}=await import('../app/c/[slug]/frame-read.ts');

const place=await companyAsked(); const {agent,people,rows,addons,functions,down,engine}=place;
Object.assign(functions,{is_company_guest:()=>false,waiting_list:()=>[],sidebar_view_kept:()=>({view:null,revision:3})}); addons.push('plan-board');
after(()=>engine.close());
const ask=(/** @type {string|null} */ who,query='?slug=saltmarsh')=>place.ask(GET,who,query);

provesScreen(place,{screen:'frame',GET,query:'',back:'/c/saltmarsh',reads:[()=>frameScreen({slug:'saltmarsh'})]});

test('each Role is answered its own frame: what it may write, and the ready-made roles an Administrator\'s alone',async()=>{
 const names=/** @type {Record<string,string>} */({owner:'Nour Adel',manager:'Sam Reed',contributor:'Lina Park',viewer:'Omid Vale'});
 for(const role of Object.keys(names)) {
  const {status,cache,body:{kind,person,data}}=await ask(role);
  assert.deepEqual([status,cache,kind,person,data.role,data.name,data.canWrite,data.installOwner],[200,'no-store','screen',people[role],role,names[role],role!=='viewer',false],role);
  assert.equal(data.readyRoles!==null,role==='owner',role);
  assert.deepEqual([data.company.slug,data.companies],['saltmarsh',[{slug:'saltmarsh',name:'Saltmarsh'}]],role);
  assert.deepEqual(data.agents.map((/** @type {any} */ one)=>[one.id,one.name,one.is_default,one.fresh]),[[agent,'Mira',true,false]],role);
 }
});

test('the Add-ons that are on and the kept view are the reader\'s, and a part the frame itself says it could not read is null',async t=>{
 t.mock.method(console,'error',()=>{});
 const {addons:on,view,waiting}=(await ask('owner')).body.data;
 assert.deepEqual([on.on,view,waiting],[['plan-board'],{known:true,view:null,revision:3},0]);
 for(const name of ['waiting_list','addons_on','sidebar_view_kept']) down.add(name);
 try { const {status,body:{data}}=await ask('owner'); assert.deepEqual([status,data.waiting,data.addons,data.view],[200,null,{on:[],at:null},{known:false,view:null,revision:0}]); }
 finally { down.clear(); }
});

test('an Agent made at the reader\'s request is new to them alone',async()=>{
 const made={...rows.hermes_agents[0],id:'11111111-1111-4111-8111-111111111111',name:'Noor',is_default:false,requested_by:people.manager};
 rows.hermes_agents.push(made);
 try {
  const fresh=async(/** @type {string} */ who)=>(await ask(who)).body.data.agents.map((/** @type {any} */ one)=>[one.name,one.fresh]);
  assert.deepEqual(await fresh('manager'),[['Mira',false],['Noor',true]]);
  assert.deepEqual(await fresh('owner'),[['Mira',false],['Noor',false]]);
 } finally { rows.hermes_agents.pop(); }
});

test('one request asks who is signed in, their Companies and the Members once',async()=>{
 await ask('owner');
 const times=(/** @type {string} */ name)=>place.asked().filter(asked=>asked===name).length;
 assert.deepEqual([times('session_person'),times('companies'),times('members')],[1,1,1]);
});
