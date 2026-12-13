// Bringing a Plan board in from another product's export (#1398, spec #1365 stories 99 to 101): the export read into
// what the store writes, each part checked and put in order, and each part that cannot come in named with why; and the
// gate's fetch of an attachment's file with the Administrator's key, sent to the source alone and kept nowhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addedOf, parts, readExport, sourceFile, whys } from '../addons/plan-board/board-import.mjs';
import { hostsOf, importFailures, importSource, keyHostAllowed } from '../addons/plan-board/contract.mjs';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { Refused } from '../addons/plan-board/refused.mjs';
import { credentialOf, guardedGet, importedFile } from '../lib/plan-board-import.mjs';

// A board export in the shape the REA lab board's has, with made-up people and the source's host replaced
// (tests/fixtures/plan-board-import/lab-board.json).
const lab=()=>JSON.parse(readFileSync('tests/fixtures/plan-board-import/lab-board.json','utf8'));
const id=(/** @type {number} */ n)=>n.toString(16).padStart(24,'0');

test('an export is read whole: its lists, open and archived cards in order, labels, checklists, comments with their authors and dates, attachments, covers and Custom Fields',()=>{
 const read=readExport(lab());
 assert.equal(read.name,'Lab content plan');
 assert.equal(read.visibility,'company');
 assert.equal(read.background,'green');
 assert.deepEqual(read.settings,{commenting:'members',addingMembers:'admins',companyEditing:true,showComplete:true,covers:true,agingStyle:'fade',voting:true,calendarSync:false,customFields:true,map:true});
 assert.deepEqual(read.lists.map(list=>[list.name,list.archived,list.colour,list.limit]),[['Ideas',false,null,null],['Doing',false,'amber',5],['Review',false,null,null],['Old ideas',true,null,null]]);
 assert.deepEqual(read.cards.map(card=>card.name),['Ramadan series','---','https://example.org/trend-report','Launch video','Carousel: five tips','Archived teaser','Podcast idea']);
 const [ramadan,,,launch,carousel,teaser]=read.cards;
 assert.equal(teaser.archived,'2026-11-15T08:30:00.000Z');
 assert.equal(carousel.template,true);
 assert.deepEqual({start:ramadan.start,due:ramadan.due,reminder:ramadan.reminder,complete:ramadan.complete},{start:'2026-12-10T12:00:00.000Z',due:'2026-12-20T12:00:00.000Z',reminder:1440,complete:false});
 assert.equal(launch.complete,true);
 assert.deepEqual(launch.cover,{colour:'amber',size:'half'});
 assert.deepEqual(ramadan.cover,{attachment:id(71),size:'full'});
 // Labels keep their names and colours, a light or dark shade as subtle or bold; one with none is a light grey.
 assert.deepEqual(read.labels.map(label=>[label.name,label.colour]),[['Plan','green'],['Urgent','red'],['Video','purple_subtle'],['No colour','black_subtle'],['','blue_bold']]);
 assert.deepEqual(read.changed,[{part:'labels',name:'No colour',why:'noColour'}]);
 // Checklists with their items, ticked or not, with their person and due date.
 assert.deepEqual(read.checklists.map(list=>[list.name,list.items.map(item=>[item.name,item.checked,item.member,item.due])]),[
  ['Posts',[['Write captions',true,id(12),null],['Book the studio',false,id(11),'2026-12-05T10:00:00.000Z']]],['Edit',[['Cut the intro',false,null,null]]]]);
 // Comments with their authors and the dates they were written, a person who left the board among them.
 assert.deepEqual(read.comments.map(comment=>[comment.author,comment.at,comment.body]),[
  [id(12),'2026-11-12T10:15:00.000Z','Draft is in the brief.'],[id(11),'2026-11-13T11:00:00.000Z','@karimf looks good, ship it'],
  [id(14),'2026-11-14T12:00:00.000Z','I left the team; notes are in the drive.'],[id(13),'2026-11-16T09:45:00.000Z','Needs the logo at the end.']]);
 // Its people: the members with their role, and the one who left, who wrote and was on a card.
 assert.deepEqual(read.people.map(one=>[one.name,one.username,one.role]),[['Nour Adel','nouradel','admin'],['Karim Fawzy','karimf','member'],['Salma Reda','salmar','observer'],['Hady Samir','hadys',null]]);
 // Custom Fields of the five kinds, a dropdown's options with their colours, and a card's value of each; an unticked box is no value.
 assert.deepEqual(read.fields.map(field=>[field.name,field.kind,field.onFront,field.options.map(option=>[option.name,option.colour])]),[
  ['Channel','dropdown',true,[['Instagram','pink'],['TikTok',null]]],['Approved','checkbox',false,[]],['Budget','number',true,[]],['Shoot day','date',false,[]],['Note','text',false,[]]]);
 assert.deepEqual(ramadan.values.map(value=>value.value),[{option:id(91)},{checked:true},{number:'1500.5'},{date:'2026-12-12T09:00:00.000Z'},{text:'Ask for the studio'}]);
 assert.deepEqual(launch.values.map(value=>value.value),[{option:id(92)}]);
 // Attachments: an uploaded file on the board's own origin is fetched later; a link is a link; an upload elsewhere is a link, named.
 assert.deepEqual(ramadan.attachments.map(file=>[file.name,Boolean(file.source),file.url]),[
  ['brief cover.png',true,`https://boards.example/1/cards/${id(41)}/attachments/${id(71)}/download/brief%20cover.png`],['Reference board',false,'https://example.org/moodboard']]);
 assert.deepEqual(launch.attachments.map(file=>[file.name,Boolean(file.source)]),[['script.pdf',true],['old upload.png',false]]);
 assert.deepEqual(read.counts,{people:{in:4,out:0},lists:{in:4,out:0},cards:{in:7,out:0},labels:{in:5,out:0},checklists:{in:2,out:0},items:{in:3,out:0},
  comments:{in:4,out:1},attachments:{in:4,out:0},files:{in:2,out:1},fields:{in:5,out:0},values:{in:6,out:0},votes:{in:0,out:0}});
 // A card's location comes in at its point, named by its place (#1389), and the board has the Map on for it.
 assert.deepEqual(launch.location,{name:'Studio',address:'Cairo',lat:30.0444,lng:31.2357});
 assert.equal(ramadan.location,null);
 // A point with a part missing, blank or of no kind is none, never 0, and never stops the import.
 for(const coordinates of [{latitude:30,longitude:null},'30,',{latitude:{toString:'invalid'},longitude:31.2357}]) {
  const board=lab();
  board.cards.find((/** @type {any} */ card)=>card.name==='Launch video').coordinates=coordinates;
  const again=readExport(board);
  assert.equal(again.cards.find(card=>card.name==='Launch video')?.location,null,JSON.stringify(coordinates));
  assert.deepEqual(again.missed.find(one=>one.why==='location'),{part:'cards',name:'Launch video',why:'location'});
 }
 // What does not come in, each with why: stickers, a file elsewhere, a comment on a card the export lacks, the rest of the history.
 assert.deepEqual(read.missed,[{part:'cards',name:'Launch video',why:'stickers'},
  {part:'files',name:'old upload.png',why:'fileElsewhere'},{part:'comments',name:'Deleted card',why:'noCard'},{part:'history',name:'3',why:'history'}]);
});

