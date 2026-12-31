import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { placeInText, quoteOf } from '../addons/plan-board/public/quotes.mjs';
import { platforms, platformsOf } from '../addons/plan-board/public/platforms.mjs';
import { commentsGiven, commentsPlaced, commentsRead, commentsSince, sameComments } from '../addons/plan-board/store/content-comments.mjs';
import { agentRole, visitorPath } from '../addons/plan-board/contract.mjs';
import { contentReasonsStore, reasonsChosen, reasonsGiven } from '../addons/plan-board/store/content-reasons.mjs';
import { wordsOf } from '../addons/plan-board/pages.mjs';

// #5837, #5838, #5839: what a channel's platform, a board's list of reasons and a comment on one part of a piece may be, asked of
// the modules that say it. plan-board-content-comments.spec.ts, plan-board-content-reasons.spec.ts and
// plan-board-content-platforms.spec.ts prove them through the gate and on the page.
const picture='00000000-0000-4000-8000-0000000000a1', video='00000000-0000-4000-8000-0000000000a2';
const refusal=run=>{ try { run(); return null; } catch(error) { return [error.status,error.message,error.detail]; } };

test('words picked from a text read back letter for letter in Arabic, in English, in both and with emoji, and never a half of a letter (#5839)',()=>{
 const text='خصم 20% على كل الدورات 🎉\r\nBook قبل يوم Friday 👩‍👩‍👧 — link in bio';
 for(const words of ['كل الدورات','Friday','Book قبل يوم Friday','🎉\r\nBook','👩‍👩‍👧 — link']) {
  const start=text.indexOf(words), quoted=quoteOf(text,start,start+words.length);
  assert.deepEqual(quoted,{quote:words,start},words);
  assert.equal(text.slice(quoted.start,quoted.start+quoted.quote.length),words);
 }
 // Dragged from its end to its start it is the same words; the spaces around them are not theirs; and half of an emoji brings it whole.
 assert.deepEqual(quoteOf(text,8,4),quoteOf(text,4,8));
 assert.deepEqual(quoteOf('  so  it is ',0,7),{quote:'so  i',start:2});
 assert.equal(quoteOf(' \n ',0,3),null);
 const party=text.indexOf('🎉');
 assert.deepEqual(quoteOf(text,party+1,party+2),{quote:'🎉',start:party});
 // A text field holds each line end as one character, whatever the text has: the same place is found again.
 const field=text.replace(/\r\n/g,'\n');
 for(const words of ['Book','bio']) assert.equal(placeInText(text,field.indexOf(words)),text.indexOf(words),words);
});

const channels=[{name:'Facebook',text:'Buy one, buy two 🎉',attachments:[picture]},{name:'Reel',text:'Watch',attachments:[video]}];
const files=new Map([[picture,{name:'one.png',type:'image/png'}],[video,{name:'reel.mp4',type:'video/mp4'}]]);

