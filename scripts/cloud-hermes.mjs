// The Engine a local app reaches when `npm run cloud:up` starts it (#485): the browser suite's fake Hermes
// (tests/fake-hermes.mjs) at the address and key scripts/web.sh gives lane 0's app and worker, so a message to an Agent
// gets a reply ("Reply to: …") with no model, no key and no outside call. It runs until it is stopped.
// Its Kanban board holds one Card being worked (spec #831): every seeded Company's board is this Engine's, and the
// journey (scripts/cloud-verify.mjs, step 5) finds that Card in In progress.
import { fakeFigures } from '../tests/fake-figures.mjs';
import { fakeHermes } from '../tests/fake-hermes.mjs';
import { hermesHostOf } from '../tests/lane.mjs';

const host=hermesHostOf(0);
const fake=await fakeHermes({host,port:8642,managementPort:9119,webhookPort:8644});
// gtmworks's plugin is loaded for every profile, as an install's Engine loads it (#1056): an Agent mentioned on a Plan
// card reads its card and comments through it (#1384).
fake.settings.bundledPlugin=true;
// It opens in the Card window (#835) with a description, a comment and its Run, as the Engine keeps them.
const card=fake.settings.kanban.task({title:'Weekly report for the team',status:'running',body:'## Steps\n- [x] Read the week’s numbers\n- [ ] Write the report\n- [ ] Send it to the team'}).id;
fake.settings.kanban.comment(card,'Omar Hale','Cover 29 Oct to 4 Nov, please.');
fake.settings.kanban.run(card,{});
// What the seeded Company's Agents changed outside, one line of each kind, for the Activity log's filter (#5939): as the plugin
// keeps them (lib/engine/gtmworks-plugin/outward.py), on the Task above, in the Team chat and in a chat that is nobody's here.
const outward=(/** @type {number} */ seq,/** @type {number} */ minutes,/** @type {object} */ said)=>({seq,id:`a${seq}`,at:Date.now()/1000-minutes*60,ended:null,agent:`co-1${'0'.repeat(30)}1`,agent_name:'Lead',place:'team',place_id:'s1',board:'',
 sessions:[],app:'meta-ads',tool:'update_entities',marked:true,message:false,target:'campaign_id 120200000001',fields:[],amount:null,link:'',state:'done',why:'',yes:'message',yes_id:'',...said});
