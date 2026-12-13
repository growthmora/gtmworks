import { coordinateOf, importSource } from './contract.mjs';
import { Refused } from './refused.mjs';
import { mostChecklistItems, mostChecklists } from './store/checklists.mjs';
import { locationOf } from './store/map.mjs';

// A board brought in from another board product's export (#1398, spec #1365 stories 99 to 101): the export, a JSON file
// an Administrator downloads from the board they are leaving, read into what the store writes as a new Plan board
// (store/board-import.mjs), with every part of it that cannot come in, or comes in changed, named with why. The export is
// read as untrusted data: every value is checked for its kind and its length here, and nothing of it runs or is fetched.
// Its attachments' files are fetched afterwards by gtmworks's gate alone, with a key the Administrator gives once
// (contract.mjs importSource): this file only says which addresses are files of the board's own source.
// This file imports nothing of the store, so the page's checks and the tests read it as it is.

/** The largest export the Add-on reads: 32 MiB, a board of thousands of cards and its newest actions. */
export const largestExport=32*1024*1024;
/** The most actions an export holds: its newest, so older comments may be missing from it. */
const actionsLimit=1000;
/** The actions that are a card's comments: written on it, or copied with it from another card (the REA reading). */
const commentTypes=new Set(['commentCard','copyCommentCard']);
/** The most Custom Fields a board holds, and options a dropdown holds (#1386, the REA reading). */
const mostFields=50, mostOptions=50;

/** The hues of another product's colours, as the board's own block colours (a list's, a cover's, a background's) take them. */
const blockOf=Object.freeze({green:'green',yellow:'amber',orange:'amber',red:'red',purple:'violet',blue:'blue',sky:'sky',lime:'teal',pink:'rose',black:'slate',grey:'slate',gray:'slate'});
/** The label hues the board has (labels.mjs). */
const labelHues=Object.freeze(['green','yellow','orange','red','purple','blue','sky','lime','pink','black']);
/** An export's board visibility, as the board's. */
const visibilityOf=Object.freeze({private:'private',org:'company',enterprise:'company',public:'public'});
/** Who may comment, as the board's setting (contract.mjs boardSettings). */
const commentingOf=Object.freeze({disabled:'disabled',members:'members',observers:'observers',org:'company',public:'public'});
/** A card's reminder before its due date, in minutes, as the board keeps them (0006_open_card.sql). */
const reminders=Object.freeze([0,5,10,15,60,120,1440,2880]);

/**
 * Why a part of the export did not come in, or came in changed: a word of the import's catalogue each
 * (messages/board-import.*.json, `importWhy…`).
 */
export const whys=Object.freeze(['noList','noCard','noField','tooLong','noName','noColour','picture','stickers','location','history','exportLimit',
 'fileElsewhere','fileTooLarge','fileFailed','nameOnly','tooManyFields','tooManyOptions','valueInvalid','startAfterDue','linkInvalid','emptyComment','guestWaiting','votesOut','memberOut','itemPersonOut','attachedByYou','votesMerged','notPublic','fieldRenamed']);
/** The parts of a board the report counts. */
export const parts=Object.freeze(['people','lists','cards','labels','checklists','items','comments','attachments','files','fields','values','votes']);

/** @typedef {{id:string,name:string,username:string,role:'admin'|'member'|'observer'|null}} SourcePerson */
/** @typedef {{in:number,out:number}} Count */
/** @typedef {{part:string,name:string,why:string}} Note */
/**
 * A board as an export holds it, ready to be written: each part with the export's own ids, which the store maps to its
 * new rows, and the report so far.
 * @typedef {{name:string,description:string,visibility:string,origin:string|null,
 *  settings:{commenting:string,addingMembers:string,companyEditing:boolean,showComplete:boolean,covers:boolean,agingStyle:string,voting:boolean,calendarSync:boolean,customFields:boolean,map:boolean},
 *  background:string|null,people:SourcePerson[],labels:Array<{id:string,name:string,colour:string}>,
 *  lists:Array<{id:string,name:string,archived:boolean,colour:string|null,limit:number|null}>,
 *  cards:any[],checklists:Array<{id:string,card:string,name:string,items:Array<{name:string,checked:boolean,member:string|null,due:string|null}>}>,
 *  fields:Array<{id:string,name:string,kind:string,onFront:boolean,options:Array<{id:string,name:string,colour:string|null}>}>,
 *  comments:Array<{card:string,author:string,body:string,at:string}>,counts:Record<string,Count>,missed:Note[],changed:Note[]}} Read
 */

