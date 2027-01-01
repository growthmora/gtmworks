import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { engineServing, withNoEngine } from './engine-records.mjs';
import { fakeFigures } from './fake-figures.mjs';
import { agentFiguresAnswer } from '../lib/agent-figures.mjs';
import { crossSiteWrite } from '../lib/app-origin.mjs';
import { costEach } from '../lib/numbers.mjs';
import * as figures from '../lib/numbers-figures.mjs';
import * as permissions from '../lib/route-permissions.mjs';
import { knownZone } from '../lib/time-zone.mjs';
import { isUuid } from '../lib/uuid.mjs';

// #5940: the route the Numbers page reads the Saved figures and presses through, and the route the Agents' tool asks, over the Hermes wire
// fake, which answers with the plugin's own Python (fake-figures.py): who is given money, who presses, that page and tool give one value,
// and that no Agent does what an Administrator does. What the plugin makes of each ask is plugin-figures.test.mjs's.
const require=createRequire(import.meta.url), server=require('next/server'), file='app/api/numbers/figures/route.ts';
const company='10000000-0000-4000-8000-000000005940', main=`co-${company.replaceAll('-','')}`, ledger=`ag-${'1'.repeat(32)}`, scout=`ag-${'2'.repeat(32)}`, profiles=[main,ledger,scout];
const agents=[{profile:main,kind:'company',name:'Lead'},{profile:ledger,kind:'agent',name:'Ledger'},{profile:scout,kind:'agent',name:'Scout'}];
const people={owner:'30000000-0000-4000-8000-000000000001',manager:'30000000-0000-4000-8000-000000000002',contributor:'30000000-0000-4000-8000-000000000003',viewer:'30000000-0000-4000-8000-000000000004'};
const fake=await engineServing(company), presses=[];

// gtmworks's own address, as the plugin in the Engine reaches it.
const service={from:()=>({select:()=>({eq:async(_,profile)=>({data:profiles.includes(profile)?[{company_id:company}]:[],error:null})})}),
 rpc:async name=>name==='figure_agents'?{data:agents.map(({profile,name})=>({profile,name})),error:null}:{data:null,error:{message:name}}};
const app=createServer(async(request,response)=>{
 const body=[]; for await(const part of request) body.push(part);
 const answer=await agentFiguresAnswer(new Request(`http://gtmworks${request.url}`,{method:'POST',headers:request.headers,body:Buffer.concat(body)}),{db:service});
 response.writeHead(answer.status,{'Content-Type':'application/json'}).end(await answer.text());
});
await new Promise(ready=>{ app.listen(0,'127.0.0.1',()=>ready()); });
const plugin=fakeFigures({address:`http://127.0.0.1:${app.address().port}`});
fake.settings.adAnswers=plugin.answers;
after(async()=>{ plugin.close(); app.close(); await fake.close(); });
const tool=(profile,args)=>plugin.tool(profile,fake.settings.key,args);