fake.settings.outwardActs=[
 outward(1,2900,{tool:'archive_page',app:'notion',marked:false,target:'page_id 7f21',yes:'standing'}),
 outward(2,1500,{state:'unknown',target:'campaign_id 120200000002',fields:[{name:'status',after:'ACTIVE'}],why:'MCP call failed: TimeoutError: timed out after 120 seconds',place:'task',place_id:card,board:'default',yes:'nobody'}),
 outward(3,90,{state:'failed',fields:[{name:'name',after:'Ramadan offers, last week',before:'Ramadan offers'}],why:'Campaign 120200000001 was not found'}),
 outward(4,60,{state:'refused',tool:'create_campaign',target:'',fields:[{name:'daily_budget',after:'50000'}],amount:{name:'daily_budget',value:'50000',currency:'EGP'},why:'approvals.tools "mcp__meta_ads__create_campaign"',yes:'nobody',place:'routine',place_id:'abcdef123456'}),
 outward(5,30,{app:'gmail',tool:'send_email',message:true,target:'to mona@example.com',fields:[{name:'subject',chars:21},{name:'body',chars:412},{name:'api_key',hidden:true}],link:'https://mail.example.com/m/18c2',yes:'request',place:'chat'}),
 outward(6,5,{fields:[{name:'fields.status',after:'PAUSED',before:'ACTIVE'},{name:'fields.daily_budget',after:'5000',before:'4000'}],amount:{name:'fields.daily_budget',value:'5000',currency:'EGP'},link:'https://ads.example.com/campaigns/120200000001'}),
];
// Every Company's Meta Ads app sees two ad accounts, none picked yet (#4198), so Numbers asks for them and then shows a
// spend: the plugin's own answers (lib/engine/gtmworks-plugin/ad_spend.py), kept here by the Company's profile.
const picked=new Map(),rules=new Map(),property=new Map();
const accounts=[{id:'100000000000001',name:'PQ Learning',business:'PQ',currency:'EGP',usable:true,reason:null},{id:'100000000000002',name:'Another business',business:'',currency:'USD',usable:true,reason:null}];
const day=back=>new Date(Date.now()-back*86400000).toISOString().slice(0,10);
// When the Apps were read: the plugin keeps a reading for a while.
const readAt=Date.now()/1000;
// A total cut into its days, one of them with nothing, and into its channels (#4201), to the last unit.
const split=(total,shares)=>{ const all=shares.reduce((sum,one)=>sum+one,0); const cut=shares.map(one=>Math.floor(total*one/all)); cut[0]+=total-cut.reduce((sum,one)=>sum+one,0); return cut; };
const daily=(total,days)=>split(total,Array.from({length:days},(_,at)=>at%7===3?0:3+at*5%7));
const byChannel=(total,names)=>split(total,names.map((_,at)=>names.length-at)).map((value,at)=>({name:names[at],value}));
const drawn=(total,days,names)=>({state:'read',at:readAt,series:[{unit:null,total,days:daily(total,days),channels:byChannel(total,names)}]});
// Its Saved figures (#5940) are the plugin's own over a shop's App: one of each kind the page draws, once the Company has
// an Agent beside its main one, whose figures they are.
const figures=fakeFigures({several:true});
fake.settings.adAnswers={
 ...figures.answers,
 '/gtmworks/ad-accounts':({company})=>({state:'read',partial:false,accounts,picked:picked.get(company)??[]}),
 '/gtmworks/ad-accounts/pick':body=>{ picked.set(body.company,body.accounts); return {state:'saved'}; },
 '/gtmworks/ad-spend':({company,days})=>{
  const own=accounts.filter(one=>picked.get(company)?.includes(one.id));
  const spent=(from,to,value)=>({since:day(from),until:day(to),state:'read',at:readAt,spend:own.map(({currency})=>({currency,value}))});
  return own.length?{state:'read',app:'meta-ads',current:spent(days,1,'12345.67'),previous:spent(2*days,days+1,'9800.5')}:{state:'pick'};
 },
 '/gtmworks/ad-spend/charts':({company,days})=>{
  const own=accounts.filter(one=>picked.get(company)?.includes(one.id)); const money=cents=>(cents/100).toFixed(2);
  return own.length?{state:'read',app:'meta-ads',since:day(days),until:day(1),spend:{state:'read',at:readAt,zones:['America/Los_Angeles'],series:own.map(({currency})=>({unit:currency,total:'12345.67',days:daily(1234567,days).map(money),
   channels:byChannel(1234567,['facebook','instagram','audience_network']).map(one=>({...one,value:money(one.value)}))}))}}:{state:'pick'};
 },
 // Its campaigns and one campaign's ads (#4200), which come to the spend above and to the sales below.
 '/gtmworks/ad-campaigns':({company,days})=>{
  const own=accounts.filter(one=>picked.get(company)?.includes(one.id));
  const rows=[['Winter sale – save 20%','6200.5'],['Summer course','4100'],['Old offer','2000.17'],['Never ran','0']];
  return own.length?{state:'read',app:'meta-ads',since:day(days),until:day(1),at:Date.now()/1000,other:own.map(({currency})=>({currency,value:'45'})),
   rows:rows.map(([campaign,value],at)=>({campaign,ids:[String(at+1)],spend:own.map(({currency})=>({currency,value}))}))}:{state:'pick'};
 },
 '/gtmworks/ad-campaigns/ads':({days,campaign})=>({state:'read',app:'meta-ads',since:day(days),until:day(1),at:Date.now()/1000,other:[],
  ads:campaign==='Summer course'?[{id:'1',name:'Video 1',currency:'EGP',value:'3000'},{id:'2',name:'Video 2 – a client story',currency:'EGP',value:'1100'},{id:'3',name:'Static',currency:'EGP',value:'0'}]:[]}),
 // Its Google Analytics app sees two properties, so one is chosen first (#5160, visits.py).
 '/gtmworks/analytics/properties':({company})=>({state:'read',partial:false,picked:property.get(company)??null,properties:[{id:'312000001',name:'PQ Learning website',account:'PQ Learning'},{id:'312000002',name:'Another site',account:'Another business'}]}),
 '/gtmworks/analytics/properties/pick':body=>{ property.set(body.company,body.property); return {state:'saved'}; },
 '/gtmworks/analytics/campaigns':({company,days})=>property.has(company)?{state:'read',app:'google-analytics',since:day(days),until:day(1),at:readAt,recorded:true,zones:['Africa/Cairo'],
  rows:[{id:'1',visits:1101,checkout:16},{id:'2',visits:87,checkout:0},{id:'3',visits:12,checkout:1},{id:null,visits:640,checkout:22}]}:{state:'pick'},
 // Its Odoo app (#4199, sales.py): a rule is taken as it is written, but for a filter on a field named "wrong".
 '/gtmworks/sales':({company,days})=>{
  const period=(from,to,leads,sales,value)=>({since:day(from),until:day(to),leads:{state:'read',at:readAt,count:leads},sales:{state:'read',at:readAt,count:sales,revenue:[{currency:'EGP',value}]}});
  return {state:'read',app:'odoo',rule:rules.get(company)??{sales:null,leads:null},current:period(days,1,412,57,'171000'),previous:period(2*days,days+1,390,49,'147500')};
 },
 '/gtmworks/sales/charts':({days})=>({state:'read',app:'odoo',since:day(days),until:day(1),leads:drawn(412,days,['Facebook',null,'Booking page','Instagram','Google','Referral','Newsletter','WhatsApp']),
  sales:drawn(57,days,[null,'Facebook','Booking page','Instagram'])}),
 '/gtmworks/sales/campaigns':({days})=>{
  const at=Date.now()/1000,egp=value=>[{currency:'EGP',value}];
  return {state:'read',app:'odoo',since:day(days),until:day(1),known:{state:'read',at,names:['Winter sale – save 20%','Summer course','Referral week','Never ran']},
   sales:{state:'read',at,rows:[{campaign:'Winter sale – save 20%',count:31,revenue:egp('93000')},{campaign:'Referral week',count:4,revenue:egp('12000')},{campaign:null,count:22,revenue:egp('66000')}]},
   leads:{state:'read',at,rows:[{campaign:'Winter sale – save 20%',count:210},{campaign:'Summer course',count:88},{campaign:null,count:114}]}};
 },
 '/gtmworks/sales/rule':({company,sales,leads})=>{
  if(sales?.filter.includes('wrong')) return {state:'refused',part:'sales',why:'odoo',said:"Invalid field 'sale.order.wrong' in request"};
  rules.set(company,{sales,leads}); return {state:'saved',days:30,sales:57,leads:412};
 },
};
// Every Agent's Odoo app holds three kinds of record, so a Routine may run only when something is new in one (#4204).
fake.settings.lookKinds=[{id:'res.partner',name:'Contact'},{id:'crm.lead',name:'Lead'},{id:'sale.order',name:'Sales Order'}];
fake.settings.lookFields=[{id:'name',name:'Reference',type:'char',compares:['contains','is','not'],options:[]},
 {id:'state',name:'Status',type:'selection',compares:['is','not'],options:[{id:'draft',name:'Quotation'},{id:'sale',name:'Sales Order'}]},{id:'amount_total',name:'Total',type:'monetary',compares:['is','more','less'],options:[]}];
console.log(`fake Hermes listening on http://${host}:8642 (management ${host}:9119), key ${fake.settings.key}`);
const stop=async()=>{ figures.close(); await fake.close(); process.exit(0); };
process.on('SIGTERM',stop);
process.on('SIGINT',stop);
