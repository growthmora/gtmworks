// A board's export (#1382, spec #1365 story 20, Print and export): the board as JSON, with its lists, Plan cards, labels,
// checklists and activity, and as CSV, a row for each Plan card, in the person's language. Both are made from the board's
// read (store/boards.mjs contents) as the person who asks reads it, so an export holds nothing they could not see.

/** The columns of a board's CSV export, each by its words in the catalogues. */
export const csvColumns=Object.freeze(['csvCard','csvNumber','csvName','csvLink','csvDescription','csvList','csvLabels','csvMembers',
 'csvStart','csvDue','csvComplete','csvArchived','csvChecklistDone','csvChecklistTotal','csvAttachments','csvComments','csvVotes']);

/**
 * One cell as CSV writes it: quoted when it holds a comma, a quote or a line break. A cell a spreadsheet would read as a
 * formula (it starts with =, +, -, @, a tab or a carriage return) is written with a ' before it, so opening the export
 * runs nothing someone typed into a card. @param {unknown} value
 */
export function csvCell(value) {
 let text=value===null||value===undefined?'':String(value);
 if(/^[=+\-@\t\r]/.test(text)) text=`'${text}`;
 return /[",\r\n]/.test(text)?`"${text.replace(/"/g,'""')}"`:text;
}

/**
 * A board's Plan cards as CSV (story 20): its open cards in their lists' order, then its archived ones and those of its archived lists, a row each. Each
 * row names the card, its link at the install's address, its list, labels and members by name, its dates and whether
 * it is complete or archived, and its checklist items done and in all, attachments, comments and votes. It starts with a byte
 * order mark, so a spreadsheet reads Arabic right.
 * @param {any} read the board's read (store/boards.mjs contents) @param {{words:(name:string)=>string,link:(card:string)=>string,comments?:Map<string,number>}} options
 */
export function boardCsv(read,options) {
 return csvText([csvColumns.map(name=>options.words(name)),...boardRows(read,options)]);
}
/**
 * Every board of a Company an Administrator reads as one CSV (#2458): a board's export's columns (boardCsv) after the
 * board's own name, each board's rows in turn. @param {Array<{read:any,comments?:Map<string,number>}>} boards
 * @param {{words:(name:string)=>string,link:(card:string)=>string}} options
 */
export function workspaceCsv(boards,{words,link}) {
 return csvText([[words('csvBoard'),...csvColumns.map(name=>words(name))],
  ...boards.flatMap(({read,comments})=>boardRows(read,{words,link,comments}).map(cells=>[read.name??'',...cells]))]);
}
/** Rows as CSV, with a byte order mark so a spreadsheet reads Arabic right. @param {unknown[][]} rows */
const csvText=rows=>`\ufeff${rows.map(cells=>cells.map(csvCell).join(',')).join('\r\n')}\r\n`;
/**
 * A board's Plan cards as rows of its CSV, without the columns' row. @param {any} read
 * @param {{words:(name:string)=>string,link:(card:string)=>string,comments?:Map<string,number>}} options
 */
function boardRows(read,{words,link,comments=new Map()}) {
 const labels=new Map((read.labels??[]).map((/** @type {any} */ label)=>[label.id,label.name||label.colour]));
 // A Guest's read names those on its cards who are not the board's members apart (`named`, #4452).
 const people=new Map([...(read.people??[]),...(read.named??[])].map((/** @type {any} */ person)=>[person.id,person.name]));
 const lists=new Map([...(read.lists??[]),...(read.archivedLists??[])].map(list=>[list.id,list.name]));
 const yes=words('csvYes'), no=words('csvNo');
 // With Hide votes on (#2825) a card read by someone who has not voted on it holds no voters: its count is withheld, not none.
 const votesOf=(/** @type {any} */ card)=>read.settings?.votesHidden&&!card.voters?.length?'':(card.voters??[]).length;
 const row=(/** @type {any} */ card,/** @type {boolean} */ archived)=>{
  const items=(card.checklists??[]).flatMap((/** @type {any} */ checklist)=>checklist.items??[]);
  return [card.id,card.number,card.name??'',link(card.id),card.description??'',lists.get(card.list)??'',
   (card.labels??[]).map((/** @type {string} */ id)=>labels.get(id)??'').filter(Boolean).join(', '),(card.members??[]).map((/** @type {string} */ id)=>people.get(id)??'').filter(Boolean).join(', '),
   card.start??'',card.due??'',card.complete?yes:no,archived?yes:no,items.filter((/** @type {any} */ item)=>item.checked).length,items.length,(card.attachments??[]).length,comments.get(card.id)??0,votesOf(card)];
 };
 return [...(read.lists??[]).flatMap((/** @type {any} */ list)=>list.cards.map((/** @type {any} */ card)=>row(card,false))),...(read.archivedCards??[]).map((/** @type {any} */ card)=>row(card,true)),
  ...(read.archivedLists??[]).flatMap((/** @type {any} */ list)=>(list.cards??[]).map((/** @type {any} */ card)=>row(card,true)))];
}

/**
 * A board as JSON (story 20): what its read holds of it, its lists with their Plan cards, its archived lists and cards, its
 * labels and the people its cards name, and its activity newest first, with when it was exported. What the read holds
 * only for the page that asked (the asker's own star, watch and role, and the last change it read) is left out.
 * @param {any} read @param {unknown[]} activity @param {Date} at
 */
export function boardJson(read,activity,at) {
 const {you,lastChange,...board}=read;
 return {exportedAt:at.toISOString(),...board,activity};
}

/** A file name made of a board's name: its letters and digits, joined by hyphens, or `board`. @param {string} name */
export const fileNameOf=name=>name.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-+|-+$/g,'').slice(0,80)||'board';