function load(role) {
 const db={auth:{getUser:async()=>({data:{user:role?{id:people[role]}:null}})},
  rpc:async(name,given)=>{
   if(name==='company_engine_target') return {data:[{profile:main,profiles}],error:null};
   if(name==='company_key_profiles') return {data:agents,error:null};
   if(name==='press_figure') { const id=`00000000-0000-4000-8000-${String(presses.length+1).padStart(12,'0')}`; presses.push({id,role,act:given.act}); return {data:id,error:null}; }
   if(name==='figure_pressed') return {data:presses.filter(one=>given.presses.includes(one.id)).map(one=>({press:one.id,person:one.role,pressed_at:'2027-01-01T10:00:00Z'})),error:null};
   return {data:null,error:{message:name}};
  },
  from:()=>{ const chain={select:()=>chain,eq:()=>chain,is:()=>chain,maybeSingle:async()=>({data:{role},error:null})}; return chain; }};
 const imports={'next/server':server,'@/lib/supabase':{supabase:async()=>db},'@/lib/route-permissions.mjs':permissions,'@/lib/numbers-figures.mjs':figures,'@/lib/uuid.mjs':{isUuid},'@/lib/time-zone.mjs':{knownZone},'@/lib/app-origin.mjs':{crossSiteWrite}};
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}});
 const exports={}; runInNewContext(outputText,{exports,require:asked=>imports[asked],JSON}); return exports;
}
const get=async(role,more='')=>{ const said=await load(role).GET(new server.NextRequest(`http://app.test/api/numbers/figures?company=${company}&tz=Africa%2FCairo${more}`)); return [said.status,await said.json()]; };
const post=async(role,body,headers={'Content-Type':'application/json'})=>{ const said=await load(role).POST(new server.NextRequest('http://app.test/api/numbers/figures',{method:'POST',headers,body:JSON.stringify({company,...body})})); return [said.status,await said.json()]; };
const shown=async(name,more)=>(await get('owner',more))[1].figures.find(one=>one.name===name);
const proposal={do:'propose',name:'Paid invoices',sentence:'The total of the invoices paid, tax included.',unit:'EGP',window:'week',better:'more',app:'shop_books',tool:'count',question:{from:'{first}',to:'{last}',kind:'invoice',add:true},path:['groups','sum'],looks_after:'ledger'};

test('a figure an Agent proposes is checked by the main Agent, switched on by an Administrator, and read alike by page and tool: 2525.50',async()=>{
 await plugin.run(main,profiles,"day(week(0), 1, 'invoice', 2525.50); day(week(1), 1, 'invoice', 1200)");
 const made=await tool(ledger,proposal);
 assert.deepEqual([made.success,made.figure.waiting.wants,made.figure.looks_after,made.figure.waiting.by,made.figure.waiting.windows.at(-1).value],[true,'unchecked','Ledger','Ledger','1200']);
 const key=made.figure.key, on={do:'switch_on',key,version:1};
 assert.deepEqual(await post('owner',on),[200,{state:'refused',why:'unchecked'}]);
 const checked=await tool(main,{do:'check',figure:'Paid invoices',value:'1200.00',words:'Added up the paid ones in the books.'});
 assert.deepEqual([checked.success,checked.figure.checked.ours,checked.figure.checked.theirs,checked.figure.checked.agrees],[true,'1200','1200',true]);
 assert.deepEqual(await post('owner',on),[200,{state:'saved'}]);
 const figure=await shown('Paid invoices'), told=(await tool(scout,{do:'read'})).figures.find(one=>one.name==='Paid invoices');
 assert.deepEqual(figure.value.values,[{value:'2525.5',unit:'EGP'}]);
 assert.deepEqual(told.value,figure.value);
 // The page is given who pressed and the Agents by their names; the tool names the Agents and nobody who pressed.
 const [,page]=await get('manager');
 assert.deepEqual([page.presses[figure.in_use.press],page.agents.map(one=>[one.name,one.main])],[{person:'owner',at:'2027-01-01T10:00:00Z'},[['Lead',true],['Ledger',false],['Scout',false]]]);
 assert.deepEqual([told.in_use.reader,told.in_use.checks[0].by,'press' in told.in_use],['Ledger','Lead',false]);
});

test('one planted row moves the figure by exactly one, on the page and for an Agent',async()=>{
 await plugin.run(main,profiles,"day(week(0), 41)");
 const made=await tool(ledger,{...proposal,name:'Shop visits',sentence:'Visits to the shop.',unit:'visits',question:{from:'{first}',to:'{last}'},path:['total']});
 await tool(main,{do:'check',figure:'Shop visits',value:0,words:'Nobody came.'});
 await post('owner',{do:'switch_on',key:made.figure.key,version:1});
 const before=Number((await shown('Shop visits')).value.values[0].value);
 await plugin.run(main,profiles,'day(week(0))');
 const after=await shown('Shop visits',`&fresh=${made.figure.key}`);
 assert.deepEqual([before,after.value.values[0].value],[41,'42']);
 assert.equal((await tool(scout,{do:'read',figure:'shop visits'})).figure.value.values[0].value,'42');
});

