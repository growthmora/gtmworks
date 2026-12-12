import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameThroughGate, coverPath, photoOf, uploadPath, visitorPath } from '../addons/plan-board/contract.mjs';
import { boardCsv, boardJson, csvCell, csvColumns, fileNameOf } from '../addons/plan-board/export.mjs';
import { wordsOf } from '../addons/plan-board/pages.mjs';
import { attachmentsStore } from '../addons/plan-board/store/attachments.mjs';
import { backgroundOf } from '../addons/plan-board/store/backgrounds.mjs';
import { photoById, photoFrom, photoLibrary, photoUsed, searchPhotos } from '../lib/plan-board-photos.mjs';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

const catalogues=cataloguesOf('addons/plan-board/messages');

// #1382 (spec #1365 stories 19, 20 and 97): a board's background, its export and the install's photo library, with no
// database: what the gate tells the Add-on, the photo the Add-on keeps, the gate's calls of the library with the install
// owner's key, and the CSV and JSON a board is exported as. The same through the gate and in the browser is
// tests/plan-board-backgrounds.spec.ts.
const key='a'.repeat(64);
const board='70000000-0000-4000-8000-000000000001';
const gate=(more={})=>({'x-gtmworks-gate':key,'x-gtmworks-person':'20000000-0000-0000-0000-000000000001','x-gtmworks-company':'10000000-0000-0000-0000-000000000001',
 'x-gtmworks-role':'contributor','x-gtmworks-language':'en','x-gtmworks-theme':'device','x-forwarded-prefix':'/c/rs-learning/plan/addon',...more});

test('the gate tells the Add-on whether the photo library is set and the install\'s address; a page cannot say either (#1382)',()=>{
 assert.deepEqual([cameThroughGate(gate(),key)?.photos,cameThroughGate(gate(),key)?.origin],[false,'']);
 const told=cameThroughGate(gate({'x-gtmworks-photos':'on','x-gtmworks-origin':'https://app.example.com'}),key);
 assert.deepEqual([told?.photos,told?.origin],[true,'https://app.example.com']);
 assert.equal(cameThroughGate(gate({'x-gtmworks-origin':'javascript:alert(1)'}),key)?.origin,'');
 // Without the gate's key nothing is believed.
 assert.equal(cameThroughGate(gate({'x-gtmworks-gate':'b'.repeat(64),'x-gtmworks-photos':'on'}),key),null);
});

test('a board\'s background is uploaded only to its own path, and a visitor reads its look (#1382)',()=>{
 assert.ok(uploadPath.test(`/api/boards/${board}/background`));
 assert.ok(!uploadPath.test(`/api/boards/${board}/background/x`));
 assert.ok(!uploadPath.test('/api/boards/nope/background'));
 assert.ok(visitorPath.test('/backgrounds.css'));
 assert.ok(visitorPath.test('/assets/0123456789abcdef/backgrounds.css'),'under the files\' name too (#1887)');
 assert.ok(!visitorPath.test('/assets/nothing/backgrounds.css'));
 assert.ok(!visitorPath.test(`/api/boards/${board}/export.csv`),'a visitor exports nothing');
 assert.ok(!visitorPath.test('/api/photos'),'a visitor searches no photos');
 // A photo is chosen for a card's cover at its own path alone (#1775), and a visitor reads neither.
 assert.ok(coverPath.test(`/api/cards/${board}/cover`));
 assert.ok(!coverPath.test(`/api/cards/${board}/cover/x`));
 assert.ok(!coverPath.test('/api/cards/nope/cover'));
 assert.ok(!coverPath.test(`/api/boards/${board}/background`));
 assert.ok(!visitorPath.test(`/api/cards/${board}/cover`),'a visitor keeps no photo');
});

const photo={id:'abc_D-9',image:'https://images.example/photo?w=1080',thumb:'https://images.example/photo?w=400',link:'https://library.example/photos/abc?utm_source=gtmworks',
 by:'  Mona   Ali ',byLink:'https://library.example/@mona?utm_source=gtmworks'};
