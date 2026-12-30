import assert from 'node:assert/strict';
import test from 'node:test';
import { filterChoices, filterCount, filterOf, filterOn, filterValue, noFilter, shownBy } from '../addons/plan-board/public/card-filter.mjs';
import { folded, foundAt, holds } from '../addons/plan-board/public/folded.mjs';
import { holdsWords } from '../lib/arabic-search.mjs';

// #1390: the board's filter, as the page reads it from the board's address and applies it to each Plan card, and text
// folded as the filter and search compare it.

const me='20000000-0000-0000-0000-000000000003', other='20000000-0000-0000-0000-000000000002';
const red='a0000000-0000-0000-0000-000000000001', blue='a0000000-0000-0000-0000-000000000002';
const now=Date.parse('2026-12-06T12:00:00Z'), hours=(/** @type {number} */ n)=>new Date(now+n*3600000).toISOString();
const cards=[
 {id:'late',name:'Late carousel',members:[me],labels:[red],due:hours(-5),complete:false,touched:hours(-1)},
 {id:'done',name:'Done teaser',members:[other],labels:[red,blue],due:hours(-5),complete:true,touched:hours(-24*10)},
 {id:'soon',name:'خطة إعلان الأسبوع',description:'Story for the week',members:[me,other],labels:[],due:hours(3),complete:false,touched:hours(-24*20)},
 {id:'week',name:'Week webinar',members:[],labels:[blue],due:hours(24*5),complete:false,touched:hours(-24*40)},
 {id:'month',name:'Month newsletter',members:[],labels:[],due:hours(24*20),complete:false,touched:hours(-24*3)},
 {id:'none',name:'Someday podcast',members:[],labels:[],due:null,complete:false,touched:hours(-2)},
];
const names=/** @type {Record<string,string>} */({[red]:'Urgent',[blue]:'Video',[me]:'Mona Reviewer',[other]:'Karim Manager'});
const context={me,now,labelName:(/** @type {string} */ id)=>names[id]??'',personName:(/** @type {string} */ id)=>names[id]??''};
const shown=(/** @type {string} */ value)=>cards.filter(card=>shownBy(card,filterOf(value),context)).map(card=>card.id);

test('text is folded: case, Latin accents and Arabic marks, tatweel and the hamza on an alef do not count (#1390)',()=>{
 assert.equal(folded('Café ÉTÉ'),'cafe ete');
 assert.equal(folded('إعلانُ الأسبوعِ'),folded('اعلان الاسبوع'));
 assert.equal(folded('آخر مـــوعد'),'اخر موعد');
 assert.equal(folded(null),'');
 // The same letters the rest of gtmworks reads as one: alef maqsura and ya, teh marbuta and ha (lib/arabic-search.mjs).
 assert.equal(folded('حملة على ٱلعيد'),'حمله علي العيد');
 assert.ok(holds('Ahmed أحمد على',' احمد علي '));
 assert.ok(holds('أحمد',''),'nothing typed hides nothing');
 assert.ok(!holds(null,'احمد'));
 // With its article or without, several words in any order, the digits of either keyboard, and Abd apart or joined.
 for(const [text,typed] of [['خطة حملة رمضان','الحملة'],['خطة حملة رمضان','رمضان حملة'],['حملة 2026','٢٠٢٦'],['شيء جديد','شي'],['أحمد عبدالله','احمد عبد الله'],['أحمد عبد الله','عبدالله']]) {
  assert.ok(holds(text,typed),`«${typed}» in «${text}»`);
  assert.ok(holdsWords(text,typed),`«${typed}» in «${text}», elsewhere in gtmworks`);
 }
 assert.ok(!holds('حملة رمضان','حملة العيد'));
 // The words found are marked as they were written, with the marks over their last letter.
 assert.deepEqual(foundAt('مُــهمّة إعلانات','مهمه'),[0,8]);
 assert.deepEqual(foundAt('خطة الإعلانات','الاعلانات'),[6,13]);
 assert.equal(foundAt('خطة','عيد'),null);
});

test('no filter shows every card; each option of the reading narrows them (#1390)',()=>{
 assert.deepEqual(filterChoices,{complete:['yes','no'],due:['none','overdue','day','week','month'],active:['week','twoWeeks','fourWeeks','stale']});
 assert.deepEqual(shown(''),cards.map(card=>card.id));
 assert.equal(filterOn(noFilter()),false);
 for(const [value,expected] of /** @type {Array<[string,string[]]>} */([
  ['member:none',['week','month','none']],
  ['member:me',['late','soon']],
  [`member:${other}`,['done','soon']],
  ['complete:yes',['done']],
  ['complete:no',['late','soon','week','month','none']],
  ['due:none',['none']],
  ['due:overdue',['late']],
  ['due:day',['soon']],
  ['due:week',['soon','week']],
  ['due:month',['soon','week','month']],
  ['label:none',['soon','month','none']],
  [`label:${red}`,['late','done']],
  ['active:week',['late','month','none']],
  ['active:twoWeeks',['late','done','month','none']],
  ['active:fourWeeks',['late','done','soon','month','none']],
  ['active:stale',['week']],
 ])) assert.deepEqual(shown(value),expected,value);
});