test('a comment keeps what it is about, and one on words, a file or a channel the version does not hold is refused by its number (#5839)',()=>{
 const second={channel:'Facebook',note:'This one',quote:'buy',start:9}, point={channel:'Facebook',note:'Too dark',attachment:picture,x:0.123456,y:1}, at={channel:'Reel',note:'Cut here',attachment:video,second:6};
 const placed=commentsPlaced(commentsGiven([second,point,{...at,more:'is dropped'}]),channels,files);
 assert.deepEqual(commentsRead(placed),[{number:1,...second},{number:2,...point,x:0.1235,name:'one.png'},{number:3,...at,name:'reel.mp4'}]);
 // The same words stand twice, and the comment is on the ones chosen: the other place is another comment.
 assert.equal(sameComments([second],[{...second,start:0}]),false);
 assert.ok(sameComments(placed,placed.map(one=>Object.fromEntries(Object.entries(one).reverse()))));
 for(const wrong of [{...second,start:8},{...second,quote:'Buy'},{...second,channel:'Reel'},{...second,channel:'Gone'},{...point,attachment:video},{...at,channel:'Facebook'},{...at,attachment:picture,channel:'Facebook'},
  {channel:'Reel',note:'x',attachment:video,x:0,y:0},{channel:'Facebook',note:'x',quote:'\uD83C',start:17}]) {
  const refused=refusal(()=>commentsPlaced(commentsGiven([point,wrong]),channels,files));
  assert.equal(refused?.[0],400,JSON.stringify(wrong));
  if(refused?.[1]!=='contentCommentInvalid') assert.deepEqual(refused,[400,'contentCommentGone',{number:2}]);
 }
 for(const wrong of [{...second,note:' '},{...second,note:5},{...second,start:-1},{...second,start:'9'},{...second,quote:' '},{...second,attachment:picture},{...point,x:1.01},{...point,y:undefined},{...at,second:1.5},{...at,x:0},{channel:'Facebook',note:'x'},null])
  assert.deepEqual(refusal(()=>commentsGiven([wrong])),[400,'contentCommentInvalid',undefined],JSON.stringify(wrong));
 assert.deepEqual(refusal(()=>commentsGiven(Array(51).fill(second)))?.slice(0,2),[400,'contentCommentsTooMany']);
 assert.equal(commentsGiven(Array(50).fill({...second,note:'🙂'.repeat(4000)})).length,50);
 assert.deepEqual(refusal(()=>commentsGiven([second,{...second,note:'x'.repeat(4001)}])),[400,'contentCommentTooLong',{number:2}]);
});

test('beside a newer version, each comment of the one before says whether its words or its file are still there (#5839)',()=>{
 const before=[{channel:'Facebook',note:'a',quote:'buy two',start:9},{channel:'Facebook',note:'b',quote:'Buy one',start:0},{channel:'Facebook',note:'c',attachment:picture,x:0,y:0},{channel:'Old',note:'d',quote:'Watch',start:0},{channel:'Reel',note:'e',attachment:video,second:1}];
 const now=[{name:'Facebook',text:'Take one, buy two',attachments:[picture]},{name:'Reel',text:'Buy one. Watch',attachments:[]}];
 assert.deepEqual(commentsSince(before,now).map(one=>[one.number,one.still]),[[1,true],[2,false],[3,true],[4,true],[5,false]]);
 // Each says the platform its channel had in the version it was written on.
 assert.deepEqual(commentsSince(before.slice(3),now,[{name:'Old',platform:'threads',text:'',attachments:[]}]).map(one=>one.platform),['threads',undefined]);
 assert.deepEqual(commentsSince(null,now),[]);
});

