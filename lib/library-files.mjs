import { recentDay } from './sidebar.mjs';
import { localeFor } from './i18n.mjs';
import { pictureType } from './file-preview.mjs';

// The Library (#2786; Hermes Desktop's Library, "Images, files and links your agents made or saved, all in one place"): every
// file an Agent made in the reader's own Conversations and in the Company's Tasks they may see, read from where the Engine
// keeps it each time (lib/library.ts) and kept nowhere in gtmworks. This file holds what the page and the server share and
// what is worked out from the rows alone: a file's kind, its day and time, its address in the page, the order and the
// filters.

/** @typedef {{type:'conversation'|'task',id:string,name:string,board?:string}} LibraryOrigin */
/** @typedef {{key:string,name:string,kind:LibraryKind,image:boolean,at:string,agent:{id:string,name:string},origin:LibraryOrigin,waiting:boolean,archived:boolean}} LibraryFile */
/** @typedef {'post'|'report'|'review'|'image'|'table'|'document'|'code'|'videoScript'|'file'} LibraryKind */

// The source segment: every file, the reader's own Conversations, the Company's Tasks.
export const sources=/** @type {const} */(['all','mine','tasks']);

const extensionOf=(/** @type {string} */ name)=>/\.([a-z0-9]{1,8})$/i.exec(name)?.[1]?.toLowerCase()??'';
const tables=new Set(['csv','tsv','xlsx','xls','ods']);
const code=new Set(['html','htm','css','js','mjs','ts','tsx','jsx','json','py','sh','sql','yaml','yml','xml']);
const documents=new Set(['txt','md','markdown','doc','docx','pdf','rtf','odt']);
// The words a file's name carries for what it is, English and Egyptian Arabic, as Agents name the drafts they write.
const named=/** @type {[LibraryKind,RegExp][]} */([
 ['videoScript',/video[-_ ]?script|سكريبت/i],
 ['review',/review|مراجعة/i],
 ['report',/report|تقرير/i],
 ['post',/(?:^|[-_ .])posts?(?:[-_ .]|$)|بوست|منشور/i],
]);
/** What a file is, from its name alone: gtmworks never marks a file as a draft by itself, and the Engine keeps no kind.
 * @param {string} name @returns {LibraryKind} */
export function fileKind(name) {
 const extension=extensionOf(name);
 if(pictureType(name)||['svg','heic'].includes(extension)) return 'image';
 if(tables.has(extension)) return 'table';
 for(const [kind,words] of named) if(words.test(name)) return kind;
 if(code.has(extension)) return 'code';
 if(documents.has(extension)) return 'document';
 return 'file';
}

/**
 * A file's address in the page (`?file=`), from its origin and its key there: the dialog reopens from it. A Task on a
 * board other than the default names its board, as an imported board keeps its Tasks' ids. @param {LibraryFile} file
 */
export const libraryKey=file=>`${file.origin.type==='task'?'t':'c'}${file.origin.board?`@${file.origin.board}`:''}.${file.origin.id}.${file.key}`;

/** Newest first; files of one time keep their order. @param {LibraryFile[]} files */
export const newestFirst=files=>files.map((file,index)=>({file,index})).sort((a,b)=>Date.parse(b.file.at)-Date.parse(a.file.at)||a.index-b.index).map(({file})=>file);

/** The Agents a file came from, in the Company's own order, for the chips. @param {LibraryFile[]} files @param {{id:string,name:string}[]} agents */
export function libraryAgents(files,agents) {
 const having=new Set(files.map(file=>file.agent.id));
 return agents.filter(agent=>having.has(agent.id));
}

/**
 * The files the search, the source and the Agent chosen leave, which combine. The search reads the title, the Agent's
 * name, the origin's name and the kind in the reader's words (`kinds`), without case.
 * @param {LibraryFile[]} files @param {{q:string,source:string,agent:string}} filters @param {Partial<Record<LibraryKind,string>>} [kinds]
 */
export function filterLibrary(files,{q,source,agent},kinds={}) {
 const words=q.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
 return files.filter(file=>{
  if(source==='mine'&&file.origin.type!=='conversation') return false;
  if(source==='tasks'&&file.origin.type!=='task') return false;
  if(agent!=='all'&&file.agent.id!==agent) return false;
  if(!words.length) return true;
  const text=[file.name,file.agent.name,file.origin.name,file.kind,kinds[file.kind]??''].join(' ').toLocaleLowerCase();
  return words.every(word=>text.includes(word));
 });
}

/**
 * When a file was made, as its row says it: Today or Yesterday by the reader's own day, else its weekday and date; and
 * its time. The digits are Latin in both languages (lib/i18n.mjs localeFor).
 * @param {string} at @param {string} language @param {Date} [now]
 * @returns {{day:'today'|'yesterday'|'earlier',date:string,time:string}}
 */
export function libraryWhen(at,language,now=new Date()) {
 const when=new Date(at); const locale=localeFor(language);
 const day=/** @type {'today'|'yesterday'|'earlier'} */(recentDay(when,now));
 const sameYear=when.getFullYear()===now.getFullYear();
 return {day,date:new Intl.DateTimeFormat(locale,{weekday:'long',month:'short',day:'numeric',...sameYear?{}:{year:'numeric'}}).format(when),
  time:new Intl.DateTimeFormat(locale,{hour:'numeric',minute:'2-digit'}).format(when)};
}
