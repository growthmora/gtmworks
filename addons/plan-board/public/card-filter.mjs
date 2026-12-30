import { folded, holds } from './folded.mjs';

// The board's filter (#1390, spec #1365 story 75): which of a board's Plan cards are shown while it is on. Its choices
// are a keyword; members (no members, the person's own cards, each member); complete or not; due dates (no dates,
// overdue, due in the next day, week or month); labels (no labels, each label); and activity (active in the last week,
// two weeks or four weeks, or without activity in the last four weeks). Each part with options chosen narrows the cards:
// a card is shown when it matches one of that part's options. The match mode is about labels and members, as the reading
// says it: with Any match ("Matches any label and any member") a card matches when it has any chosen label or member;
// with Exact match ("Matches all labels and all members") only when it has every one. The keyword narrows too: a card
// shown holds it in its name, its description, a label's name, a member's name or the name of the list it is in, or is
// numbered so (`12` or `#12`, that number and no other, #5556). The filter is kept in the board's address
// (`?filter=…`), so it holds when the board is read again, as a card opens and closes, and in every view of the board.
// This file imports only folded.mjs: the page reads it, and tests/plan-board-filter.test.mjs.

/** The choices of each part of the filter but the keyword, members and labels, whose choices are the board's. */
export const filterChoices=Object.freeze({
 complete:Object.freeze(['yes','no']),
 due:Object.freeze(['none','overdue','day','week','month']),
 active:Object.freeze(['week','twoWeeks','fourWeeks','stale']),
});
/** The longest keyword kept. */
const longestKeyword=200;
const day=24*60*60*1000;
/** How far back each Activity choice reaches, in days. */
const activeDays=/** @type {Record<string,number>} */({week:7,twoWeeks:14,fourWeeks:28,stale:28});

/**
 * @typedef {{keyword:string,members:string[],complete:string[],due:string[],labels:string[],active:string[],exact:boolean,collapse:boolean}} Filter
 * `members` holds people's ids, `none` and `me`; `labels` labels' ids and `none`; `collapse` draws the lists with no
 * matching card collapsed while the filter is on (#1866).
 */
/** The filter that shows every card. @returns {Filter} */
export const noFilter=()=>({keyword:'',members:[],complete:[],due:[],labels:[],active:[],exact:false,collapse:false});
/** Whether a filter is on: any keyword or option chosen. @param {Filter} filter */
export const filterOn=filter=>Boolean(filter.keyword)||['members','complete','due','labels','active'].some(part=>/** @type {string[]} */(filter[/** @type {'members'} */(part)]).length>0);
/** How many options are chosen, the keyword one of them. @param {Filter} filter */
export const filterCount=filter=>(filter.keyword?1:0)+filter.members.length+filter.complete.length+filter.due.length+filter.labels.length+filter.active.length;

const idPattern=/^[0-9a-f-]{36}$/i;
/**
 * The filter an address holds, from its `filter` value: its options, comma-separated, each `part:value`, the keyword's
 * value written as a URI component; an option not understood is left out. @param {string|null|undefined} value @returns {Filter}
 */
export function filterOf(value) {
 const filter=noFilter();
 for(const option of String(value??'').split(',')) {
  const at=option.indexOf(':');
  if(at<1) continue;
  const part=option.slice(0,at), one=option.slice(at+1);
  if(part==='keyword') { try { filter.keyword=decodeURIComponent(one).replace(/\s+/g,' ').trim();
   // Cut by code point, so a character outside the BMP is never split in half (#1878).
   filter.keyword=[...filter.keyword].slice(0,longestKeyword).join(''); } catch { /* a keyword not written as a URI component is left out */ } }
  else if(part==='match') filter.exact=one==='exact';
  else if(part==='collapse') filter.collapse=one==='yes';
  else if(part==='member'&&(one==='none'||one==='me'||idPattern.test(one))) add(filter.members,one.toLowerCase());
  else if(part==='label'&&(one==='none'||idPattern.test(one))) add(filter.labels,one.toLowerCase());
  else if(Object.hasOwn(filterChoices,part)&&filterChoices[/** @type {keyof typeof filterChoices} */(part)].includes(one)) add(filter[/** @type {keyof typeof filterChoices} */(part)],one);
 }
 return filter;
}
/** @param {string[]} into @param {string} one */
const add=(into,one)=>{ if(!into.includes(one)) into.push(one); };
/** A filter written as an address's `filter` value, '' when it is off and nothing would be collapsed. @param {Filter} filter */
export function filterValue(filter) {
 if(!filterOn(filter)&&!filter.collapse) return '';
 return [filter.keyword?`keyword:${encodeURIComponent(filter.keyword)}`:'',...filter.members.map(one=>`member:${one}`),...filter.labels.map(one=>`label:${one}`),
  ...filter.complete.map(one=>`complete:${one}`),...filter.due.map(one=>`due:${one}`),...filter.active.map(one=>`active:${one}`),filter.exact?'match:exact':'',filter.collapse?'collapse:yes':''].filter(Boolean).join(',');
}

/**
 * @typedef {{id:string,name?:string|null,description?:string|null,members?:string[],labels?:string[],number?:number|null,complete?:boolean,due?:string|null,touched?:string|null}} FilteredCard
 * @typedef {{me?:string|null,now?:number,labelName?:(id:string)=>string,personName?:(id:string)=>string,listName?:string}} FilterContext
 */
/**
 * Whether a Plan card is shown under a filter. @param {FilteredCard} card @param {Filter} filter
 * @param {FilterContext} [context] the person (`me`), the time it is now, the names of the board's labels and people, and the name of the card's list
 */
export function shownBy(card,filter,{me=null,now=Date.now(),labelName=()=>'',personName=()=>'',listName=''}={}) {
 if(!filterOn(filter)) return true;
 const members=card.members??[], labels=card.labels??[];
 if(filter.keyword) {
  const number=/^#?([0-9]+)$/.exec(folded(filter.keyword).trim())?.[1];
  if(!(number&&card.number&&Number(number)===card.number)&&!holds([card.name,listName,card.description,...labels.map(labelName),...members.map(personName)].join('\n'),filter.keyword)) return false;
 }
 const due=card.due?Date.parse(card.due):null, touched=card.touched?Date.parse(card.touched):null;
 const inMonth=new Date(now); inMonth.setMonth(inMonth.getMonth()+1);
 /** @type {Record<string,()=>boolean>} */
 const dueTests={none:()=>due===null,overdue:()=>due!==null&&due<now&&!card.complete,day:()=>due!==null&&due>=now&&due<now+day,
  week:()=>due!==null&&due>=now&&due<now+7*day,month:()=>due!==null&&due>=now&&due<inMonth.getTime()};
 /** Whether a part matches: none of its options chosen, one of them (all of them for members and labels in Exact match). @param {boolean[]} tests @param {boolean} [all] */
 const part=(tests,all=false)=>!tests.length||(all?tests.every(Boolean):tests.some(Boolean));
 return part(filter.members.map(one=>one==='none'?members.length===0:members.includes(one==='me'?me??'':one)),filter.exact)
  &&part(filter.labels.map(one=>one==='none'?labels.length===0:labels.includes(one)),filter.exact)
  &&part(filter.complete.map(one=>Boolean(card.complete)===(one==='yes')))
  &&part(filter.due.map(one=>dueTests[one]()))
  &&part(filter.active.map(one=>touched!==null&&(one==='stale'?touched<now-activeDays[one]*day:touched>=now-activeDays[one]*day)));
}