test('a card is added when Trello says it was: the second its id holds, none for an id that holds no time or one to come (#2940)',()=>{
 const read=readExport(lab());
 assert.equal(read.cards.find(card=>card.name==='Podcast idea').added,'2025-06-03T08:15:00.000Z');
 assert.equal(read.cards.find(card=>card.name==='Ramadan series').added,null);
 assert.equal(addedOf('683EAF045F1E2D3C4B5A6978'),'2025-06-03T08:15:00.000Z');
 for(const none of ['not an id','683eaf04','ffffffff5f1e2d3c4b5a6978','683eaf045f1e2d3c4b5a697z']) assert.equal(addedOf(none),null,none);
});

test('an export that is no board\'s is refused, and every value of one is checked for its kind and length',()=>{
 for(const one of [null,[],'board',{name:'x'},{name:'x',lists:[],cards:{}},{lists:[],cards:[]}]) assert.throws(()=>readExport(one),(/** @type {any} */ error)=>error instanceof Refused&&error.reason==='exportInvalid');
 const board=lab();
 board.cards[0].name='x'.repeat(17000);
 board.cards[0].start='2027-01-01T00:00:00.000Z';
 board.cards[1].idList='no such list';
 board.cards[2].idLabels=[...board.cards[2].idLabels,'no such label'];
 board.lists[0].name='   ';
 board.actions.push(...Array.from({length:1000},(_,n)=>({type:'updateCard',id:`a${n}`})));
 const read=readExport(board);
 assert.equal([...read.cards[0].name].length,16384);
 assert.equal(read.cards[0].start,null);
 assert.deepEqual(read.changed.filter(note=>note.part==='cards').map(note=>note.why),['tooLong','startAfterDue']);
 assert.ok(read.missed.some(note=>note.name==='---'&&note.why==='noList'));
 assert.equal(read.lists[0].name,'—');
 assert.deepEqual(read.cards[1].labels,[]);
 assert.ok(read.missed.some(note=>note.why==='exportLimit'&&note.name==='1008'));
});