test('a doubt is on the page and in the tool\'s answer, with the value behind it',async()=>{
 const doubted=await tool(main,{do:'doubt',figure:'Shop visits',value:'40',words:'The door log has forty.'});
 assert.equal(doubted.success,true);
 const [page,told]=[(await shown('Shop visits')).doubts,(await tool(scout,{do:'read',figure:'Shop visits'})).figure.doubts];
 assert.deepEqual([page[0].by,page[0].value,page[0].holds],[main,'40',true]);
 assert.deepEqual([told[0].by,told[0].value,told[0].words],['Lead','40','The door log has forty.']);
});

test('no Agent switches on, puts in place, sets a Target or names who looks after a figure, the main Agent included',async()=>{
 const {key}=await shown('Shop visits'), before=presses.length, asked=fake.settings.adAsked.length;
 for(const profile of [main,ledger]) for(const act of ['switch_on','put_in_place','take_off','target','set_target','looks_after']) {
  const said=await tool(profile,{do:act,figure:'Shop visits',key,version:1,window:'week',number:'1',press:'00000000-0000-4000-8000-000000000001'});
  assert.deepEqual([said.success,said.reason],[false,'person_only'],act);
  // Nor by asking gtmworks itself with the Company's key.
  const own=await agentFiguresAnswer(new Request('http://gtmworks/api/agent-figures',{method:'POST',headers:{authorization:`Bearer ${fake.settings.key}`,'x-gtmworks-profile':profile},body:JSON.stringify({do:act,key,version:1})}),{db:service});
  assert.deepEqual([own.status,await own.json()],[403,{error:'person_only'}],act);
 }
 assert.deepEqual([presses.length,fake.settings.adAsked.length],[before,asked]);
 assert.deepEqual((await shown('Shop visits')).targets,[]);
});

test('each of the page\'s own figures is given to an Agent as the page has it, with its Target',async()=>{
 const at=1767225600, spend={state:'read',at,spend:[{currency:'EGP',value:'1234.56'}]}, sales={state:'read',at,count:8,revenue:[{currency:'EGP',value:'2525.50'}]}, leads={state:'read',at,count:3};
 await plugin.own(main,{'meta-ads':spend,'google-analytics':{state:'read',at,count:321},odoo:{state:'read',rule:{sales:null,leads:null},sales,leads}});
 assert.deepEqual(await post('owner',{do:'target',key:'costPerLead',window:'month',number:'400.5',unit:'EGP'}),[200,{state:'saved'}]);
 assert.deepEqual(await post('owner',{do:'target',key:'revenue',window:'week',number:'2525.50',unit:'EGP',only:true}),[200,{state:'saved'}]);
 const told=Object.fromEntries((await tool(ledger,{do:'read',days:30})).figures.filter(one=>!one.saved).map(one=>[one.key,one])), one=key=>told[key].value.values;
 assert.deepEqual([one('spend'),one('visits'),one('leads'),one('sales'),one('revenue')],[[{value:'1234.56',unit:'EGP'}],[{value:'321',unit:'visits'}],[{value:'3',unit:'leads'}],[{value:'8',unit:'sales'}],[{value:'2525.50',unit:'EGP'}]]);
 // What a lead and a sale cost is what the page works out of the same readings.
 const span={since:'2027-01-01',until:'2027-01-07'};
 for(const [key,counted] of [['costPerLead',leads],['costPerSale',sales]]) assert.ok(Math.abs(Number(one(key)[0].value)-costEach({...span,...spend},{...span,...counted}).value)<0.00005,key);
 const [,page]=await get('manager'), target=page.own.find(figure=>figure.key==='costPerLead').targets[0];
 assert.deepEqual([target.way,target.target.number,target.target.unit,target.value.values[0].value],['most','400.5','EGP','411.52']);
 assert.deepEqual(told.costPerLead.targets[0].target,{number:'400.5',unit:'EGP',only:false});
 assert.equal(page.own.some(figure=>figure.key==='spend'),false);
 assert.deepEqual(await post('owner',{do:'target',key:'spend',window:'week',number:'1',unit:'EGP'}),[200,{state:'changed'}]);
});

