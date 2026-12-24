import { randomUUID } from 'node:crypto';
import { readExport } from '../board-import.mjs';
import { importFailures, keyHostAllowed, uuid } from '../contract.mjs';
import { imageTypes } from '../files.mjs';
import { Refused } from '../refused.mjs';
import { cappedRole, idOf, notFound, sharedUsername, withUsername } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { takeFile } from './copies.mjs';
import { guestInvited } from './guests.mjs';
import { origin, step } from './positions.mjs';
import { nameOrder } from '../public/folded.mjs';

// A board brought in from another product's export (#1398, spec #1365 stories 99 to 101), by a Company Administrator
// alone: its people matched before anything is written, the board written whole as a new Plan board in one transaction,
// its report kept, and each attachment's file taken once gtmworks's gate fetched it (contract.mjs importSource). The
// export is read by ../board-import.mjs; this file writes what it read.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {import('./copies.mjs').Stored} Stored */
/** @typedef {import('../board-import.mjs').Read} Read */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/**
 * How one of the export's people is matched (story 100): a person of the Company (a Member, or a Guest it has), a Guest
 * the import invites by their email with a role on the board, or their name alone.
 * @typedef {{person:string}|{guest:string,role:'member'|'observer'}|{name:true}} Match
 */

/** Only a Company Administrator brings a board in (story 99). @param {Asker} by */
const administrator=by=>{ if(by.role!=='owner'||!by.person) throw new Refused(403,'adminOnly'); };
/**
 * Rows written at once, each an object of the table's columns: read by the table's own row type, so each value is
 * taken as its column's. @param {Connection} db @param {string} table @param {Array<Record<string,unknown>>} rows
 */
async function insertRows(db,table,rows) {
 for(let at=0;at<rows.length;at+=500) {
  const some=rows.slice(at,at+500);
  const columns=[...new Set(some.flatMap(row=>Object.keys(row)))].join(',');
  await db.query(`insert into plan_board.${table}(${columns}) select ${columns} from json_populate_recordset(null::plan_board.${table},$1::json)`,[JSON.stringify(some)]);
 }
}
/** The Company's people an export's people are matched to: its Members and its Guests, by name. @param {Connection} db @param {string} company */
const companyPeople=(db,company)=>db.query(`select p.person_id as id,p.name,p.role,${sharedUsername} as username from plan_board.people p where p.company_id=$1 order by ${nameOrder('p.name')},p.person_id`,[company]).then(rows=>rows.map(withUsername));

/**
 * Each of the export's people matched as the Administrator chose, every one of them, before anything is written: a
 * person of the Company that exists, a Guest's email and role, or a name only. Refused (400) otherwise.
 * @param {Read} read @param {unknown} matches @param {Array<{id:string,role:string}>} people the Company's
 * @returns {Map<string,Match>}
 */
function matchedOf(read,matches,people) {
 if(!matches||typeof matches!=='object'||Array.isArray(matches)) throw new Refused(400,'matchMissing');
 const asked=/** @type {Record<string,any>} */(matches);
 const known=new Set(people.map(one=>one.id));
 /** @type {Map<string,Match>} */
 const matched=new Map();
 for(const one of read.people) {
  const match=Object.hasOwn(asked,one.id)?asked[one.id]:undefined;
  if(!match||typeof match!=='object') throw new Refused(400,'matchMissing');
  if(typeof match.person==='string') {
   if(!uuid.test(match.person)||!known.has(match.person.toLowerCase())) throw new Refused(400,'noSuchPerson');
   matched.set(one.id,{person:match.person.toLowerCase()});
  } else if(typeof match.guest==='string') {
   if(match.role!=='member'&&match.role!=='observer') throw new Refused(400,'roleInvalid');
   matched.set(one.id,{guest:match.guest,role:match.role});
  } else if(match.name===true) matched.set(one.id,{name:true});
  else throw new Refused(400,'matchMissing');
 }
 return matched;
}