test('a comment copied with a card is one of its comments, kept with its author and date',()=>{
 const board=lab();
 const written=board.actions.find((/** @type {any} */ action)=>action.type==='commentCard');
 board.actions.push({...structuredClone(written),id:'copied1',type:'copyCommentCard',date:'2026-11-20T08:00:00.000Z'});
 const read=readExport(board), before=readExport(lab());
 assert.equal(read.comments.length,before.comments.length+1);
 assert.equal(read.counts.comments.in,before.counts.comments.in+1);
});

test('a comment whose author the export names no details for is kept by their id, and an omitted card\'s attachments and values are counted out',()=>{
 const board=lab();
 const written=board.actions.find((/** @type {any} */ action)=>action.type==='commentCard');
 board.actions.push({...structuredClone(written),id:'nobody1',idMemberCreator:id(999),memberCreator:null});
 const read=readExport(board);
 assert.ok(read.people.some(person=>person.id===id(999)&&person.name===id(999)));
 const lost=lab();
 lost.cards[0].idList='gone';
 lost.cards[0].attachments=[{id:'a1',url:'https://elsewhere.example/a',name:'a'},{id:'a2',url:'https://elsewhere.example/b',name:'b'}];
 lost.cards[0].customFieldItems=[{idCustomField:'x',value:{text:'y'}}];
 const before=readExport(lab()), after=readExport(lost);
 assert.equal(after.counts.attachments.out,before.counts.attachments.out+2);
 assert.equal(after.counts.values.out,before.counts.values.out+1);
});

test('a name cut to fit and a field told apart by a number are each named as changed',()=>{
 const board=lab();
 board.customFields=[{id:'f0',name:'Same',type:'text',pos:1},{id:'f1',name:'Same',type:'text',pos:2},
  {id:'f2',name:'Pick',type:'list',pos:3,options:[{id:'o1',value:{text:'o'.repeat(150)},pos:1}]}];
 for(const card of board.cards) card.customFieldItems=[];
 board.members.push({id:id(998),fullName:'n'.repeat(200),username:'long'});
 board.cards[0].attachments=[{id:'a9',url:'https://elsewhere.example/a',name:'f'.repeat(300)}];
 const read=readExport(board);
 const changed=read.changed.map(note=>[note.part,note.why]);
 for(const one of [['fields','fieldRenamed'],['fields','tooLong'],['people','tooLong'],['attachments','tooLong']]) assert.ok(changed.some(note=>note[0]===one[0]&&note[1]===one[1]),one.join(' '));
});