test('a Contributor and a Viewer are given no figure, and only an Administrator presses; the Engine is not asked',async()=>{
 const {key}=await shown('Shop visits'), before=[presses.length,fake.settings.adAsked.length], target={do:'target',key,window:'week',number:'5'};
 for(const role of ['contributor','viewer']) assert.deepEqual(await get(role),[403,{error:'numbersNotAllowed'}],role);
 for(const role of ['manager','contributor','viewer']) assert.deepEqual(await post(role,target),[403,{error:'numbersNotAllowed'}],role);
 assert.deepEqual([(await get(null))[0],(await post(null,target))[0]],[401,401]);
 assert.equal((await post('owner',target,{'Content-Type':'text/plain'}))[0],403);
 assert.equal((await post('owner',target,{'Content-Type':'application/json',origin:'https://another.example'}))[0],403);
 for(const body of [{},{...target,number:5},{...target,number:'1,200'},{...target,number:'-1'},{...target,window:'day'},{...target,unit:'pounds'},{do:'switch_on',key},{do:'switch_on',key:'../x',version:1},{do:'looks_after',key,profile:'a b'},{do:'check',key}])
  assert.deepEqual(await post('owner',body),[400,{error:'numbersInvalid'}],JSON.stringify(body));
 assert.deepEqual([presses.length,fake.settings.adAsked.length],before);
});

test('the Agents\' route is the Company\'s own plugin\'s alone, and says why it refuses',async()=>{
 const ask=async(headers,body='{"do":"read"}')=>{ const said=await agentFiguresAnswer(new Request('http://gtmworks/api/agent-figures',{method:'POST',headers,body}),{db:service}); return [said.status,(await said.json()).error]; };
 const own={authorization:`Bearer ${fake.settings.key}`,'x-gtmworks-profile':ledger};
 assert.deepEqual(await ask({}),[401,'noKey']);
 assert.deepEqual(await ask({...own,authorization:'Bearer another'}),[403,'notAnAgent']);
 assert.deepEqual(await ask({...own,'x-gtmworks-profile':`ag-${'9'.repeat(32)}`}),[403,'notAnAgent']);
 assert.deepEqual(await ask(own,'['),[400,'question']);
 assert.deepEqual(await ask(own,JSON.stringify({...proposal,looks_after:'Nobody'})),[400,'agent']);
 assert.equal((await tool(ledger,{...proposal,name:'Other',tool:'wipe'})).reason,'not_reading');
 const broken=await tool(ledger,{...proposal,name:'Other',question:{...proposal.question,kind:'broken'}});
 assert.deepEqual([broken.success,broken.reason,broken.error],[false,'app','The App refused the question: no such kind']);
});

test('an Engine that answers nothing whole leaves the page unread, and one with an earlier plugin says so',async()=>{
 const kept=fake.settings.adAnswers;
 try {
  for(const answer of [{state:'unread'},{state:'read',figures:'x',own:[]},{state:'read',own:[],figures:[{...await shown('Shop visits'),value:{state:'read',values:[{value:'NaN'}]}}]}]) {
   fake.settings.adAnswers={...kept,'/gtmworks/figures':()=>answer}; assert.deepEqual(await get('owner'),[200,{state:'unread'}]);
  }
 } finally { fake.settings.adAnswers=kept; }
 assert.deepEqual(await withNoEngine(company,()=>get('owner')),[200,{state:'unread'}]);
});
