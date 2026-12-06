import { Refused } from './refused.mjs';

// What a person types in the Plan board's search (#1390, spec #1365 story 76), read into terms. A word with no operator
// is looked for in a card's name, description, checklist items and comments, and in a board's name; a phrase in quotes
// is one word. Each operator narrows the cards found, and `-` before a term finds the cards that do not match it:
// - `@name` (or `member:name`) a member of the card by name, `@me` the person searching;
// - `#label` (or `label:name`) a label by its name or its colour (`#green`, `#green_bold`);
// - `board:` a board's id, or a word in its name; `list:`, `name:`, `description:`, `checklist:`, `comment:` a word in that part of the card;
// - `has:` attachments, description, cover, members, stickers, checklists or comments;
// - `due:` day, week, month (due within it from now), overdue, complete, incomplete, or a number of days;
// - `created:` and `edited:` day, week, month or a number of days back from now;
// - `is:` open (the default), archived, complete, incomplete, or starred (on a board the person starred);
// - `sort:` created, edited (the default) or due.
// A term not understood (`due:tomorrow`, `has:` alone) is kept to tell the person, and finds nothing of itself.
// This file is read by the store (store/search.mjs); tests/plan-board-search.test.mjs reads it too.

/** The operators written `name:value`, and what each takes: a word of its own, or one of its choices. */
const operators=Object.freeze({
 member:'word',label:'word',board:'word',list:'word',name:'word',description:'word',checklist:'word',comment:'word',
 has:Object.freeze(['attachments','description','cover','members','stickers','checklists','comments']),
 due:Object.freeze(['day','week','month','overdue','complete','incomplete']),
 created:Object.freeze(['day','week','month']),
 edited:Object.freeze(['day','week','month']),
 is:Object.freeze(['open','archived','complete','incomplete','starred']),
 sort:Object.freeze(['created','edited','due']),
});
/** The longest search read, and the most terms. */
const longestSearch=500, mostTerms=20;
/** The most days a number of days reaches back or ahead. */
const mostDays=3650;

/**
 * @typedef {{op:'text'|'member'|'label'|keyof typeof operators,value:string,not:boolean}} Term a word, or an operator and
 * its value; `not` when it was written with `-`. A number of days is its digits as text.
 * @typedef {{terms:Term[],sort:'created'|'edited'|'due',unknown:string[]}} Search
 */
const token=/(-?)(?:([a-z]+):|([@#]))?(?:"([^"]*)"?|([^\s"]+))?/giu;

/** A search as typed, read into its terms, its sort and what was not understood. @param {unknown} typed @returns {Search} */
export function searchOf(typed) {
 const text=typeof typed==='string'?typed.trim():'';
 if([...text].length>longestSearch) throw new Refused(400,'searchTooLong');
 /** @type {Search} */
 const search={terms:[],sort:'edited',unknown:[]};
 for(const [whole,minus,named,mark,quoted,bare] of text.matchAll(token)) {
  if(!whole) continue;
  const value=(quoted??bare??'').replace(/\s+/g,' ').trim();
  const not=minus==='-';
  const op=named?.toLowerCase();
  if(mark) {
   if(value) search.terms.push({op:mark==='@'?'member':'label',value:mark==='#'?value.toLowerCase():value,not}); else search.unknown.push(whole);
   continue;
  }
  if(op&&Object.hasOwn(operators,op)) {
   const takes=operators[/** @type {keyof typeof operators} */(op)];
   const choice=value.toLowerCase();
   const days=['due','created','edited'].includes(op)&&/^\d{1,4}$/.test(choice)&&Number(choice)<=mostDays;
   if(takes==='word'?!value:!(takes.includes(choice)||days)) { search.unknown.push(whole); continue; }
   if(op==='sort') { search.sort=/** @type {Search['sort']} */(choice); continue; }
   if(op==='label') { search.terms.push({op:'label',value:value.toLowerCase(),not}); continue; }
   search.terms.push({op:/** @type {Term['op']} */(op),value:takes==='word'?value:String(days?Number(choice):choice),not});
   continue;
  }
  // A word, or `name:value` of no operator, which is a word as typed.
  const word=(op?`${named}:`:'')+value;
  if(word) search.terms.push({op:'text',value:word,not});
 }
 if(search.terms.length>mostTerms) throw new Refused(400,'searchTooLong');
 return search;
}