test('a card takes its first 500 checklists and a checklist its first 200 items, as a person may add them; the rest are said missed (#1664)',()=>{
 const board=lab();
 const [first]=board.checklists;
 const hex=n=>n.toString(16).padStart(24,'0');
 // 501 checklists on one card, the first of them with 202 items.
 board.checklists=Array.from({length:501},(_,n)=>({...first,id:hex(0x10000+n),name:`List ${n}`,pos:n+1,
  checkItems:n?[]:Array.from({length:202},(__,m)=>({id:hex(0x20000+m),idChecklist:hex(0x10000),name:`Item ${m}`,state:'incomplete',pos:m+1,due:null,idMember:null}))}));
 const read=readExport(board);
 assert.equal(read.checklists.length,500);
 assert.equal(read.checklists[0].items.length,200);
 assert.deepEqual(read.checklists[0].items.at(-1).name,'Item 199');
 assert.deepEqual(read.missed.filter(note=>note.part==='checklists').map(note=>[note.name,note.why]),[['List 500','tooManyChecklists']]);
 assert.deepEqual(read.missed.filter(note=>note.part==='items').map(note=>[note.name,note.why]),[['Item 200','checklistFull'],['Item 201','checklistFull']]);
 assert.deepEqual(read.counts.checklists,{in:500,out:1});
 assert.deepEqual(read.counts.items,{in:200,out:2});
});

test('two Custom Fields of one kind and name are told apart, fifty fill a board, and a value the field cannot take is named',()=>{
 const board=lab();
 board.customFields=Array.from({length:52},(_,n)=>({id:`f${n}`,name:n<3?'Same':`Field ${n}`,type:n===2?'number':'text',pos:n}));
 for(const card of board.cards) card.customFieldItems=[];
 board.cards[0].customFieldItems=[{idCustomField:'f0',value:{text:'one'}},{idCustomField:'f2',value:{number:'x'}},{idCustomField:'gone',value:{text:'y'}}];
 const read=readExport(board);
 // A number field may share a text field's name: only one kind's names are told apart.
 assert.deepEqual(read.fields.slice(0,3).map(field=>field.name),['Same','Same (2)','Same']);
 assert.equal(read.fields.length,50);
 assert.deepEqual(read.missed.filter(note=>note.part==='fields').map(note=>note.why),['tooManyFields','tooManyFields']);
 assert.deepEqual(read.cards[0].values,[{field:'f0',value:{text:'one'}}]);
 assert.deepEqual(read.missed.filter(note=>note.part==='values').map(note=>[note.name,note.why]),[['Ramadan series: Same','valueInvalid'],['Ramadan series','noField']]);
});

test('only an https file of the board\'s own source, at the path its uploads are kept at, is ever fetched with the key',()=>{
 const card=id(41), file=id(71);
 const at=`https://boards.example/1/cards/${card}/attachments/${file}/download/a.png`;
 assert.equal(sourceFile(at,'https://boards.example',card,file),true);
 assert.equal(sourceFile(at,'https://other.example',card,file),false);
 assert.equal(sourceFile(at,null,card,file),false);
 assert.equal(sourceFile(at,'https://boards.example',card,id(72)),false);
 for(const address of [at.replace('https:','http:'),at.replace('boards.example','10.0.0.5'),at.replace('boards.example','localhost'),at.replace('boards.example','db.internal'),
  `${at}?x=1`,at.replace('/download/','/view/'),at.replace('https://','https://user:pass@')]) assert.equal(importSource(address),null,address);
 assert.ok(importSource(at));
});

/** A fake source that records each fetch and answers with what `answer` gives. */
function fakeSource(answer) {
 /** @type {Array<{url:string,headers:Record<string,string>}>} */
 const calls=[];
 return {calls,fetching:async(/** @type {URL} */ url,/** @type {RequestInit} */ init={})=>{ calls.push({url:String(url),headers:/** @type {any} */(init.headers)}); return answer(String(url)); }};
}
const source=`https://boards.example/1/cards/${id(41)}/attachments/${id(71)}/download/brief%20cover.png`;
const credential={key:'0123456789abcdef0123456789abcdef',token:'ATTAabcdefghijklmnopqrstuvwxyz0123456789'};
/** An install that lets the key go to the fixture's host (PLAN_BOARD_IMPORT_HOSTS). */
const listed={PLAN_BOARD_IMPORT_HOSTS:'other.example, boards.example'};

