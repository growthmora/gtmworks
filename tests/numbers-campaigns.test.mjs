import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { engineServing, withNoEngine } from './engine-records.mjs';
import * as campaigns from '../lib/numbers-campaigns.mjs';
import * as permissions from '../lib/route-permissions.mjs';
import { isUuid } from '../lib/uuid.mjs';
import { knownZone } from '../lib/time-zone.mjs';
import { parsePeriod } from '../lib/numbers.mjs';

// #4200: the routes Numbers asks for its campaigns and for one campaign's ads, asked directly, with the real permission table,
// over the Hermes wire fake: who is given money, whose profiles the Engine is asked through, and what each answer becomes. The
// join is numbers-table.test.mjs's, and what the plugin does with the ask plugin-campaigns.test.mjs's.
const require=createRequire(import.meta.url);
const server=require('next/server');
const one='10000000-0000-4000-8000-000000004200',two='20000000-0000-4000-8000-000000004200';
const people={owner:'30000000-0000-4000-8000-000000000001',manager:'30000000-0000-4000-8000-000000000002',contributor:'30000000-0000-4000-8000-000000000003',viewer:'30000000-0000-4000-8000-000000000004'};
const profiles={[one]:[`co-${one.replaceAll('-','')}`,`ag-${'1'.repeat(32)}`],[two]:[`co-${two.replaceAll('-','')}`,`ag-${'2'.repeat(32)}`]};
const winter='حملة الشتاء – خصم 20% & more',at=1766455200.5,days={since:'2026-12-16',until:'2026-12-22'};
const egp=value=>[{currency:'EGP',value}];
const spent=value=>({state:'read',app:'meta-ads',...days,at,rows:[{campaign:winter,spend:egp(value)}],other:egp('5')});
const sold={state:'read',app:'odoo',...days,sales:{state:'read',at,rows:[{campaign:winter,count:4,revenue:egp('8000')},{campaign:null,count:6,revenue:egp('100')}]},
 leads:{state:'read',at,rows:[{campaign:null,count:9}]},known:{state:'read',at,names:[winter]}};
const opened={state:'read',app:'meta-ads',...days,at,ads:[{id:'1',name:'فيديو',currency:'EGP',value:'990'}],other:egp('10')};
const fakes={[one]:await engineServing(one),[two]:await engineServing(two)};
after(async()=>{ for(const fake of Object.values(fakes)) await fake.close(); });
for(const [company,value] of [[one,'1000'],[two,'7']]) fakes[company].settings.adAnswers={'/gtmworks/ad-campaigns':()=>spent(value),'/gtmworks/sales/campaigns':()=>sold,'/gtmworks/ad-campaigns/ads':()=>opened};

/** The route as this person's session asks it: a Member of both Companies in the one Role. */
function load(file,role) {
 const db={auth:{getUser:async()=>({data:{user:role?{id:people[role]}:null}})},
  rpc:async(fn,{c}={})=>fn==='company_engine_target'?{data:[{profile:profiles[c][0],profiles:profiles[c]}],error:null}:{data:null,error:{message:fn}},
  from:()=>{ const chain={select:()=>chain,eq:()=>chain,is:()=>chain,maybeSingle:async()=>({data:{role},error:null})}; return chain; }};
 const imports={'next/server':server,'@/lib/supabase':{supabase:async()=>db},'@/lib/route-permissions.mjs':permissions,'@/lib/numbers-campaigns.mjs':campaigns,'@/lib/numbers.mjs':{parsePeriod},'@/lib/uuid.mjs':{isUuid},'@/lib/time-zone.mjs':{knownZone}};
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}});
 const exports={}; runInNewContext(outputText,{exports,require:asked=>imports[asked]}); return exports;
}
const get=async(path,role,company=one,more='')=>{ const said=await load(`app/api/numbers/${path}/route.ts`,role).GET(new server.NextRequest(`http://app.test/api/numbers/${path}?company=${company}${more}`)); return [said.status,await said.json()]; };
const named=`&campaign=${encodeURIComponent(winter)}`;
const table=(role,company,more)=>get('campaigns',role,company,more),ads=(role,company=one,more=named)=>get('campaigns/ads',role,company,more);
const asked=company=>fakes[company].settings.adAsked;

test('a Contributor and a Viewer are refused the campaigns and their ads, and the Engine is not asked',async()=>{
 for(const role of ['contributor','viewer']) assert.deepEqual([await table(role),await ads(role)],[[403,{error:'numbersNotAllowed'}],[403,{error:'numbersNotAllowed'}]],role);
 assert.deepEqual([(await table(null))[0],(await ads(null))[0]],[401,401]);
 assert.equal(asked(one).length,0);
});