/** @param {StoreFrame} frame */
export const boardImportStore=({inCompany})=>({

  /**
   * An export read for its matching screen (story 100), nothing written: the board's name, each of its people with the
   * role they had on it, the Company's people they may be matched to, and what the import would bring and leave.
   * @param {Asker} by @param {unknown} exported
   */
  importPreview:(by,exported)=>inCompany(by,async db=>{
   administrator(by);
   const read=readExport(exported);
   // `host`: where a key and token given for the files are sent, shown beside them.
   const host=read.origin?new URL(read.origin).host:null;
   // `keys`: whether this install lets a key go to that host (PLAN_BOARD_IMPORT_HOSTS); without, the files stay links.
   return {name:read.name,host,keys:read.origin!==null&&keyHostAllowed(new URL(read.origin).hostname,by.importHosts??[]),people:read.people,company:await companyPeople(db,by.company),counts:read.counts,missed:read.missed,changed:read.changed};
  },{snapshot:true}),

  /**
   * A board brought in (story 99): written whole as a new Plan board of the Company, in one transaction, from its export,
   * with each of its people as matched (`matches`, by their id in the export). Its report is kept (`importReport`); its
   * attachments' files wait for the gate (`files`). The Guests it invites are answered with their invitation's address,
   * once, to be copied, as a board Admin's invitation is.
   * @param {Asker} by @param {{exported?:unknown,matches?:unknown,name?:unknown}} body
   */
  importBoard:(by,body)=>inCompany(by,async db=>{
   administrator(by);
   const read=readExport(body.exported);
   const people=await companyPeople(db,by.company);
   const matched=matchedOf(read,body.matches,people);
   const roleOfPerson=new Map(people.map(one=>[one.id,one.role]));
   const name=body.name===undefined?read.name:typeof body.name==='string'?body.name.replace(/\s+/g,' ').trim():'';
   if(!name||[...name].length>200) throw new Refused(400,name?'nameTooLong':'nameMissing');
   const counts=structuredClone(read.counts), missed=[...read.missed], changed=[...read.changed];
   const company=by.company, me=/** @type {string} */(by.person);

   // The board, with its settings as the export had them, its maker its Admin. A public board comes in as the Company's:
   // who may read it outside the Company is the Administrator's to choose here, not the export's.
   const s=read.settings;
   const visibility=read.visibility==='public'?'company':read.visibility;
   if(visibility!==read.visibility) changed.push({part:'board',name:read.name,why:'notPublic'});
   // List Limits (#2449) comes in on when a list brings a card limit, so the limits it had show as they did there.
   const listLimits=read.lists.some(list=>list.limit!==null&&list.limit!==undefined);
   const [board]=await db.query(`insert into plan_board.boards(company_id,name,made_by,visibility,description,commenting,adding_members,company_editing,show_complete,covers,
    aging_style,voting,calendar_sync,custom_fields,map,background_colour,list_limits) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) returning id`,
   [company,name,me,visibility,read.description,s.commenting,s.addingMembers,s.companyEditing,s.showComplete,s.covers,s.agingStyle,s.voting,s.calendarSync,s.customFields,s.map,read.background,listLimits]);
   db.took(board.id);
   await db.query("insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,'admin',$3)",[company,board.id,me]);
   await recordActivity(db,by,{board:board.id,kind:'board.imported',after:{name,from:read.name}});
   // Its report's row first, which the files still to come in belong to; its words are written once all is in.
   await db.query("insert into plan_board.imports(board_id,company_id,made_by,report) values($1,$2,$3,'{}'::jsonb)",[board.id,company,me]);

   // Its people: each matched to a person is put on the board with the role they had there (at most what their standing
   // in the Company allows); each Guest is invited by email; a name only is kept on what they wrote.
   /** @type {Map<string,string>} the export's person, by their id, as a person of the Company */
   const personOf=new Map();
   /** @type {Map<string,{id:string,email:string,link:string}>} the export's person, as the Guest invitation made for them */
   const guestOf=new Map();
   /** @type {Map<string,{email:string,role:string,link:string,id:string}>} */
   const invitations=new Map();
   counts.people={in:0,out:0};
   for(const one of read.people) {
    const match=/** @type {Match} */(matched.get(one.id));
    if('person' in match) {
     personOf.set(one.id,match.person);
     counts.people.in++;
     if(one.role&&match.person!==me) {
      const role=cappedRole(String(roleOfPerson.get(match.person)),one.role);
      await db.query(`insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,$4,$5) on conflict (board_id,person_id) do nothing`,
       [company,board.id,match.person,role,me]);
     }
    } else if('guest' in match) {
     const email=match.guest.trim().toLowerCase();
     const invited=invitations.get(email)??await guestInvited(db,by,board.id,{email,role:match.role});
     invitations.set(email,invited);
     guestOf.set(one.id,invited);
     counts.people.in++;
     changed.push({part:'people',name:one.name,why:'guestWaiting'});
    } else {
     counts.people.out++;
     missed.push({part:'people',name:one.name,why:'nameOnly'});
    }
   }

   // Labels, lists and Custom Fields, each with a new id, in their order.
   const labelId=new Map(read.labels.map(label=>[label.id,randomUUID()]));
   await insertRows(db,'labels',read.labels.map((label,index)=>({id:labelId.get(label.id),company_id:company,board_id:board.id,name:label.name,colour:label.colour,
    created_by:me,created_at:new Date(Date.now()+index).toISOString()})));
   const listId=new Map(read.lists.map(list=>[list.id,randomUUID()]));
   await insertRows(db,'lists',read.lists.map((list,index)=>({id:listId.get(list.id),company_id:company,board_id:board.id,name:list.name,position:origin+index*step,
    archived_at:list.archived?new Date().toISOString():null,colour:list.colour,card_limit:list.limit,created_by:me})));
   const fieldId=new Map(read.fields.map(field=>[field.id,randomUUID()]));
   const optionId=new Map(read.fields.flatMap(field=>field.options.map(option=>[option.id,randomUUID()])));
   await insertRows(db,'custom_fields',read.fields.map((field,index)=>({id:fieldId.get(field.id),company_id:company,board_id:board.id,name:field.name,kind:field.kind,
    position:origin+index*step,on_front:field.onFront,created_by:me})));
   await insertRows(db,'custom_field_options',read.fields.flatMap(field=>field.options.map((option,index)=>({id:optionId.get(option.id),company_id:company,
    field_id:fieldId.get(field.id),name:option.name,colour:option.colour,position:origin+index*step}))));

   // Plan cards, in each list's order, numbered on the board in the export's order; then each card's parts.
   const cardId=new Map(read.cards.map(card=>[card.id,randomUUID()]));
   /** @type {Map<string,number>} */
   const placed=new Map();
   const cards=read.cards.map(card=>{
    const at=placed.get(card.list)??0;
    placed.set(card.list,at+1);
    return {id:cardId.get(card.id),company_id:company,board_id:board.id,list_id:listId.get(card.list),name:card.name,position:origin+at*step,archived_at:card.archived,
     start_at:card.start,due_at:card.due,complete:card.complete,reminder:card.reminder,description:card.description,template:card.template,
     cover_colour:card.cover?.colour??null,cover_size:card.cover?.size??'half',created_by:me,
     // Added when its source says it was (#2940): Share's "Added" reads Trello's own date; now when it says none.
     created_at:card.added??new Date().toISOString(),
     location_name:card.location?.name??null,location_address:card.location?.address??null,location_lat:card.location?.lat??null,location_lng:card.location?.lng??null};
   });
   // In the export's order, so each takes the board's next number in it (0013_card_actions.sql's trigger).
   await insertRows(db,'cards',cards);
   const someone=(/** @type {string|null} */ person)=>person?personOf.get(person)??null:null;
   const labelled=[], members=[], waiting=[], votes=[], attachments=[], files=[], values=[];
   for(const card of read.cards) {
    const id=cardId.get(card.id);
    for(const label of card.labels) labelled.push({company_id:company,board_id:board.id,card_id:id,label_id:labelId.get(label)});
    // Two of the export's people matched to one person put them on a card once.
    const onCard=new Set(), invitedTo=new Set();
    let nameOnly=false;
    for(const person of card.members) {
     const member=someone(person), invited=guestOf.get(person);
     if(member&&!onCard.has(member)) { onCard.add(member); members.push({company_id:company,board_id:board.id,card_id:id,person_id:member,added_by:me}); }
     else if(invited&&!invitedTo.has(invited.id)) { invitedTo.add(invited.id); waiting.push({link_id:invited.id,company_id:company,board_id:board.id,card_id:id}); }
     else if(!member&&!invited) nameOnly=true;
    }
    // A name is on no card: the card is said once.
    if(nameOnly) missed.push({part:'cards',name:card.name,why:'memberOut'});
    const voted=new Set();
    let unkept=0, merged=0;
    for(const person of card.voters) {
     const voter=someone(person);
     if(voter&&!voted.has(voter)) { voted.add(voter); votes.push({company_id:company,board_id:board.id,card_id:id,person_id:voter}); counts.votes.in++; }
     else if(!voter) unkept++;
     else merged++;
    }
    // A vote is a person's: one by a name only, or by a Guest yet to join, is counted out and said once for its card; so
    // is a second vote of two of the export's people matched to one person, who votes once.
    if(unkept) { counts.votes.out+=unkept; missed.push({part:'votes',name:card.name,why:'votesOut'}); }
    if(merged) { counts.votes.out+=merged; missed.push({part:'votes',name:card.name,why:'votesMerged'}); }
    for(const file of card.attachments) {
     const attachment=randomUUID();
     if(file.by&&!someone(file.by)) changed.push({part:'attachments',name:file.name,why:'attachedByYou'});
     attachments.push({id:attachment,company_id:company,board_id:board.id,card_id:id,name:file.name,url:file.url,created_by:someone(file.by)??me,
      created_at:file.at??new Date().toISOString()});
     if(file.source) files.push({attachment_id:attachment,import_id:board.id,company_id:company,board_id:board.id,card_id:id,source:file.source,failed:null,
      cover:card.cover?.attachment===file.id?card.cover.size:null});
    }
    for(const value of card.values) {
     const v=value.value;
     values.push({company_id:company,board_id:board.id,card_id:id,field_id:fieldId.get(value.field),text_value:v.text??null,number_value:v.number??null,
      date_value:v.date??null,checked:v.checked??null,option_id:v.option?optionId.get(v.option):null,set_by:me});
    }
   }
   await insertRows(db,'card_labels',labelled);
   await insertRows(db,'card_members',members);
   await insertRows(db,'import_card_guests',waiting);
   await insertRows(db,'card_votes',votes);
   await insertRows(db,'attachments',attachments);
   await insertRows(db,'import_files',files);
   await insertRows(db,'card_field_values',values);

   // Checklists and their items, each item with its person when they are one of the Company's.
   const checklistId=new Map(read.checklists.map(list=>[list.id,randomUUID()]));
   await insertRows(db,'checklists',read.checklists.map((list,index)=>({id:checklistId.get(list.id),company_id:company,board_id:board.id,card_id:cardId.get(list.card),
    name:list.name,position:origin+index*step,created_by:me})));
   // An item's person who is no person of the Company leaves it with none, said for the item.
   for(const list of read.checklists) for(const item of list.items) if(item.member&&!someone(item.member)) missed.push({part:'items',name:item.name,why:'itemPersonOut'});
   await insertRows(db,'checklist_items',read.checklists.flatMap(list=>list.items.map((item,index)=>({company_id:company,board_id:board.id,
    checklist_id:checklistId.get(list.id),name:item.name,position:origin+index*step,checked:item.checked,person_id:someone(item.member),due_at:item.due,created_by:me}))));

   // Comments with their authors and the dates they were written: a person's own, a Guest's under their name until they
   // arrive, or a name only.
   const nameOf=new Map(read.people.map(one=>[one.id,one.name]));
   await insertRows(db,'comments',read.comments.map(comment=>{
    const person=someone(comment.author), invited=guestOf.get(comment.author);
    return {company_id:company,board_id:board.id,card_id:cardId.get(comment.card),person_id:person,author_name:person?null:nameOf.get(comment.author)??comment.author,
     author_link:invited?.id??null,body:comment.body,made_at:comment.at};
   }));

   counts.files.in=0;
   const report={from:read.name,counts,missed,changed,waiting:files.length};
   await db.query('update plan_board.imports set report=$2::jsonb where board_id=$1',[board.id,JSON.stringify(report)]);
   return {board:board.id,report,files:files.map(file=>file.attachment_id),
    guests:[...invitations.values()].map(({email,role,link})=>({email,role,link}))};
  }),

  /**
   * Where an imported attachment's file is fetched from (#1398), for gtmworks's gate alone, which asks it as the
   * Administrator before it fetches: its source address, while it is still waited for. @param {Asker} by
   * @param {string} importId the board the import made @param {string} attachmentId
   */
  importSource:(by,importId,attachmentId)=>inCompany(by,async db=>{
   administrator(by);
   const [file]=await db.query('select source from plan_board.import_files where import_id=$1 and attachment_id=$2 and company_id=$3',[idOf(importId),idOf(attachmentId),by.company]);
   if(!file) throw notFound();
   return {source:file.source};
  },{snapshot:true}),

  /**
   * An imported attachment's file come in, as the gate stored it, or not: the attachment holds the file in place of its
   * link, and its card takes it as its cover when it was the cover and is an image. A file the source refused the key
   * for, or that it did not give, waits to be tried again with why; one that cannot ever come in (not found, too large,
   * not the board's own) is given up and stays a link to its source. The import's report says so.
   * @param {Asker} by @param {string} importId the board the import made @param {string} attachmentId
   * @param {{stored:Stored}|{failed:string}} result
   */
  importFile:(by,importId,attachmentId,result)=>inCompany(by,async db=>{
   administrator(by);
   const [found]=await db.query('select i.board_id as id,i.report from plan_board.imports i where i.board_id=$1 and i.company_id=$2 for update',[idOf(importId),by.company]);
   if(!found) throw notFound();
   const [waiting]=await db.query(`select f.board_id as board,f.card_id as card,f.cover,a.name from plan_board.import_files f join plan_board.attachments a on a.id=f.attachment_id
    where f.attachment_id=$1 and f.import_id=$2`,[idOf(attachmentId),found.id]);
   if(!waiting) throw notFound();
   // The board the card is on now, which a file of its card changes.
   await db.query('select id from plan_board.boards where id=$1 for update',[waiting.board]);
   db.took(waiting.board);
   const report=found.report;
   const why='failed' in result?(importFailures.includes(result.failed)?result.failed:'unavailable'):null;
   if(why==='refused'||why==='unavailable') {
    await db.query('update plan_board.import_files set failed=$2 where attachment_id=$1',[idOf(attachmentId),why]);
    return {attachment:idOf(attachmentId),report,failed:why};
   }
   await db.query('delete from plan_board.import_files where attachment_id=$1',[idOf(attachmentId)]);
   if('stored' in result) {
    await takeFile(db,by.company,result.stored);
    await db.query('update plan_board.attachments set file=$2,type=$3,size=$4,url=null where id=$1',[idOf(attachmentId),result.stored.id,result.stored.type,result.stored.size]);
    if(waiting.cover&&imageTypes.includes(result.stored.type)) {
     await db.query('update plan_board.cards set cover_attachment=$2,cover_size=$3 where id=$1 and cover_attachment is null and cover_colour is null',[waiting.card,idOf(attachmentId),waiting.cover]);
    }
    report.counts.files.in++;
   } else {
    report.counts.files.out++;
    report.missed.push({part:'files',name:waiting.name,why:'fileFailed',detail:why});
   }
   const [{left}]=await db.query('select count(*)::int as left from plan_board.import_files where import_id=$1',[found.id]);
   report.waiting=left;
   await db.query('update plan_board.imports set report=$2::jsonb where board_id=$1',[found.id,JSON.stringify(report)]);
   return {attachment:idOf(attachmentId),report};
  }),

  /**
   * A board's import report (story 101), for the Company's Administrators: what came in and what did not, and the
   * attachments whose files are still waited for, each with why its last try did not bring it in.
   * @param {Asker} by @param {string} importId the board the import made
   */
  importReport:(by,importId)=>inCompany(by,async db=>{
   administrator(by);
   const [row]=await db.query(`select i.report,b.name,i.made_at as "madeAt",(select p.name from plan_board.people p where p.person_id=i.made_by and p.company_id=i.company_id) as "madeBy"
    from plan_board.imports i join plan_board.boards b on b.id=i.board_id where i.board_id=$1 and i.company_id=$2`,[idOf(importId),by.company]);
   if(!row) throw notFound();
   const waiting=await db.query(`select f.attachment_id as id,a.name,f.failed,f.source from plan_board.import_files f join plan_board.attachments a on a.id=f.attachment_id
    where f.import_id=$1 order by a.name,f.attachment_id`,[idOf(importId)]);
   return {board:idOf(importId),name:row.name,madeAt:new Date(row.madeAt).toISOString(),madeBy:row.madeBy,report:row.report,
    host:waiting.length?new URL(waiting[0].source).host:null,
    keys:waiting.length>0&&keyHostAllowed(new URL(waiting[0].source).hostname,by.importHosts??[]),files:waiting.map(({id,name,failed})=>({id,name,failed}))};
  },{snapshot:true}),

  /**
   * What a board brought in holds of whoever claimed one of its Guest links (#1398) becomes theirs, asked on each of
   * their requests: the comments they wrote, under their name until now, on whichever board their cards are on now; and
   * the Plan cards they were on, once they are on the card's board, a Guest by their invitation or a Member made one
   * before they came. @param {Asker} by
   */
  importedArrived:by=>inCompany(by,async db=>{
   if(!by.person) return;
   const [pending]=await db.query(`select exists(select 1 from plan_board.comments where author_link is not null and company_id=$1)
    or exists(select 1 from plan_board.import_card_guests where company_id=$1) as any`,[by.company]);
   if(!pending.any) return;
   const ids=(await db.query('select id from plan_board.guest_links where used_by=$1',[by.person])).map(one=>one.id);
   if(!ids.length) return;
   // Each board they wrote on, or are on with a card held for them, is taken in turn under its lock: their comments
   // become theirs wherever the card is now; a card holds them only on a board they are a member of, and waits otherwise
   // (a Guest made a Member before arriving is on no board until added to it).
   const boards=await db.query(`select board from (
     select c.board_id as board from plan_board.comments c where c.author_link=any($1::uuid[]) and c.company_id=$3
     union select g.board_id from plan_board.import_card_guests g join plan_board.members m on m.board_id=g.board_id and m.person_id=$2
      where g.link_id=any($1::uuid[])) b order by board`,[ids,by.person,by.company]);
   for(const {board} of boards) {
    await db.query('select id from plan_board.boards where id=$1 for update',[board]);
    db.took(board);
    await db.query('update plan_board.comments set person_id=$2,author_name=null,author_link=null where author_link=any($1::uuid[]) and board_id=$3',[ids,by.person,board]);
    await db.query(`with waiting as (delete from plan_board.import_card_guests g where g.link_id=any($1::uuid[]) and g.board_id=$3
      and exists(select 1 from plan_board.members m where m.board_id=g.board_id and m.person_id=$2) returning company_id,board_id,card_id)
     insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by) select company_id,board_id,card_id,$2,$2 from waiting on conflict do nothing`,[ids,by.person,board]);
   }
  }),
});