test('the key goes only to a host the install lists, exactly and whatever its case; unlisted, unset or a name under a listed one gets nothing',async()=>{
 const store=async()=>({id:'f0000000-0000-0000-0000-000000000001',size:1,type:'image/png'});
 const at=(/** @type {string} */ host)=>source.replace('boards.example',host);
 for(const [env,url,sent] of /** @type {Array<[Record<string,string>,string,boolean]>} */([
  [listed,source,true],
  [{PLAN_BOARD_IMPORT_HOSTS:'BOARDS.Example'},at('Boards.EXAMPLE'),true],
  [{PLAN_BOARD_IMPORT_HOSTS:'other.example'},source,false],
  [{},source,false],
  [{PLAN_BOARD_IMPORT_HOSTS:''},source,false],
  [listed,at('files.boards.example'),false],
  [{PLAN_BOARD_IMPORT_HOSTS:'*.example,example'},source,false],
 ])) {
  const {calls,fetching}=fakeSource(()=>new Response('x'));
  const got=await importedFile('c',url,credential,{fetching,store,env});
  assert.equal('stored' in got,sent,`${url} with ${JSON.stringify(env)}`);
  if(!sent) { assert.deepEqual(got,{notAllowed:true}); assert.equal(calls.length,0); }
 }
 assert.deepEqual(hostsOf(' boards.example ,Other.Example,,*.bad,10.0.0.1,boards.example'),['boards.example','other.example']);
 assert.equal(keyHostAllowed('Boards.Example',['boards.example']),true);
 assert.equal(keyHostAllowed('a.boards.example',['boards.example']),false);
});

test('the gate fetches a file with the key once, sends it to the source alone, and stores what came back as an upload',async()=>{
 const {calls,fetching}=fakeSource(()=>new Response(new Uint8Array([137,80,78,71]),{headers:{'content-type':'image/png','content-length':'4'}}));
 /** @type {Array<{company:string,type:string|null}>} */
 const stored=[];
 const store=async(/** @type {string} */ company,/** @type {any} */ _body,/** @type {string|null} */ type)=>{ stored.push({company,type}); return {id:'f0000000-0000-0000-0000-000000000001',size:4,type:'image/png'}; };
 const got=await importedFile('10000000-0000-0000-0000-000000000001',source,credential,{fetching,store,env:listed});
 assert.deepEqual(got,{stored:{id:'f0000000-0000-0000-0000-000000000001',size:4,type:'image/png'}});
 assert.deepEqual(calls,[{url:source,headers:{'accept-encoding':'identity',authorization:`OAuth oauth_consumer_key="${credential.key}", oauth_token="${credential.token}"`}}]);
 assert.deepEqual(stored,[{company:'10000000-0000-0000-0000-000000000001',type:'image/png'}]);
 assert.ok(!JSON.stringify(got).includes(credential.key)&&!JSON.stringify(got).includes(credential.token));
});

