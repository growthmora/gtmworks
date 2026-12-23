import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campaignTable, ordered } from '../lib/numbers-table.mjs';

// #4200: the campaigns of the Meta Ads app and of the Odoo app joined by exact name, and the order of their rows. What the
// plugin reads of either app is plugin-campaigns.test.mjs's; the routes are numbers-campaigns.test.mjs's.
const days={since:'2026-12-16',until:'2026-12-22'};
const egp=value=>[{currency:'EGP',value:String(value)}],usd=value=>[{currency:'USD',value:String(value)}];
const ads=(rows,other=[])=>({state:'read',...days,at:200,other,rows:Object.entries(rows).map(([campaign,spend])=>({campaign,spend}))});
const row=(campaign,count,revenue)=>({campaign,count,...revenue?{revenue}:{}});
const odoo=(sales,leads,known=[],more={})=>({state:'read',...days,known,sales:{state:'read',at:100,rows:sales},leads:{state:'read',at:90,rows:leads},...more});
const winter='حملة الشتاء – خصم 20%';
const why=reason=>({why:reason}),absent=why('absent'),apart=why('apart'),unread=why('unread');
const of=(table,name,kind='campaign')=>{ const {kind:_,name:__,idle:___,...cells}=table.rows.find(one=>one.name===name&&one.kind===kind); return cells; };

const both=campaignTable(ads({[winter]:egp(1000),Summer:egp(300),'Not sold':egp(50),'Not in Odoo':egp(20),Idle:egp(0)},egp('5.5')),
 odoo([row(winter,4,egp(8000)),row('summer',1,egp(70)),row('Referral',2,egp(900)),row(null,10,egp(30000))],[row(winter,40),row('Summer',9),row(null,60)],[winter,'Summer','summer','Referral','Not sold','Idle']));

test('a campaign both apps know by the same name is one row, with what each sale of it cost',()=>{
 assert.deepEqual(of(both,winter),{spend:egp(1000),leads:40,sales:4,revenue:egp(8000),cost:{currency:'EGP',value:250}});
});

test('a name one app alone knows keeps its row, the other side unavailable; one Odoo knows and counted nothing of is 0',()=>{
 assert.deepEqual(of(both,'Not in Odoo'),{spend:egp(20),leads:absent,sales:absent,revenue:absent,cost:absent});
 assert.deepEqual(of(both,'Referral'),{spend:absent,leads:0,sales:2,revenue:egp(900),cost:absent});
 assert.deepEqual(of(both,'Not sold'),{spend:egp(50),leads:0,sales:0,revenue:[],cost:why('none')});
 // Letter for letter: another case is another campaign.
 assert.deepEqual([of(both,'Summer').sales,of(both,'summer').spend],[0,absent]);
});

test('what has no campaign, and what the accounts spent beyond their campaigns, are rows of their own, and an idle campaign is marked',()=>{
 assert.deepEqual(of(both,null,'none'),{spend:apart,leads:60,sales:10,revenue:egp(30000),cost:apart});
 assert.deepEqual(of(both,null,'other'),{spend:egp('5.5'),leads:apart,sales:apart,revenue:apart,cost:apart});
 assert.deepEqual(both.rows.filter(one=>one.idle).map(one=>one.name),['Idle']);
});

test('the rows add up to the total, an amount a currency, and the total is what the apps counted',()=>{
 assert.deepEqual(both.total,{spend:egp('1375.5'),leads:109,sales:17,revenue:egp(38970),cost:{currency:'EGP',value:1375.5/17}});
 const mixed=campaignTable(ads({A:[...egp('0.1'),...usd(3)],B:egp('0.2')}),odoo([row('A',1,usd(5)),row(null,1,egp(7))],[]));
 assert.deepEqual([mixed.total.spend,mixed.total.revenue,mixed.total.cost],[[...egp('0.3'),...usd(3)],[...usd(5),...egp(7)],why('currencies')]);
 assert.deepEqual([of(mixed,'A').cost,of(mixed,'B').cost],[why('currencies'),absent]);
});

test('an app that could not be read, is not connected or has no accounts chosen says so in its cells, never 0 and never "not in it"',()=>{
 for(const state of ['unread','no_app']) {
  const table=campaignTable(ads({A:egp(9),Idle:egp(0)}),{state});
  assert.deepEqual([of(table,'A'),table.total],[{spend:egp(9),leads:why(state),sales:why(state),revenue:why(state),cost:why(state)},{spend:egp(9),leads:why(state),sales:why(state),revenue:why(state),cost:why(state)}]);
  // Of an Odoo that could not be read nothing is known, so no campaign is said to have had nothing.
  assert.deepEqual(table.rows.filter(one=>one.idle).map(one=>one.name),state==='unread'?[]:['Idle']);
 }
 for(const state of ['unread','no_app','pick']) {
  const table=campaignTable({state},odoo([row('A',1,egp(7))],[row('A',2)]));
  assert.deepEqual([of(table,'A'),table.total.spend],[{spend:why(state),leads:2,sales:1,revenue:egp(7),cost:why(state)},why(state)]);
 }
 const noLeads=campaignTable(ads({A:egp(9)}),odoo([row('A',3,egp(7))],[],['A'],{leads:{state:'unread'}}));
 assert.deepEqual([of(noLeads,'A').leads,of(noLeads,'A').cost,noLeads.total.leads],[unread,{currency:'EGP',value:3},unread]);
 // Odoo's list of campaigns unread: whether it knows the name is not known.
 assert.deepEqual(of(campaignTable(ads({A:egp(9)}),odoo([],[],null)),'A').sales,unread);
});

test('with nothing read there is no table: it says so when an app could not be read, and is not there with no app',()=>{
 assert.deepEqual([campaignTable({state:'unread'},{state:'no_app'}),campaignTable({state:'pick'},{state:'unread'}),campaignTable({state:'pick'},{state:'no_app'}),
  campaignTable({state:'no_app'},odoo([],[],[],{sales:{state:'unread'},leads:{state:'unread'}}))].map(one=>one.state),['unread','unread','none','unread']);
});

test('readings of other days give no cost of a sale',()=>{
 const table=campaignTable(ads({A:egp(9)}),{...odoo([row('A',3,egp(7))],[]),since:'2026-12-15'});
 assert.deepEqual(of(table,'A').cost,unread);
});

test('the rows are ordered by any column, what is unavailable last either way, and no currency is ranked against another',()=>{
 const cells=(name,more)=>({kind:'campaign',name,spend:absent,leads:0,sales:0,revenue:[],cost:absent,...more});
 const rows=[cells('b',{spend:egp(5),leads:3,cost:{currency:'EGP',value:5}}),cells('حملة',{spend:egp(100),leads:1}),{...cells(null,{leads:9}),kind:'none'},cells('a10',{spend:usd(900),leads:3}),cells('a9',{spend:egp(0),leads:why('unread')}),cells('c',{spend:usd(1000)})];
 const names=(by,down)=>ordered(rows,by,down,'en').map(one=>one.name);
 assert.deepEqual(names('spend',true),['حملة','b','c','a10','a9',null]);
 assert.deepEqual(names('spend',false),['a9','b','حملة','a10','c',null]);
 assert.deepEqual(names('leads',true),[null,'a10','b','حملة','c','a9']);
 assert.deepEqual(names('leads',false),['c','حملة','a10','b',null,'a9']);
 assert.deepEqual(names('cost',false)[0],'b');
 assert.deepEqual(names('name',false),['a9','a10','b','c','حملة',null]);
 assert.deepEqual(names('name',true),['حملة','c','b','a10','a9',null]);
});