test('each part narrows; Any match takes any chosen label and member, Exact match all of them; the keyword narrows (#1390)',()=>{
 // Parts narrow one another, whatever the mode; options of one part are any of them.
 assert.deepEqual(shown(`member:me,label:${red}`),['late']);
 assert.deepEqual(shown('member:me,due:overdue'),['late']);
 assert.deepEqual(shown('due:overdue,due:day'),['late','soon']);
 assert.deepEqual(shown('complete:yes,complete:no'),cards.map(card=>card.id));
 // Labels and members: any of them, or all of them in Exact match.
 assert.deepEqual(shown(`label:${red},label:${blue}`),['late','done','week']);
 assert.deepEqual(shown(`label:${red},label:${blue},match:exact`),['done']);
 assert.deepEqual(shown(`member:me,member:${other}`),['late','done','soon']);
 assert.deepEqual(shown(`member:me,member:${other},match:exact`),['soon']);
 assert.deepEqual(shown('member:none,label:none'),['month','none']);
 // The keyword finds a card's name, description, label names and member names, folded, in English and Arabic.
 assert.deepEqual(shown('keyword:WEEK'),['soon','week']);
 assert.deepEqual(shown('keyword:urgent'),['late','done']);
 assert.deepEqual(shown('keyword:karim'),['done','soon']);
 assert.deepEqual(shown(`keyword:${encodeURIComponent('اعلان')}`),['soon']);
 assert.deepEqual(shown(`keyword:${encodeURIComponent('الأسبوع')},member:none`),[]);
 assert.deepEqual(shown('keyword:week,member:none'),['week']);
});

test('the filter goes to the address and back; what is not understood is left out (#1390)',()=>{
 const filter={...noFilter(),keyword:'50%, off',members:['me','none'],labels:[red],complete:['no'],due:['overdue'],active:['stale'],exact:true};
 const value=filterValue(filter);
 assert.equal(value,`keyword:50%25%2C%20off,member:me,member:none,label:${red},complete:no,due:overdue,active:stale,match:exact`);
 assert.deepEqual(filterOf(value),filter);
 assert.equal(filterCount(filter),7);
 assert.equal(filterValue(noFilter()),'');
 assert.equal(filterValue({...noFilter(),exact:true}),'');
 assert.deepEqual(filterOf('due:tomorrow,member:someone,label:,colour:red,keyword:%E0%A4%A,:x,match:any,member:me,member:me'),{...noFilter(),members:['me']});
 // Collapse lists is kept in the address with the filter, and by itself it is no filter on (#1866).
 assert.equal(filterValue({...noFilter(),collapse:true}),'collapse:yes');
 assert.deepEqual(filterOf('collapse:yes'),{...noFilter(),collapse:true});
 assert.deepEqual(filterOf('collapse:no'),noFilter());
 assert.equal(filterOn({...noFilter(),collapse:true}),false);
 assert.equal(filterCount({...noFilter(),collapse:true}),0);
 assert.equal(filterValue({...noFilter(),members:['me'],collapse:true}),'member:me,collapse:yes');
});

test('a long keyword is cut at 200 characters, never in the middle of one (#1878)',()=>{
 const keyword=filterOf(`keyword:${encodeURIComponent('a'+'😀'.repeat(300))}`).keyword;
 assert.equal([...keyword].length,200);
 assert.ok(keyword.isWellFormed());
});

test('the keyword finds a card by its number, with or without #, that number and no other, and by its list\'s name in either language (#5556)',()=>{
 const cards=[{id:'1',name:'Launch',number:1,list:'Ideas'},{id:'12',name:'Reel',number:12,list:'جاهز للنشر'},{id:'112',name:'Story about 12 lessons',number:112,list:'Ready to post'}];
 const shown=(/** @type {string} */ keyword)=>cards.filter(card=>shownBy(card,{...noFilter(),keyword},{listName:card.list})).map(card=>card.id);
 assert.deepEqual(shown('#12'),['12']);
 assert.deepEqual(shown('#1'),['1']);
 // A number is the start of a word of a title too, so the last card's text is found; card 12 is not, by its number.
 assert.deepEqual(shown('1'),['1','112']);
 assert.deepEqual(shown('12'),['12','112']);
 // Written in the digits of the other keyboard.
 assert.deepEqual(shown('#١٢'),['12']);
 assert.deepEqual(shown('ready to'),['112']);
 assert.deepEqual(shown('للنشر'),['12']);
 assert.deepEqual(shown('ideas'),['1']);
 // A card not saved yet has no number.
 assert.equal(shownBy({id:'new',name:'New',number:null},{...noFilter(),keyword:'#12'},{}),false);
});