test('a redirect elsewhere leaves the key behind, one to plain http or a bare address is not followed, and a refusal says why',async()=>{
 const redirected=fakeSource(url=>url===source?new Response(null,{status:302,headers:{location:'https://files.example/signed/a.png'}}):new Response('x',{headers:{'content-type':'image/png'}}));
 const store=async()=>({id:'f0000000-0000-0000-0000-000000000001',size:1,type:'image/png'});
 assert.ok('stored' in await importedFile('c',source,credential,{fetching:redirected.fetching,store,env:listed}));
 assert.deepEqual(redirected.calls.map(call=>[call.url,Object.keys(call.headers)]),[[source,['accept-encoding','authorization']],['https://files.example/signed/a.png',['accept-encoding']]]);
 for(const location of ['http://files.example/a.png','https://127.0.0.1/a.png','https://localhost/a.png']) {
  const {fetching}=fakeSource(()=>new Response(null,{status:302,headers:{location}}));
  assert.deepEqual(await importedFile('c',source,credential,{fetching,store,env:listed}),{failed:'unavailable'},location);
 }
 for(const [status,why] of [[404,'notFound'],[401,'refused'],[403,'refused'],[500,'unavailable']]) {
  const {fetching}=fakeSource(()=>new Response('no',{status:/** @type {number} */(status)}));
  assert.deepEqual(await importedFile('c',source,credential,{fetching,store,env:listed}),{failed:why});
 }
 // A file sent encoded would be kept as its encoded bytes: it does not come in.
 const encoded=fakeSource(()=>new Response('x',{headers:{'content-encoding':'gzip'}}));
 assert.deepEqual(await importedFile('c',source,credential,{fetching:encoded.fetching,store,env:listed}),{failed:'unavailable'});
 const big=fakeSource(()=>new Response('x',{headers:{'content-length':String(11*1024*1024)}}));
 assert.deepEqual(await importedFile('c',source,credential,{fetching:big.fetching,store,env:listed}),{failed:'tooLarge'});
 const nothing=fakeSource(()=>new Response('x'));
 assert.deepEqual(await importedFile('c','https://10.0.0.1/1/cards/a/attachments/b/download/c',credential,{fetching:nothing.fetching,store,env:listed}),{failed:'notSource'});
 assert.equal(nothing.calls.length,0);
 // A test's fake source, on this machine alone, answers the same path.
 const fake=fakeSource(()=>new Response('x'));
 await importedFile('c',source,credential,{fetching:fake.fetching,store,env:{...listed,PLAN_BOARD_IMPORT_FILES_ADDRESS:'http://127.0.0.1:4555'}});
 assert.equal(fake.calls[0].url,`http://127.0.0.1:4555/1/cards/${id(41)}/attachments/${id(71)}/download/brief%20cover.png`);
 const outside=fakeSource(()=>new Response('x'));
 await importedFile('c',source,credential,{fetching:outside.fetching,store,env:{...listed,PLAN_BOARD_IMPORT_FILES_ADDRESS:'http://files.example'}});
 assert.equal(outside.calls[0].url,source);
});

test('a key or a token is letters, digits and ._~- alone, so nothing else is ever written into the header',()=>{
 assert.equal(credentialOf(credential.key),credential.key);
 for(const bad of ['short','has space in it','quote"inside12','comma,inside12',null,'x'.repeat(513)]) assert.equal(credentialOf(bad),null);
});

test('every part the report counts, every reason it gives and every failure of a file has its words in both catalogues',()=>{
 const capital=(/** @type {string} */ word)=>`${word[0].toUpperCase()}${word.slice(1)}`;
 const catalogues=cataloguesOf('addons/plan-board/messages');
 const keys=[...parts.map(part=>`importPart${capital(part)}`),...whys.map(why=>`importWhy${capital(why)}`),...importFailures.map(failure=>`importFail${capital(failure)}`)];
 for(const language of /** @type {const} */ (['en','ar'])) assert.deepEqual(keys.filter(key=>!catalogues[language][key]),[],language);
});

test('a source whose name resolves inside the install\'s own network is refused at the moment of connecting',async()=>{
 for(const address of ['127.0.0.1','10.1.2.3','169.254.169.254','::1']) {
  /** @type {any} */
  const inside=(/** @type {string} */ _host,/** @type {any} */ _options,/** @type {Function} */ done)=>done(null,[{address,family:address.includes(':')?6:4}]);
  await assert.rejects(guardedGet(new URL('https://files.boards.example/1/cards/a/attachments/b/download/x.png'),{headers:{},signal:AbortSignal.timeout(5000)},inside),
   (/** @type {any} */ error)=>error.code==='EREFUSED',address);
 }
});
