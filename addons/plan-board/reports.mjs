// A board's reports (#1393, spec #1365 story 80): what a rule's "make a report" writes, as a Plan card the rule makes at the
// top of a list (store/rule-runs.mjs). Four, as the reading names them: the board's snapshot (each open list and how many
// cards it holds), its cards due soon (within the report's days), a member's cards ("my cards", the rule maker's unless it
// names another), and its overdue cards; each card a line with its list and due date, a link to it when the install's
// address is known. Written in the maker's language and on the clock of the rule's zone. This file reads no database: the
// store passes the board's open lists and cards, each card open, no template, separator or link.

/** @typedef {{id:string,name:string}} List */
/** @typedef {{id:string,number:number|null,name:string,list:string,due:string|null,complete:boolean,members:string[]}} Card */
/** @typedef {{what:string,days?:number,person?:string}} Report */

/** A report's card name's word, by its kind. */
const nameWords=Object.freeze({snapshot:'reportNameSnapshot',dueSoon:'reportNameDueSoon',mine:'reportNameMine',overdue:'reportNameOverdue'});
/** Text said as written in Markdown: none of its marks reads as a link, emphasis or a heading. @param {string} text */
const plain=text=>text.replace(/[\\`*_{}[\]()#+\-.!|<>~]/g,'\\$&');

/**
 * The card a report makes: its name (the report and the day) and its description (what it reports, a line each).
 * @param {{report:Report,lists:List[],cards:Card[],at:Date,zone:string,language:'en'|'ar',words:(name:string,...values:string[])=>string,
 *  link:(card:string)=>string,personName?:string}} asked
 * @returns {{name:string,description:string}}
 */
export function reportOf({report,lists,cards,at,zone,language,words,link,personName}) {
 const locale=language==='ar'?'ar-EG':'en';
 const day=new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeZone:zone}).format(at);
 const moment=(/** @type {string} */ iso)=>new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short',timeZone:zone}).format(new Date(iso));
 const count=(/** @type {number} */ value)=>new Intl.NumberFormat(locale).format(value);
 const listName=new Map(lists.map(list=>[list.id,list.name]));
 const open=cards.filter(card=>listName.has(card.list));
 const named=(/** @type {Card} */ card)=>{ const address=link(card.id); return address?`[${plain(card.name)}](${address})`:`${card.number?`#${card.number} `:''}${plain(card.name)}`; };
 const line=(/** @type {Card} */ card)=>card.due?words('reportCardLine',named(card),plain(listName.get(card.list)??''),moment(card.due)):words('reportCardLineNoDue',named(card),plain(listName.get(card.list)??''));
 const byDue=(/** @type {Card} */ one,/** @type {Card} */ other)=>(one.due??'￿').localeCompare(other.due??'￿')||one.name.localeCompare(other.name);
 const now=at.getTime();
 /** @type {[string,string[]]} */
 const [said,lines]=report.what==='snapshot'
  ? [words('reportSnapshotSaid',count(open.length),count(lists.length)),lists.map(list=>`- ${words('reportListCount',plain(list.name),count(open.filter(card=>card.list===list.id).length))}`)]
  : report.what==='dueSoon'
   ? [words('reportDueSoonSaid',count(report.days??7)),open.filter(card=>!card.complete&&card.due&&new Date(card.due).getTime()>=now&&new Date(card.due).getTime()<=now+(report.days??7)*86_400_000).sort(byDue).map(card=>`- ${line(card)}`)]
   : report.what==='mine'
    ? [words('reportMineSaid',plain(personName??'…')),open.filter(card=>!card.complete&&report.person&&card.members.includes(report.person)).sort(byDue).map(card=>`- ${line(card)}`)]
    : [words('reportOverdueSaid'),open.filter(card=>!card.complete&&card.due&&new Date(card.due).getTime()<now).sort(byDue).map(card=>`- ${line(card)}`)];
 return {name:words(nameWords[/** @type {keyof typeof nameWords} */(report.what)],day),description:[said,'',...lines.length?lines:[words('reportNothing')]].join('\n')};
}
