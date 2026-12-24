import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentReportAnswer, privateIn } from '../lib/agent-reports.mjs';
import { repositoryUrl } from '../lib/repository.mjs';

// #4561: what an Agent's report on gtmworks's public repository must not tell, as gtmworks's server answers the plugin.
const known={members:['Nour Hassan','سارة علي','Bo','Will Grant'],company:{name:'Blue Lotus',slug:'blue-lotus'},host:'team.example.test:8443'};
// Numbers of nobody, put together here so that the tree holds none.
const local=['0100','123','4567'], abroad=['+20',...local.slice(0,1).map(one=>one.slice(1)),...local.slice(1)];
const inArabic=local.join('').replace(/\d/g,digit=>'٠١٢٣٤٥٦٧٨٩'[Number(digit)]), link=`wa.me/${abroad.join('').slice(1)}`;
const kinds=(...texts)=>privateIn(texts,known).map(one=>one.kind);

test('each private thing is found, whichever text holds it and however it is written, and is named back', () => {
 for(const [text,kind,words] of [
  ['Nour Hassan pressed Send','member','Nour Hassan'],['NOUR  HASSAN pressed Send','member','Nour Hassan'],['asked Hassan about it','member','Hassan'],
  ['قالت سارة إن الزر لا يعمل','member','ساره'],['أرسلت لسارة رسالة','member','ساره'],['والسّارة','member','ساره'],
  ['It happened at Blue Lotus','company','Blue Lotus'],['the blue lotus board','company','Blue Lotus'],
  ['https://team.example.test:8443/c/x','address',undefined],['open /c/blue-lotus/board','address',undefined],
  ['write to a.b+c@mail.example.org','email','a.b+c@mail.example.org'],
  [`call ${abroad.join(' ')}`,'phone',abroad.join(' ')],[`call ${local.join('')} now`,'phone',local.join('')],[`اتصل ${inArabic}`,'phone',local.join('')],[`https://${link}`,'phone',link],
  ['password: hunter22!','secret','password: hu…'],[`token github_pat_${'a'.repeat(24)}`,'secret','github_pat_a…'],
  // Inside a link to this very repository, as a link spells it.
  [`${repositoryUrl}/issues?q=Nour+Hassan`,'member','Nour Hassan'],[`${repositoryUrl}/issues/new?title=Blue%20Lotus`,'company','Blue Lotus'],[`${repositoryUrl}/issues?q=n@mail.example.org`,'email','n@mail.example.org'],
  [`${repositoryUrl}/issues?q=${encodeURIComponent('سارة')}`,'member','ساره'],
 ]) {
  const found=privateIn(['A plain title',text],known);
  assert.deepEqual(found.map(one=>one.kind),[kind],text);
  assert.equal(found[0]?.words,words,text);
 }
 assert.deepEqual(kinds('Nour Hassan of Blue Lotus, n@mail.example.org'),['member','company','email']);
});

test('an ordinary report is private in nothing: dates, versions, ids, ordinary words and this repository\'s own links', () => {
 for(const text of ['The Send button does nothing on 2026-12-23 at 10:42:07','v1.24.0, Chrome 131.0.6778.86, 1440x900','it will do nothing, and grant nothing','a bold word','error 500 (request 7f3a90b2c1d44e)','Card #4561, 12345678 rows','session 20261223_104207_ab12cd',
  'next@15.1.0 and @types/node@22.0.1','git@github.com:someone/shop.git',`request id ${local.join('')}`,`{"id": "${local.join('')}"}`,
  `same as ${repositoryUrl}/issues/4561`,'localhost:3000 answered 502','@Nova answered twice','الزر لا يعمل في المحادثة']) assert.deepEqual(kinds(text),[],text);
});

// The route: the Company whose key and profile the request carries, and nobody else.
const company='0b0e8b52-1111-4222-8333-444455556666', other='0b0e8b52-1111-4222-8333-444455557777';
const main=`co-${company.replaceAll('-','')}`, agent=`ag-${'a'.repeat(32)}`;
const db={from:table=>{
 const filters={};
 const rows=()=>table==='hermes_agents'?(filters.profile===agent?[{company_id:company}]:[]):table==='members'?[{people:{name:'Nour Hassan'}},{people:null}]:[{name:'Blue Lotus',slug:'blue-lotus'}];
 const query={select:()=>query,eq:(key,value)=>{ filters[key]=value; return query; },is:(key,value)=>{ filters[key]=value; return query; },single:async()=>({data:rows()[0],error:null}),
  then:(done,failed)=>{ if(table==='members') assert.deepEqual(filters,{company_id:company,removed_at:null}); return Promise.resolve({data:rows(),error:null}).then(done,failed); }};
 return query;
}};
const engine=async id=>({key:id===company?'key-one':'key-two'});
const ask=(profile,key,body,over={})=>agentReportAnswer(new Request('http://app/api/agent-reports',{method:'POST',headers:{'content-type':'application/json',...(key?{authorization:`Bearer ${key}`}:{}),'x-gtmworks-profile':profile},body:JSON.stringify(body)}),{db,engine,env:{GTMWORKS_VERSION:'1.2.3',APP_ORIGIN:'https://team.example.test'},...over});

test('a Company\'s own Engine is answered with what is private in its words and the version that runs', async () => {
 for(const profile of [main,agent]) {
  const answer=await ask(profile,'key-one',{texts:['Nour Hassan saw https://team.example.test/x']});
  assert.equal(answer.status,200);
  assert.deepEqual(await answer.json(),{found:[{kind:'member',words:'Nour Hassan'},{kind:'address'}],version:{kind:'release',name:'v1.2.3'}});
 }
});

test('no key, another Company\'s key, a profile of nobody, text that is not a list, and a database that is down are refused', async () => {
 const status=async(...asked)=>{ const answer=await ask(...asked); const said=await answer.json(); assert.equal(said.found,undefined); return answer.status; };
 assert.equal(await status(main,'',{texts:['x']}),401);
 assert.equal(await status(main,'key-two',{texts:['x']}),403,'another Company\'s key');
 assert.equal(await status(`co-${other.replaceAll('-','')}`,'key-one',{texts:['x']}),403,'a profile of another Company');
 assert.equal(await status(`ag-${'b'.repeat(32)}`,'key-one',{texts:['x']}),403);
 assert.equal(await status('../x','key-one',{texts:['x']}),403);
 for(const texts of ['x',[1],Array(1001).fill('x'),['x'.repeat(1000001)],undefined]) assert.equal(await status(main,'key-one',{texts}),400);
 assert.equal(await status(main,'key-one',{texts:['x']},{db:null}),503);
 assert.equal(await status(agent,'key-one',{texts:['x']},{db:{from:()=>{ throw new Error('down'); }}}),503);
});