test('the Add-on keeps a photo only with its id, its addresses and whom it is by (#1382)',()=>{
 assert.deepEqual(photoOf(photo),{...photo,by:'Mona Ali'});
 for(const broken of [{...photo,id:'a/b'},{...photo,image:'javascript:alert(1)'},{...photo,by:' '},{...photo,byLink:undefined},null,'photo'])
  assert.equal(photoOf(broken),null,JSON.stringify(broken));
 assert.deepEqual(backgroundOf({colour:'teal',file:null,photo:null}),{colour:'teal'});
 assert.deepEqual(backgroundOf({colour:null,file:'f',photo:null}),{image:'f'});
 assert.deepEqual(backgroundOf({colour:null,file:null,photo}),{photo:{...photo,by:'Mona Ali'}});
 assert.equal(backgroundOf({colour:null,file:null,photo:{id:'x'}}),null);
 assert.equal(backgroundOf({colour:null,file:null,photo:null}),null);
});

test('a copied board\'s background is served from the file it is copied from until the worker writes it (#1774)',async()=>{
 const board='70000000-0000-4000-8000-000000000001', image='70000000-0000-4000-8000-0000000000f0',
  source='70000000-0000-4000-8000-0000000000f1', company='10000000-0000-0000-0000-000000000001', person='20000000-0000-0000-0000-000000000003';
 /** The store's statements, answered as the database answers them for a board of the Company naming the file, with `waiting` the file's pending write. */
 const reader=(waiting)=>{
  const db={query:async(/** @type {string} */ sql,/** @type {unknown[]} */ params=[])=>{
   if(/^select board_id as board,name,type,size from plan_board\.(attachments|comment_files)/.test(sql)) return [];
   if(/^select id,name,background_type as type from plan_board\.boards where background_file/.test(sql))
    return params[0]===image?[{id:board,name:'Grounds',type:'image/png'}]:[];
   if(/^select b\.id from plan_board\.boards b where b\.id=\$1 and b\.company_id=\$2/.test(sql)) return [{id:board}];
   if(/^select b\.id,b\.name,b\.visibility/.test(sql)) return [{id:board,name:'Grounds',visibility:'company',description:'',template:false,drawerOf:null,closedAt:null,
    madeAt:'2026-12-05T00:00:00.000Z',madeBy:person,commenting:'members',addingMembers:'admins',companyEditing:false,showComplete:true,covers:true,cardCounts:false,cardAging:'off'}];
   if(/^select role from plan_board\.members/.test(sql)) return [];
   if(/^select coalesce\(w\.source,w\.file\) as send from public\.plan_board_file_writes/.test(sql)) return waiting;
   return [];
  }};
  return attachmentsStore(/** @type {any} */({inCompany:(/** @type {unknown} */ _by,/** @type {(db:unknown)=>unknown} */ work)=>work(db)}));
 };
 const by={person,company,role:'contributor'};
 // A background the copy names but the worker has not written yet is sent from the file it is copied from.
 assert.deepEqual(await reader([{send:source}]).fileOf(by,image),{name:'background.png',type:'image/png',size:null,send:source});
 // Written, it is sent from its own file; one not of this Company's boards is the missing page.
 assert.deepEqual(await reader([]).fileOf(by,image),{name:'background.png',type:'image/png',size:null,send:image});
 await assert.rejects(reader([]).fileOf(by,'70000000-0000-4000-8000-0000000000f2'),error=>/** @type {any} */(error).status===404);
});

