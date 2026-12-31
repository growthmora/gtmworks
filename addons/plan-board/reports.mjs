// A board's reports (#1393, spec #1365 story 80): what a rule's "make a report" writes, as a Plan card the rule makes at the
// top of a list (store/rule-runs.mjs). Four, as the reading names and describes them: the board's snapshot (each open list
// and how many cards it holds), its cards due within the next 7 days, "my cards" (the cards the rule's maker was added to),
// and its overdue cards; each card a line with its list and due date, a link to it when the install's
// address is known. Written in English (ADR 0070) and on the clock of the rule's zone. This file reads no database: the
// store passes the board's open lists and cards, each card open, no template, separator or link.

import { later } from './dates.mjs';
import { compareNames } from './public/folded.mjs';

/** @typedef {{id:string,name:string}} List */
/** @typedef {{id:string,number:number|null,name:string,list:string,due:string|null,complete:boolean,members:string[]}} Card */
/** @typedef {{what:string,person?:string}} Report */
/** How far ahead "due soon" looks: the next 7 days on the rule's zone's clock, as the reading describes it. */
const soonDays=7;

/** The most a card's description holds (store/cards.mjs): a report says no more, and how many cards it left out. */
const mostSaid=16384;

/** A report's card name's word, by its kind. */
const nameWords=Object.freeze({snapshot:'reportNameSnapshot',dueSoon:'reportNameDueSoon',mine:'reportNameMine',overdue:'reportNameOverdue'});
/** Text said as written in Markdown: none of its marks reads as a link, emphasis or a heading. @param {string} text */
const plain=text=>text.replace(/[\\`*_{}[\]()#+\-.!|<>~]/g,'\\$&');

/**
 * The card a report makes: its name (the report and the day) and its description (what it reports, a line each).
 * @param {{report:Report,lists:List[],cards:Card[],at:Date,zone:string,words:(name:string,...values:string[])=>string,
 *  link:(card:string)=>string,personName?:string}} asked
 * @returns {{name:string,description:string}}
 */
export function reportOf({report,lists,cards,at,zone,words,link,personName}) {
 const locale='en';
 const day=new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeZone:zone}).format(at);
 const moment=(/** @type {string} */ iso)=>new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short',timeZone:zone}).format(new Date(iso));
 const count=(/** @type {number} */ value)=>new Intl.NumberFormat(locale).format(value);
 const counted=(/** @type {number} */ value,/** @type {string} */ name)=>words(value===1?`${name}One`:name,count(value));
 const listName=new Map(lists.map(list=>[list.id,list.name]));
 const open=cards.filter(card=>listName.has(card.list));
 const named=(/** @type {Card} */ card)=>{ const address=link(card.id); return address?`[${plain(card.name)}](${address})`:`${card.number?`#${card.number} `:''}${plain(card.name)}`; };
 const line=(/** @type {Card} */ card)=>card.due?words('reportCardLine',named(card),plain(listName.get(card.list)??''),moment(card.due)):words('reportCardLineNoDue',named(card),plain(listName.get(card.list)??''));
 const byDue=(/** @type {Card} */ one,/** @type {Card} */ other)=>(one.due??'￿').localeCompare(other.due??'￿')||compareNames(one.name,other.name);
 const now=at.getTime(), soon=later(at,soonDays,'days',zone).getTime();
 /** @type {[string,string[]]} */
 const [said,lines]=report.what==='snapshot'
  ? [words('reportSnapshotSaid',counted(open.length,'countOpenCards'),counted(lists.length,'countLists')),lists.map(list=>`- ${words('reportListCount',plain(list.name),count(open.filter(card=>card.list===list.id).length))}`)]
  : report.what==='dueSoon'
   ? [words('reportDueSoonSaid',count(soonDays)),open.filter(card=>!card.complete&&card.due&&new Date(card.due).getTime()>=now&&new Date(card.due).getTime()<=soon).sort(byDue).map(card=>`- ${line(card)}`)]
   : report.what==='mine'
    ? [words('reportMineSaid',plain(personName??'…')),open.filter(card=>!card.complete&&report.person&&card.members.includes(report.person)).sort(byDue).map(card=>`- ${line(card)}`)]
    : [words('reportOverdueSaid'),open.filter(card=>!card.complete&&card.due&&new Date(card.due).getTime()<now).sort(byDue).map(card=>`- ${line(card)}`)];
 const told=lines.length?lines:[words('reportNothing')];
 // Too many cards for one description: the lines that fit, then how many more there are.
 const size=(/** @type {string} */ text)=>[...text].length+1;
 const more=(/** @type {number} */ left)=>left?[counted(left,'reportMore')]:[];
 let kept=0, used=size(said)+size('');
 while(kept<told.length&&used+size(told[kept])+(kept+1<told.length?size(more(told.length-kept-1)[0]):0)<=mostSaid+1) used+=size(told[kept++]);
 return {name:words(nameWords[/** @type {keyof typeof nameWords} */(report.what)],day),description:[said,'',...told.slice(0,kept),...more(told.length-kept)].join('\n')};
}
