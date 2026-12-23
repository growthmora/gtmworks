import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { changed, isFigure, layoutOf, numbersTiles, tileWidths } from '../lib/numbers-tiles.mjs';
import { roleAtLeast } from '../lib/member-roles.mjs';
import { routePermissions } from '../lib/route-permissions.mjs';

// #4202: how a Company lays out Numbers. The real route runs over a database that holds its row and keeps a layout only over
// the revision it was made on, as public.set_numbers_layout does (supabase/tests/numbers_layouts.sql).
const company='c4202000-0000-4000-8000-000000000001', first=[...numbersTiles];
const require=createRequire(import.meta.url), file='app/api/numbers/layout/route.ts';
function load(imports) {
 const exports={};
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 runInNewContext(outputText,{exports,require:name=>imports[name]??require(name.replace(/^@\//,'../')),Error});
 return exports;
}
/** `between` runs once a layout has been read and before it is written: where another person's change lands. */
function server({between=()=>{},down=false}={}) {
 const state={row:null,writes:0};
 const db=role=>({
  auth:{getUser:async()=>({data:{user:role?{id:role}:null}})},
  from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>{ const data=structuredClone(state.row); await between(); return down?{data:null,error:{}}:{data,error:null}; }})})}),
  rpc:async(name,{c,tiles,hidden,was})=>{
   assert.deepEqual([name,c],['set_numbers_layout',company]);
   if((state.row?.revision??0)!==was) return {data:null,error:null};
   state.row={tiles:[...tiles],hidden:[...hidden],revision:was+1}; state.writes++; return {data:was+1,error:null};
  }});
 const as=(role,headers={})=>async(change,at=company,person=role)=>{
  const {NextRequest}=require('next/server');
  const route=load({'@/lib/supabase':{supabase:async()=>db(role)},
   '@/lib/route-permissions.mjs':{routeAllowed:async(_,asked,method)=>roleAtLeast(role,routePermissions[asked][method])}});
  const answer=await route.POST(new NextRequest('http://app.test/api/numbers/layout',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify({company:at,person,change})}));
  return {status:answer.status,...await answer.json()};
 };
 return {state,as};
}
const without=(list,...gone)=>list.filter(one=>!gone.includes(one));

test('an Administrator and a Manager take a tile off, put it back in its place, move one and bring the first layout back',async()=>{
 const {as,state}=server(), owner=as('owner'), manager=as('manager');
 assert.deepEqual(await owner({tile:'revenue',shown:false}),{status:200,state:'kept',order:first,hidden:['revenue'],revision:1});
 const moved=['campaigns',...without(first,'campaigns')];
 assert.deepEqual(await manager({tile:'campaigns',before:'spend'}),{status:200,state:'kept',order:moved,hidden:['revenue'],revision:2});
 assert.deepEqual((await manager({tile:'revenue',shown:true})).hidden,[]);
 assert.deepEqual((await owner({tile:'spend',before:null})).order.at(-1),'spend');
 assert.deepEqual(await owner({reset:true}),{status:200,state:'kept',order:first,hidden:[],revision:5});
 assert.equal(state.writes,5);
});

test('a Contributor, a Viewer, a stranger and a signed-out request change nothing, nor does a page of another site',async()=>{
 const {as,state}=server(), change={tile:'spend',shown:false};
 for(const role of ['contributor','viewer','nobody']) assert.deepEqual(await as(role)(change),{status:403,error:'numbersNotAllowed'},role);
 assert.equal((await as(null)(change)).status,401);
 assert.equal((await as('owner',{Origin:'https://elsewhere.test','Sec-Fetch-Site':'cross-site'})(change)).status,403);
 assert.equal(state.row,null);
});

test('a page drawn for one person changes nothing once another has signed in',async()=>{
 const {as,state}=server();
 assert.deepEqual(await as('manager')({tile:'spend',shown:false},company,'owner'),{status:409,error:'readerChanged'});
 assert.equal(state.row,null);
});

test('only a tile of the list, and one change at a time, is taken',async()=>{
 const {as,state}=server();
 for(const change of [null,'reset',{},{reset:false},{tile:'profit',shown:true},{tile:'spend',shown:'yes'},{tile:'spend',before:'profit'},{tile:'spend',before:'spend'},{tile:'spend'},{tile:'spend',shown:false,before:'leads'},{tile:'spend',shown:false,formula:'1+1'}])
  assert.deepEqual(await as('owner')(change),{status:400,error:'numbersInvalid'},JSON.stringify(change));
 assert.equal((await as('owner')({reset:true},'not-a-company')).status,400);
 assert.equal(state.row,null);
});

test('two people changing the layout at once both keep their change, and the second is answered both',async()=>{
 let once=true; const {as,state}=server({between:async()=>{ if(once) { once=false; await as('manager')({tile:'campaigns',before:'days'}); } }});
 const said=await as('owner')({tile:'leads',shown:false});
 const both={order:[...without(first,'days','channels','campaigns'),'campaigns','days','channels'],hidden:['leads'],revision:2};
 assert.deepEqual(said,{status:200,state:'kept',...both});
 assert.deepEqual(state.row,{tiles:both.order,hidden:both.hidden,revision:2});
});

test('a change that could not be kept says so and writes nothing',async()=>{
 const unread=server({down:true});
 assert.deepEqual(await unread.as('owner')({reset:true}),{status:503,error:'numbersNotSaved'});
 const busy=server({between:()=>{ busy.state.row={tiles:first,hidden:[],revision:(busy.state.row?.revision??0)+1}; }});
 assert.deepEqual(await busy.as('owner')({tile:'spend',shown:false}),{status:503,error:'numbersNotSaved'});
 assert.equal(busy.state.writes,0);
});

test('a layout kept before a tile was made shows it at the end, and one the list no longer has is left out',()=>{
 assert.deepEqual(layoutOf({tiles:['campaigns','gone','spend','campaigns'],hidden:['gone','spend']}),{order:['campaigns','spend',...without(first,'campaigns','spend')],hidden:['spend']});
 assert.deepEqual(layoutOf(null),{order:first,hidden:[]});
 for(const tile of first) for(const before of [null,...without(first,tile)]) assert.deepEqual([...changed(layoutOf(),{tile,before}).order].sort(),[...first].sort());
});

test('the database takes the tiles of the list and no other',()=>{
 const sql=readFileSync('supabase/migrations/20270807042020_numbers_layouts.sql','utf8');
 assert.deepEqual([...sql.matchAll(/<@ array\[([^\]]+)\]/g)].map(([,names])=>names.replaceAll("'",'').split(',')),[first,first]);
});

test('the figures that stand together fill their rows, four at most, and a panel has a row of its own',()=>{
 const spans=tiles=>tileWidths(tiles).map(one=>one.span), figures=first.filter(isFigure);
 assert.deepEqual(spans(first),[3,3,3,3,6,6,12,12,12]);
 for(let many=1;many<=figures.length;many++) assert.equal(spans(figures.slice(0,many)).reduce((sum,one)=>sum+one,0)%12,0,`${many} fill their rows`);
 assert.deepEqual(spans(['spend','days','leads','sales']),[12,12,6,6]);
 assert.deepEqual(tileWidths(['spend','leads','sales','days']).map(one=>one.alone),[false,false,true,true]);
});