test('the photo library is offered only with the install owner\'s key, which stays out of every answer (#1382)',async()=>{
 assert.equal(photoLibrary({}),null);
 assert.equal(photoLibrary({PLAN_BOARD_PHOTOS_KEY:'  '}),null);
 assert.equal(photoLibrary({PLAN_BOARD_PHOTOS_KEY:'two words'}),null);
 assert.deepEqual(photoLibrary({PLAN_BOARD_PHOTOS_KEY:' k-1 '}),{origin:'https://api.unsplash.com',key:'k-1'});
 const library=photoLibrary({PLAN_BOARD_PHOTOS_KEY:'owner-key',PLAN_BOARD_PHOTOS_ADDRESS:'http://127.0.0.1:9/'});
 assert.deepEqual(library,{origin:'http://127.0.0.1:9',key:'owner-key'});
 // The key never goes in the clear past this machine: plain HTTP only to a loopback address.
 assert.equal(photoLibrary({PLAN_BOARD_PHOTOS_KEY:'owner-key',PLAN_BOARD_PHOTOS_ADDRESS:'http://photos.example.com'}),null);
 assert.deepEqual(photoLibrary({PLAN_BOARD_PHOTOS_KEY:'owner-key',PLAN_BOARD_PHOTOS_ADDRESS:'http://127.0.0.140:8645'}),{origin:'http://127.0.0.140:8645',key:'owner-key'});
 assert.deepEqual(photoLibrary({PLAN_BOARD_PHOTOS_KEY:'owner-key',PLAN_BOARD_PHOTOS_ADDRESS:'https://photos.example.com'}),{origin:'https://photos.example.com',key:'owner-key'});
 const described=(id,name='Mona')=>({id,urls:{regular:`http://127.0.0.1:9/i/${id}.jpg`,small:`http://127.0.0.1:9/i/${id}-s.jpg`},
  links:{html:`http://127.0.0.1:9/photos/${id}`,download_location:`http://127.0.0.1:9/photos/${id}/download?ixid=1`},user:{name,links:{html:`http://127.0.0.1:9/@${name}`}}});
 /** @type {Array<{url:string,headers:Record<string,string>}>} */
 const asked=[];
 const fetching=async(url,options)=>{
  asked.push({url:String(url),headers:options.headers});
  const at=new URL(url);
  if(at.pathname==='/search/photos') return Response.json({total_pages:2,results:[described('one'),{id:'broken'}]});
  if(at.pathname==='/photos') return Response.json(Array.from({length:18},(_,n)=>described(`p${n}`)));
  if(at.pathname==='/photos/one') return Response.json(described('one'));
  if(at.pathname==='/photos/one/download') return Response.json({url:'x'});
  return new Response('no',{status:404});
 };
 const found=await searchPhotos(library,'  sea   view ',1,fetching);
 assert.deepEqual(found?.photos.map(one=>one.id),['one'],'a photo the library described wrongly is left out');
 assert.equal(found?.more,true);
 assert.equal(found?.photos[0].link,'http://127.0.0.1:9/photos/one?utm_source=gtmworks&utm_medium=referral');
 assert.equal(found?.photos[0].byLink,'http://127.0.0.1:9/@Mona?utm_source=gtmworks&utm_medium=referral');
 const search=new URL(asked[0].url);
 assert.deepEqual([search.searchParams.get('query'),search.searchParams.get('orientation'),search.searchParams.get('content_filter')],['sea view','landscape','high']);
 assert.equal(asked[0].headers.authorization,'Client-ID owner-key');
 // An empty search shows the library's newest; a page past 50 is the first.
 const newest=await searchPhotos(library,'',99,fetching);
 assert.deepEqual([newest?.photos.length,newest?.more,new URL(asked[1].url).searchParams.get('page')],[18,true,'1']);
 assert.ok(!JSON.stringify([found,newest]).includes('owner-key'));
 // The last page the gate reads says no more follow, whatever the library says.
 assert.equal((await searchPhotos(library,'',50,fetching))?.more,false);
 assert.equal((await searchPhotos(library,'sea',50,async()=>Response.json({total_pages:90,results:[described('one')]})))?.more,false);
 // A photo chosen is read from the library, and its use reported at the library's own address alone.
 const chosen=await photoById(library,'one',fetching);
 assert.equal(chosen?.photo.by,'Mona');
 await photoUsed(library,chosen?.used??null,fetching);
 assert.equal(asked.at(-1)?.url,'http://127.0.0.1:9/photos/one/download?ixid=1');
 const before=asked.length;
 await photoUsed(library,'https://elsewhere.example/steal',fetching);
 assert.equal(asked.length,before,'no other address is called with the key');
 assert.equal(await photoById(library,'../x',fetching),null);
 assert.equal(await photoById(library,'missing',fetching),null);
 assert.equal(await searchPhotos(library,'x',1,async()=>new Response('down',{status:500})),null);
 assert.equal(photoFrom({id:'x'}),null);
});