test('an Administrator and a Manager are given each campaign with both apps\' figures, and the ads of one',async()=>{
 for(const role of ['owner','manager']) {
  const [status,body]=await table(role);
  assert.deepEqual([status,body.state,body.ads,body.odoo],[200,'read',{state:'read',...days,at},{state:'read',...days,at}]);
  assert.deepEqual(body.rows,[{kind:'campaign',name:winter,spend:egp('1000'),leads:0,sales:4,revenue:egp('8000'),cost:{currency:'EGP',value:250},idle:false},
   {kind:'none',name:null,spend:{why:'apart'},leads:9,sales:6,revenue:egp('100'),cost:{why:'apart'},idle:false},
   {kind:'other',name:null,spend:egp('5'),leads:{why:'apart'},sales:{why:'apart'},revenue:{why:'apart'},cost:{why:'apart'},idle:false}]);
  assert.deepEqual(body.total,{spend:egp('1005'),leads:9,sales:10,revenue:egp('8100'),cost:{currency:'EGP',value:100.5}});
  const {app:_,...given}=opened;
  assert.deepEqual(await ads(role),[200,given]);
 }
});

test('each Company is asked of its own Engine through its own profiles alone, and a campaign by its name as it is written',async()=>{
 const before=asked(one).length;
 const [,theirs]=await table('owner',two,'&period=30');
 assert.equal(theirs.rows[0].spend[0].value,'7');
 assert.equal(asked(one).length,before);
 const own={company:profiles[two][0],profiles:profiles[two],days:30};
 assert.deepEqual(asked(two).slice(-2).sort((a,b)=>a.path<b.path?-1:1),[{path:'/gtmworks/ad-campaigns',body:own},{path:'/gtmworks/sales/campaigns',body:own}]);
 await ads('manager',two);
 assert.deepEqual(asked(two).at(-1),{path:'/gtmworks/ad-campaigns/ads',body:{...own,days:7,campaign:winter}});
});

test('an answer that is not whole is unread, never a zero, and one app\'s leaves the other\'s figures',async()=>{
 const {settings}=fakes[one]; const kept=settings.adAnswers;
 const say=(path,answer)=>{ settings.adAnswers={...kept,[path]:()=>answer}; return path.endsWith('/ads')?ads('owner'):table('owner'); };
 try {
  for(const answer of [{state:'odd'},{},'text',{...spent('1'),at:null},{...spent('1'),since:'x'},{...spent('1'),other:null},{...spent('1'),rows:null},{...spent('1'),rows:[{campaign:5,spend:egp('1')}]},{...spent('1'),rows:[{campaign:'A',spend:[]}]}]) {
   const [,body]=await say('/gtmworks/ad-campaigns',answer);
   assert.deepEqual([body.ads,body.rows.length,body.rows[0].spend,body.rows[0].sales],[{state:'unread'},2,{why:'unread'},4],JSON.stringify(answer));
  }
  for(const [answer,state] of [[{state:'odd'},'unread'],[{...sold,until:null},'unread'],[{state:'no_app'},'no_app']]) {
   const [,body]=await say('/gtmworks/sales/campaigns',answer);
   assert.deepEqual([body.odoo.state,body.total.spend,body.total.sales],[state,egp('1005'),{why:state}],JSON.stringify(answer));
  }
  for(const rows of [null,[{campaign:winter,count:'4',revenue:egp('1')}],[{campaign:winter,count:4,revenue:[]}],[{campaign:winter,count:4,revenue:[{currency:'EGP',value:1}]}],[{count:4,revenue:egp('1')}]]) {
   const [,body]=await say('/gtmworks/sales/campaigns',{...sold,sales:{state:'read',at,rows}});
   assert.deepEqual([body.total.sales,body.total.revenue,body.total.leads],[{why:'unread'},{why:'unread'},9],JSON.stringify(rows));
  }
  for(const answer of [{state:'odd'},{...opened,ads:[{id:'1',name:null,currency:'EGP',value:'1'}]},{...opened,ads:[{id:'1',name:'x',currency:'EGP'}]},{...opened,other:undefined}]) assert.deepEqual(await say('/gtmworks/ad-campaigns/ads',answer),[200,{state:'unread'}],JSON.stringify(answer));
 } finally { settings.adAnswers=kept; }
 await withNoEngine(one,async()=>{ assert.deepEqual([await table('owner'),await ads('owner')],[[200,{state:'unread'}],[200,{state:'unread'}]]); });
});

test('a malformed ask is refused before the Engine',async()=>{
 const before=asked(one).length;
 assert.deepEqual([(await table('owner','nope'))[0],(await ads('owner','nope'))[0],(await ads('owner',one,''))[0],(await ads('owner',one,`&campaign=${'x'.repeat(1001)}`))[0]],[400,400,400,400]);
 assert.equal(asked(one).length,before);
});

test('both Apps\' campaigns and a campaign\'s ads are asked with the reader\'s time zone (#4341)',async()=>{
 const before=asked(one).length;
 await table('owner',one,'&tz=Africa%2FCairo'); await ads('owner',one,`${named}&tz=Africa%2FCairo`);
 assert.deepEqual(asked(one).slice(before).map(one=>one.body.zone),['Africa/Cairo','Africa/Cairo','Africa/Cairo']);
});