const isObject=(/** @type {unknown} */ value)=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
/**
 * A card's location in the export (#1389): its point, as `coordinates` (an object of latitude and longitude, or the text
 * "lat,lng"), named by its place's name, else its address, else the point itself; null when it has no point to show.
 * @param {any} card
 */
function locationFrom(card) {
 const point=isObject(card.coordinates)?[card.coordinates.latitude,card.coordinates.longitude]:typeof card.coordinates==='string'?card.coordinates.split(','):[];
 const [lat,lng]=point.map(coordinateOf);
 if(point.length!==2||!Number.isFinite(lat)||!Number.isFinite(lng)) return null;
 const text=(/** @type {unknown} */ value)=>typeof value==='string'?value.replace(/\s+/g,' ').trim():'';
 const address=text(card.address).slice(0,500);
 const name=(text(card.locationName)||address.split(',')[0]?.trim()||`${lat}, ${lng}`).slice(0,200);
 try { return locationOf({name,address,lat,lng}); } catch { return null; }
}
/** An array the export holds, or none. @param {unknown} value @returns {any[]} */
const arrayOf=value=>Array.isArray(value)?value.filter(isObject):[];
/** An id the export gives a part: a short string. @param {unknown} value */
const idOf=value=>typeof value==='string'&&value.length>=1&&value.length<=64?value:null;
/** A text as kept: its lines kept, trimmed. @param {unknown} value */
const textOf=value=>typeof value==='string'?value.replace(/\r\n?/g,'\n').trim():'';
/** A name as kept: one line, trimmed. @param {unknown} value */
const lineOf=value=>typeof value==='string'?value.replace(/\s*[\r\n]+\s*/g,' ').trim():'';
/** A text cut to its first `longest` characters, and whether it was cut. @param {string} text @param {number} longest */
const cut=(text,longest)=>{ const chars=[...text]; return chars.length>longest?{text:chars.slice(0,longest).join('').trim(),cut:true}:{text,cut:false}; };
/** An instant the export gives, as ISO 8601, or null. @param {unknown} value */
const instantOf=value=>{
 if(typeof value!=='string'||value.length>40) return null;
 const at=Date.parse(value);
 return Number.isFinite(at)&&at>Date.UTC(1900,0,1)&&at<Date.UTC(9000,0,1)?new Date(at).toISOString():null;
};
/** An http or https address, whole, at most 2048 characters, or null. @param {unknown} value */
const linkOf=value=>{
 if(typeof value!=='string') return null;
 try {
  const url=new URL(value.trim());
  return (url.protocol==='http:'||url.protocol==='https:')&&url.hostname&&url.href.length<=2048&&!/\s/.test(url.href)?url.href:null;
 } catch { return null; }
};
/**
 * When a card of the export was added: the time its id holds (a Trello id's first eight hex digits are the second it was
 * made, as Trello's own "Added" reads it, #2940); null for an id that holds none, or a time not yet come.
 * @param {string} id @returns {string|null}
 */
export const addedOf=id=>{
 if(!/^[0-9a-f]{24}$/i.test(id)) return null;
 const at=Number.parseInt(id.slice(0,8),16)*1000;
 return at>0&&at<=Date.now()?new Date(at).toISOString():null;
};
/** Parts in the export's order: by their position, then as listed. @template {{pos?:unknown}} T @param {T[]} rows @returns {T[]} */
const inOrder=rows=>rows.map((row,index)=>({row,index,pos:typeof row.pos==='number'&&Number.isFinite(row.pos)?row.pos:Number.MAX_SAFE_INTEGER}))
 .sort((a,b)=>a.pos-b.pos||a.index-b.index).map(one=>one.row);
/** A label's colour: a hue, with its light or dark shade as subtle or bold; none is kept as a light grey. @param {unknown} value */
const labelColourOf=value=>{
 const [hue,shade]=typeof value==='string'?value.split('_'):[];
 if(!hue||!labelHues.includes(hue)) return null;
 return shade==='light'?`${hue}_subtle`:shade==='dark'?`${hue}_bold`:hue;
};