const read={id:board,name:'Content plan: May',description:'d',you:{role:'admin'},lastChange:9,
 labels:[{id:'l1',name:'Video',colour:'sky'},{id:'l2',name:'',colour:'red_bold'}],people:[{id:'p1',name:'Mona'},{id:'p2',name:'Omar'}],
 lists:[{id:'a',name:'Ideas',cards:[{id:'c1',number:1,name:'=HYPERLINK("x")',description:'Line one\nline, "two"',list:'a',labels:['l1','l2'],members:['p1','p2'],
  start:null,due:'2027-03-01T10:00:00.000Z',complete:true,checklists:[{items:[{checked:true},{checked:false}]}],attachments:[{}],voters:['p1']}]}],
 archivedLists:[{id:'z',name:'Old',cards:[{id:'c3',number:3,name:'Shelved',description:'',list:'z',labels:[],members:[],start:null,due:null,complete:false,checklists:[],attachments:[],voters:[]}]}],archivedCards:[{id:'c2',number:2,name:'Gone',description:'',list:'a',labels:[],members:[],start:null,due:null,complete:false,checklists:[],attachments:[],voters:[]}]};

test('a board\'s CSV export is a row a card, in the person\'s language, safe to open in a spreadsheet (#1382)',()=>{
 const csv=boardCsv(read,{words:wordsOf('en'),link:card=>`https://app.example.com/c/rs/plan/c/${card}`,comments:new Map([['c1',3]])});
 assert.ok(csv.startsWith('﻿'));
 const lines=csv.slice(1).trimEnd().split('\r\n');
 assert.equal(lines[0],'Card ID,Card number,Card name,Card link,Description,List,Labels,Members,Start date,Due date,Complete,Archived,Checklist items done,Checklist items,Attachments,Comments,Votes');
 assert.equal(lines.length,4,'the header, one open card (its line break kept inside quotes), one archived card and one of an archived list');
 assert.ok(csv.includes(`c1,1,"'=HYPERLINK(""x"")",https://app.example.com/c/rs/plan/c/c1,"Line one\nline, ""two""",Ideas,"Video, red_bold","Mona, Omar",,2027-03-01T10:00:00.000Z,Yes,No,1,2,1,3,1`));
 assert.ok(csv.includes('c2,2,Gone,https://app.example.com/c/rs/plan/c/c2,,Ideas,,,,,No,Yes,0,0,0,0,0'));
 assert.ok(csv.includes('c3,3,Shelved,https://app.example.com/c/rs/plan/c/c3,,Old,,,,,No,Yes,0,0,0,0,0'));
 const arabic=boardCsv(read,{words:wordsOf('ar'),link:card=>card});
 assert.ok(arabic.includes('اسم الكارت')&&arabic.includes('أيوه'));
 // Hide votes (#2825): a card the exporter has not voted on says no count, not none; one they voted on says its count.
 const hidden=boardCsv({...read,settings:{votesHidden:true}},{words:wordsOf('en'),link:card=>card}).slice(1).trimEnd().split('\r\n');
 assert.deepEqual(hidden.slice(1).map(line=>line.split(',').at(-1)),['1','','']);
 for(const column of csvColumns) for(const language of ['en','ar']) assert.ok(catalogues[language][column],`${column} in ${language}`);
 assert.deepEqual(['=1','+1','-1','@x','\tx','plain','a,b'].map(csvCell),["'=1","'+1","'-1","'@x","'\tx",'plain','"a,b"']);
});

test('a board\'s JSON export holds the board and its activity, and nothing of the page that asked (#1382)',()=>{
 const at=new Date('2027-01-02T03:04:05.000Z');
 const exported=boardJson(read,[{id:9,kind:'board.created'}],at);
 assert.equal(exported.exportedAt,'2027-01-02T03:04:05.000Z');
 assert.deepEqual(exported.activity,[{id:9,kind:'board.created'}]);
 assert.ok(!('you' in exported)&&!('lastChange' in exported));
 assert.equal(exported.lists[0].cards[0].id,'c1');
 assert.equal(fileNameOf('Content plan: May'),'Content-plan-May');
 assert.equal(fileNameOf('خطة المحتوى'),'خطة-المحتوى');
 assert.equal(fileNameOf('???'),'board');
});