test('each platform has a name and a logo of the Add-on\'s own that asks nobody for anything, and a card\'s are each once in their order (#5837)',()=>{
 const t=wordsOf();
 assert.deepEqual(Object.values(platforms).map(word=>t(word)),['Facebook','Instagram','TikTok','YouTube','LinkedIn','X','Threads','WhatsApp','Telegram','Snapchat','Email','Website','Other']);
 for(const key of Object.keys(platforms)) {
  const logo=readFileSync(new URL(`../addons/plan-board/public/platforms/${key}.svg`,import.meta.url),'utf8');
  assert.match(logo,/^<svg [^>]*viewBox=/,key);
  assert.doesNotMatch(logo.replace('http://www.w3.org/2000/svg',''),/https?:|<script|href|url\(/,key);
  assert.ok(visitorPath.test(`/platforms/${key}.svg`),key);
 }
 assert.deepEqual(platformsOf([{platform:'x'},{platform:'facebook'},{},{platform:'facebook'},{platform:null}]),['x','facebook']);
});

const board='00000000-0000-4000-8000-00000000000a', admin='00000000-0000-4000-8000-000000000001', reviewer='00000000-0000-4000-8000-000000000002', other='00000000-0000-4000-8000-000000000003', company='00000000-0000-4000-8000-000000000009';
/** The reasons' store on a scripted connection: a board with a role for each person, `kept` as its list, and one transaction at a time as its lock makes them. */
function reasonsOn(kept=null,closed=false) {
 const at={kept,writes:0};
 const db={words:wordsOf,took:()=>{},query:async(text,values)=>{
  if(text.startsWith('update plan_board.boards set content_reasons')) { at.kept=JSON.parse(values[1]); at.writes++; return []; }
  if(text.startsWith('select content_reasons')) return [{kept:at.kept}];
  if(text.includes('from plan_board.content_reviewers r')) return [{id:reviewer,name:'Reviewer'}];
  if(text.includes('from plan_board.boards b where b.id=$1 and b.company_id=$2')) return [{id:board}];
  if(text.includes('b.template_category as "templateCategory"')) return [{id:board,name:'Board',visibility:'private',closedAt:closed?new Date(0):null,madeAt:new Date(0),madeBy:admin}];
  if(text.includes('from plan_board.members')) return [{role:{[admin]:'admin',[reviewer]:'member',[other]:'member'}[values[1]]??'observer',manages:false}];
  return [{ok:true}];
 }};
 return {at,db,store:contentReasonsStore({inCompany:(_by,run)=>run(db)})};
}
const by=(person,more={})=>({person,company,role:'contributor',...more});
const said=list=>list.reasons.map(one=>one.words);
const refused=promise=>promise.then(()=>null,error=>[error.status,error.message,error.detail?.reasons?.map(one=>one.words)]);

test('a board starts with the ready-made reasons, its Admin and its reviewer change them one by one, and nobody else does (#5838)',async()=>{
 const {at,store}=reasonsOn(), first=['Wording','Tone','Facts are wrong','Length','Picture','Video','Not our brand'];
 assert.deepEqual(said(await store.contentReasons(by(reviewer),board)),first);
 // Moved alone, a ready-made reason still says its own word: none is written down until it is renamed.
 assert.deepEqual(said(await store.changeContentReason(by(admin),board,{reason:'brand',before:'wording'})),['Not our brand',...first.slice(0,6)]);
 assert.ok(at.kept.every(one=>one.words===undefined));
 await store.changeContentReason(by(reviewer),board,{reason:'brand',before:null});
 assert.deepEqual(said(await store.changeContentReason(by(reviewer),board,{reason:'tone',words:'  Voice\n of  ours ',was:'Tone'})),['Wording','Voice of ours',...first.slice(2)]);
 const added=await store.addContentReason(by(admin),board,{words:'السعر wrong'});
 assert.equal(said(added).at(-1),'السعر wrong');
 assert.deepEqual(said(await store.removeContentReason(by(admin),board,{reason:'facts',was:'Facts are wrong'})),['Wording','Voice of ours','Length','Picture','Video','Not our brand','السعر wrong']);
 // Every one removed: an empty list is a list, not the ready-made one again.
 let left=await store.contentReasons(by(admin),board);
 for(const one of left.reasons) left=await store.removeContentReason(by(admin),board,{reason:one.id,was:one.words});
 assert.deepEqual([left,at.kept],[{reasons:[]},[]]);

 const writes=at.writes;
 for(const who of [by(other),by('00000000-0000-4000-8000-000000000004'),by(reviewer,{agent:other}),by(admin,{rule:other}),by(admin,{role:agentRole}),by(null)])
  for(const act of [()=>store.contentReasons(who,board),()=>store.addContentReason(who,board,{words:'Mine'}),()=>store.changeContentReason(who,board,{reason:'tone',words:'Mine',was:'Tone'}),()=>store.removeContentReason(who,board,{reason:'tone',was:'Tone'})])
   assert.ok([403,404].includes((await refused(act()))?.[0]),JSON.stringify(who));
 assert.equal(at.writes,writes);
 assert.deepEqual((await refused(reasonsOn(null,true).store.addContentReason(by(admin),board,{words:'Late'})))?.slice(0,2),[409,'boardClosed']);
});

test('a reason is at most 60 characters, a board has at most 30, and two alike are refused (#5838)',async()=>{
 const {store,at}=reasonsOn();
 for(const words of ['','  ','x'.repeat(61),5,'a\0b','\uD83C']) assert.deepEqual(await refused(store.addContentReason(by(admin),board,{words})),[400,'contentReasonWords',undefined],String(words));
 assert.equal((await refused(store.addContentReason(by(admin),board,{words:'TONE'})))?.[1],'contentReasonTwice');
 assert.equal((await refused(store.changeContentReason(by(admin),board,{reason:'tone',words:'picture',was:'Tone'})))?.[1],'contentReasonTwice');
 // A reason may change its own case, which is no second one.
 assert.ok(said(await store.changeContentReason(by(admin),board,{reason:'tone',words:'TONE',was:'Tone'})).includes('TONE'));
 for(let n=8;n<=30;n++) await store.addContentReason(by(admin),board,{words:n===8?'🙂'.repeat(60):`Reason ${n}`});
 assert.equal(at.kept.length,30);
 assert.equal((await refused(store.addContentReason(by(admin),board,{words:'One more'})))?.[1],'contentReasonsMany');
});

test('of two people changing the list at once, both are kept, or the second is told what the list says now (#5838)',async()=>{
 const {store}=reasonsOn();
 await store.addContentReason(by(admin),board,{words:'From the admin'});
 const both=said(await store.addContentReason(by(reviewer),board,{words:'From the reviewer'}));
 assert.deepEqual(both.slice(-2),['From the admin','From the reviewer']);
 await store.changeContentReason(by(admin),board,{reason:'tone',words:'Voice',was:'Tone'});
 const late=await refused(store.changeContentReason(by(reviewer),board,{reason:'tone',words:'Style',was:'Tone'}));
 assert.deepEqual(late.slice(0,2),[409,'contentReasonsChanged']);
 assert.ok(late[2].includes('Voice')&&!late[2].includes('Style'));
 // One renamed meanwhile is not taken off by someone who read its old words; one taken off already changes nothing more.
 assert.equal((await refused(store.removeContentReason(by(reviewer),board,{reason:'tone',was:'Tone'})))?.[1],'contentReasonsChanged');
 await store.removeContentReason(by(reviewer),board,{reason:'tone',was:'Voice'});
 assert.ok(!said(await store.removeContentReason(by(admin),board,{reason:'tone',was:'Voice'})).includes('Voice'));
 assert.equal((await refused(store.changeContentReason(by(admin),board,{reason:'tone',words:'Style',was:'Voice'})))?.[1],'contentReasonsChanged');
 assert.equal((await refused(store.changeContentReason(by(admin),board,{reason:'video',before:'tone'})))?.[1],'contentReasonsChanged');
});

test('an answer\'s reasons are the ones on the list as the reviewer read them, in the list\'s order, and an older page\'s ids still work (#5838)',async()=>{
 const {db}=reasonsOn([{id:'video'},{id:'tone',words:'Voice'},{id:other,words:'السعر'}]);
 const chosen=async given=>{ try { return (await reasonsChosen(db,board,reasonsGiven(given))).map(one=>one.words); } catch(error) { return [error.message,error.detail?.reasons?.map(one=>one.words)]; } };
 assert.deepEqual(await chosen([{id:other,words:'السعر'},{id:'video',words:'Video'}]),['Video','السعر']);
 assert.deepEqual(await chosen(['tone']),['Voice']);
 assert.deepEqual(await chosen(undefined),[]);
 for(const gone of [[{id:'tone',words:'Tone'}],['wording'],[{id:'video',words:'Video'},{id:'facts',words:'Facts are wrong'}]]) assert.deepEqual(await chosen(gone),['contentReasonsChanged',['Video','Voice','السعر']],JSON.stringify(gone));
 for(const wrong of ['tone',['other'],[5],[null],[{id:'tone'}],['tone','tone'],Array(31).fill('tone')]) assert.deepEqual(await chosen(wrong),['contentAnswerInvalid',undefined],JSON.stringify(wrong));
});