/**
 * Whether an address is one of the board's uploaded files at its source: on the same origin as the board's own address,
 * over https, at the path its source keeps a card's uploaded file at (…/cards/<card>/attachments/<attachment>/download/<name>).
 * Only such a file is fetched with the Administrator's key, by the gate, which checks it again (contract.mjs importSource).
 * @param {string} url @param {string|null} origin the board's own origin @param {string} card @param {string} attachment
 */
export function sourceFile(url,origin,card,attachment) {
 const at=importSource(url);
 return Boolean(at&&origin&&at.origin===origin&&at.pathname.startsWith(`/1/cards/${card}/attachments/${attachment}/download/`));
}

/**
 * An export read: the board it holds, with every part checked, put in order and mapped to the board's own kinds, and
 * the report of what cannot come in or comes in changed. Refused (400 exportInvalid) when it is no board export.
 * @param {unknown} exported @returns {Read}
 */
export function readExport(exported) {
 if(!isObject(exported)) throw new Refused(400,'exportInvalid');
 const board=/** @type {Record<string,any>} */(exported);
 if(!Array.isArray(board.lists)||!Array.isArray(board.cards)||typeof board.name!=='string') throw new Refused(400,'exportInvalid');
 /** @type {Record<string,Count>} */
 const counts=Object.fromEntries(parts.map(part=>[part,{in:0,out:0}]));
 /** @type {Note[]} */
 const missed=[];
 /** @type {Note[]} */
 const changed=[];
 // A part that did not come in is counted out of its kind; a piece of one that came in (a card's location) is named alone.
 const miss=(/** @type {string} */ part,/** @type {string} */ name,/** @type {string} */ why,counted=true)=>{ if(counted&&part in counts) counts[part].out++; missed.push({part,name:[...name].slice(0,200).join(''),why}); };
 const change=(/** @type {string} */ part,/** @type {string} */ name,/** @type {string} */ why)=>{ changed.push({part,name:[...name].slice(0,200).join(''),why}); };
 const prefs=isObject(board.prefs)?board.prefs:{};
 let origin=null;
 try { const url=new URL(String(board.url??'')); origin=url.protocol==='https:'?url.origin:null; } catch { origin=null; }

 const boardName=cut(lineOf(board.name),200);
 if(boardName.cut) change('board',boardName.text,'tooLong');
 const description=cut(textOf(board.desc),16384);
 if(description.cut) change('board',boardName.text,'tooLong');
 const background=typeof prefs.background==='string'&&prefs.background in blockOf&&!prefs.backgroundImage?blockOf[/** @type {keyof typeof blockOf} */(prefs.background)]:null;
 if(!background&&(prefs.backgroundImage||(typeof prefs.background==='string'&&!(prefs.background in blockOf)))) miss('board',boardName.text||'—','picture',false);

 // The people: the board's members with their role on it, and anyone else who wrote, was put on a card or ticked an item.
 /** @type {Map<string,SourcePerson>} */
 const people=new Map();
 const roles=new Map(arrayOf(board.memberships).filter(one=>!one.deactivated).map(one=>[idOf(one.idMember),one.memberType==='admin'?'admin':one.memberType==='observer'?'observer':'member']));
 const person=(/** @type {unknown} */ id,/** @type {any} */ seen={})=>{
  const key=idOf(id);
  if(!key) return null;
  if(people.has(key)) return key;
  // A comment's author the export names no details for (`memberCreator` null) is kept by their id alone.
  const said=isObject(seen)?seen:{};
  const name=cut(lineOf(said.fullName)||lineOf(said.username)||key,120);
  if(name.cut) change('people',name.text,'tooLong');
  people.set(key,{id:key,name:name.text,username:cut(lineOf(said.username),120).text,role:/** @type {any} */(roles.get(key)??null)});
  return key;
 };
 for(const one of arrayOf(board.members)) person(one.id,one);
 for(const action of arrayOf(board.actions)) if(commentTypes.has(action.type)) person(action.idMemberCreator,action.memberCreator);

 // Labels: each with its name and colour; one with no colour is kept in a light grey, as a label here has one.
 const labels=[];
 for(const one of arrayOf(board.labels)) {
  const id=idOf(one.id);
  if(!id) continue;
  const name=cut(lineOf(one.name),100);
  let colour=labelColourOf(one.color);
  if(!colour) { colour='black_subtle'; change('labels',name.text,'noColour'); }
  if(name.cut) change('labels',name.text,'tooLong');
  labels.push({id,name:name.text,colour});
  counts.labels.in++;
 }
 const labelIds=new Set(labels.map(label=>label.id));

 // Lists, open and archived, in their order.
 const lists=[];
 for(const one of inOrder(arrayOf(board.lists))) {
  const id=idOf(one.id);
  if(!id) continue;
  const named=cut(lineOf(one.name),512);
  if(named.cut) change('lists',named.text,'tooLong');
  const limit=Number.isInteger(one.softLimit)&&one.softLimit>=1&&one.softLimit<=5000?one.softLimit:null;
  lists.push({id,name:named.text||'—',archived:one.closed===true,colour:typeof one.color==='string'&&one.color in blockOf?blockOf[/** @type {keyof typeof blockOf} */(one.color)]:null,limit});
  counts.lists.in++;
 }
 const listIds=new Set(lists.map(list=>list.id));

 // Custom Fields: the five kinds, at most fifty, a dropdown's options at most fifty each.
 const kinds=/** @type {Record<string,string>} */({text:'text',number:'number',date:'date',checkbox:'checkbox',list:'dropdown'});
 const fields=[];
 for(const one of inOrder(arrayOf(board.customFields))) {
  const id=idOf(one.id), name=cut(lineOf(one.name),100);
  if(!id) continue;
  if(typeof one.type!=='string'||!Object.hasOwn(kinds,one.type)) { miss('fields',name.text,'valueInvalid'); continue; }
  if(fields.length>=mostFields) { miss('fields',name.text,'tooManyFields'); continue; }
  if(!name.text) { miss('fields',id,'noName'); continue; }
  if(name.cut) change('fields',name.text,'tooLong');
  // A name the board has for a field of the same kind is told apart by a number, as the board allows no two.
  let unique=name.text, n=2;
  while(fields.some(field=>field.kind===kinds[one.type]&&field.name.toLowerCase()===unique.toLowerCase())) unique=`${[...name.text].slice(0,95).join('')} (${n++})`;
  if(unique!==name.text) change('fields',unique,'fieldRenamed');
  const options=[];
  for(const option of inOrder(arrayOf(one.options))) {
   const optionId=idOf(option.id), said=cut(lineOf(option.value?.text),100);
   if(!optionId) continue;
   if(options.length>=mostOptions) { miss('fields',`${unique}: ${said.text}`,'tooManyOptions'); continue; }
   if(!said.text) { miss('fields',unique,'noName'); continue; }
   if(said.cut) change('fields',`${unique}: ${said.text}`,'tooLong');
   options.push({id:optionId,name:said.text,colour:typeof option.color==='string'&&labelHues.includes(option.color)?option.color:null});
  }
  fields.push({id,name:unique,kind:kinds[one.type],onFront:one.display?.cardFront===true,options});
  counts.fields.in++;
 }
 const fieldById=new Map(fields.map(field=>[field.id,field]));

 // Plan cards, open and archived, in their lists' order; each with its parts.
 const cards=[];
 for(const one of inOrder(arrayOf(board.cards))) {
  const id=idOf(one.id);
  if(!id) continue;
  const number=Number.isInteger(one.idShort)?`#${one.idShort}`:'—';
  const named=cut(lineOf(one.name),16384);
  const name=named.text||number;
  if(!listIds.has(String(one.idList))) {
   // Its attachments and values go with it, each counted as left out.
   miss('cards',name,'noList');
   counts.attachments.out+=arrayOf(one.attachments).length;
   counts.values.out+=arrayOf(one.customFieldItems).length;
   continue;
  }
  if(named.cut) change('cards',name,'tooLong');
  if(!named.text) change('cards',name,'noName');
  const desc=cut(textOf(one.desc),16384);
  if(desc.cut) change('cards',name,'tooLong');
  let start=instantOf(one.start);
  const due=instantOf(one.due);
  if(start&&due&&start>due) { change('cards',name,'startAfterDue'); start=null; }
  const reminder=due&&reminders.includes(one.dueReminder)?one.dueReminder:null;
  // Its location (#1389): its point, named by its place's name or address; one with no point it can be shown at waits.
  const location=locationFrom(one);
  if(!location&&(one.coordinates||one.locationName||one.address)) miss('cards',name,'location',false);
  if(arrayOf(one.stickers).length) miss('cards',name,'stickers',false);
  /** @type {{attachment?:string,colour?:string,size:'half'|'full'}|null} */
  let cover=null;
  const size=one.cover?.size==='full'?'full':'half';
  if(isObject(one.cover)&&idOf(one.cover.idAttachment)) cover={attachment:/** @type {string} */(idOf(one.cover.idAttachment)),size};
  else if(isObject(one.cover)&&typeof one.cover.color==='string'&&one.cover.color in blockOf) cover={colour:blockOf[/** @type {keyof typeof blockOf} */(one.cover.color)],size};
  else if(isObject(one.cover)&&(one.cover.idUploadedBackground||one.cover.sharedSourceUrl)) miss('cards',name,'picture',false);

  // Attachments: an uploaded file of the board's source is fetched later (`source`), kept as a link to it until then;
  // any other is a link to its address.
  const attachments=[];
  for(const file of arrayOf(one.attachments)) {
   const fileId=idOf(file.id);
   if(!fileId) continue;
   const link=linkOf(file.url);
   const named=cut(lineOf(file.name)||lineOf(file.fileName)||link||fileId,256), fileName=named.text;
   if(!link) { miss('attachments',fileName,'linkInvalid'); continue; }
   if(named.cut) change('attachments',fileName,'tooLong');
   const at=instantOf(file.date);
   const by=person(file.idMember);
   const size=Number.isSafeInteger(file.bytes)&&file.bytes>=0?file.bytes:null;
   const uploaded=file.isUpload===true;
   const source=uploaded&&sourceFile(link,origin,id,fileId)?link:null;
   if(uploaded&&!source) { miss('files',fileName,'fileElsewhere'); }
   else if(source&&size!==null&&size>10*1024*1024) { miss('files',fileName,'fileTooLarge'); attachments.push({id:fileId,name:fileName,url:link,source:null,by,at,type:null}); counts.attachments.in++; continue; }
   attachments.push({id:fileId,name:fileName,url:link,source,by,at,type:typeof file.mimeType==='string'?file.mimeType.slice(0,191):null});
   counts.attachments.in++;
  }
  if(cover?.attachment&&!attachments.some(file=>file.id===cover?.attachment&&file.source)) { miss('cards',name,'picture',false); cover=null; }

  // Its value of each Custom Field the board has.
  const values=[];
  for(const item of arrayOf(one.customFieldItems)) {
   const field=fieldById.get(String(item.idCustomField));
   if(!field) { miss('values',name,'noField'); continue; }
   const value=fieldValue(field,item);
   if(value===undefined) continue;
   if(value===null) { miss('values',`${name}: ${field.name}`,'valueInvalid'); continue; }
   if(value.cut) change('values',`${name}: ${field.name}`,'tooLong');
   values.push({field:field.id,value:value.value});
   counts.values.in++;
  }
  const ids=(/** @type {unknown} */ list)=>Array.isArray(list)?[...new Set(list.map(idOf).filter(/** @returns {x is string} */ x=>x!==null))]:[];
  cards.push({id,list:String(one.idList),name,added:addedOf(id),description:desc.text,start,due,complete:one.dueComplete===true,reminder,
   archived:one.closed===true?instantOf(one.dateLastActivity)??new Date().toISOString():null,template:one.isTemplate===true,
   labels:ids(one.idLabels).filter(label=>labelIds.has(label)),members:ids(one.idMembers).map(member=>/** @type {string} */(person(member))),
   voters:ids(one.idMembersVoted).map(member=>/** @type {string} */(person(member))),cover,attachments,values,location});
  counts.cards.in++;
 }
 const cardIds=new Set(cards.map(card=>card.id));
 const cardName=new Map(cards.map(card=>[card.id,card.name]));

 // Checklists with their items, each on its card: a card's first 500 and a checklist's first 200 items, as a person may
 // add (#1664); the rest are said missed.
 const checklists=[];
 const onCard=new Map();
 for(const one of inOrder(arrayOf(board.checklists))) {
  const id=idOf(one.id), named=cut(lineOf(one.name),512);
  if(!id) continue;
  const items=inOrder(arrayOf(one.checkItems));
  if(!cardIds.has(String(one.idCard))) { miss('checklists',named.text||id,'noCard'); counts.items.out+=items.length; continue; }
  if((onCard.get(String(one.idCard))??0)>=mostChecklists) { miss('checklists',named.text||id,'tooManyChecklists'); counts.items.out+=items.length; continue; }
  onCard.set(String(one.idCard),(onCard.get(String(one.idCard))??0)+1);
  if(named.cut) change('checklists',named.text,'tooLong');
  const kept=[];
  for(const item of items) {
   const said=cut(lineOf(item.name),16384);
   if(!said.text) { miss('items',named.text,'noName'); continue; }
   if(kept.length>=mostChecklistItems) { miss('items',said.text,'checklistFull'); continue; }
   if(said.cut) change('items',said.text,'tooLong');
   kept.push({name:said.text,checked:item.state==='complete',member:person(item.idMember),due:instantOf(item.due)});
   counts.items.in++;
  }
  checklists.push({id,card:String(one.idCard),name:named.text||'—',items:kept});
  counts.checklists.in++;
 }

 // Comments, each with its author and the date it was written; any other action is history the board does not keep.
 const comments=[];
 const actions=arrayOf(board.actions);
 let history=0;
 for(const action of actions) {
  if(!commentTypes.has(action.type)) { history++; continue; }
  const card=String(action.data?.card?.id??'');
  const body=cut(textOf(action.data?.text),16384);
  const at=instantOf(action.date);
  const author=idOf(action.idMemberCreator);
  const about=lineOf(action.data?.card?.name)||card;
  if(!cardIds.has(card)) { miss('comments',about,'noCard'); continue; }
  if(!body.text||!at||!author) { miss('comments',cardName.get(card)??about,'emptyComment'); continue; }
  if(body.cut) change('comments',cardName.get(card)??about,'tooLong');
  comments.push({card,author,body:body.text,at});
  counts.comments.in++;
 }
 if(history) missed.push({part:'history',name:String(history),why:'history'});
 if(actions.length>=actionsLimit) missed.push({part:'comments',name:String(actions.length),why:'exportLimit'});

 counts.people.in=people.size;
 counts.files.in=cards.reduce((n,card)=>n+card.attachments.filter((/** @type {any} */ file)=>file.source).length,0);
 return {name:boardName.text||'—',description:description.text,visibility:visibilityOf[/** @type {keyof typeof visibilityOf} */(prefs.permissionLevel)]??'private',origin,
  settings:{commenting:commentingOf[/** @type {keyof typeof commentingOf} */(prefs.comments)]??'members',addingMembers:prefs.invitations==='members'?'members':'admins',
   companyEditing:prefs.selfJoin===true,showComplete:prefs.showCompleteStatus!==false,covers:prefs.cardCovers!==false,agingStyle:prefs.cardAging==='pirate'?'wear':'fade',
   voting:typeof prefs.voting==='string'?prefs.voting!=='disabled':true,calendarSync:prefs.calendarFeedEnabled===true,customFields:fields.length>0,map:cards.some(card=>card.location)},
  background,people:[...people.values()],labels,lists,cards,checklists,fields,comments,counts,missed,changed};
}

/**
 * A card's value of one Custom Field, as the board keeps it (#1386): a text (cut to 1000), a number, a date, a ticked
 * box, or an option of the field. Undefined for no value (an unticked box), null for one the field cannot take.
 * @param {{kind:string,options:Array<{id:string}>}} field @param {any} item
 * @returns {{value:{text?:string,number?:string,date?:string,checked?:true,option?:string},cut?:boolean}|null|undefined}
 */
function fieldValue(field,item) {
 const value=isObject(item.value)?item.value:{};
 switch(field.kind) {
  case 'text': { const said=cut(textOf(value.text),1000); return said.text?{value:{text:said.text},cut:said.cut}:undefined; }
  case 'number': {
   const number=Number(value.number);
   return typeof value.number==='string'&&value.number.trim()&&Number.isFinite(number)&&Math.abs(number)<1e15?{value:{number:String(number)}}:null;
  }
  case 'date': { const at=instantOf(value.date); return at?{value:{date:at}}:null; }
  case 'checkbox': return value.checked==='true'||value.checked===true?{value:{checked:true}}:undefined;
  default: { const option=String(item.idValue??''); return field.options.some(one=>one.id===option)?{value:{option}}:item.idValue?null:undefined; }
 }
}
