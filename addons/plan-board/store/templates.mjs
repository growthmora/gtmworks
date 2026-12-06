import { guest, visitor } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { boardFor, boardOf, notFound, readBoard, roleOn, settingColumns, visibilities } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { copyFiles } from './copies.mjs';
import { cardColumns, listColumns, nameOf } from './rows.mjs';

// Board templates (#1383, spec #1365 story 13): a board its Admins make a template, the Company's gallery of them (the
// boards list says which board is one, store/boards.mjs), and a new board made from one.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./boards.mjs').Board} Board */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** Whether a person of this standing makes boards: a Member of the Company who may write, never a Guest or a visitor. @param {Asker} by */
export const makesBoards=by=>Boolean(by.person)&&![guest,visitor,'viewer'].includes(by.role);

/** @param {StoreFrame} frame */
export const templatesStore=({inCompany})=>({
  /**
   * A board made a template, or turned back into a board, by its Admins: an activity entry with its before and after; a
   * change to what it already is writes nothing. A closed board takes no change. @param {Asker} by @param {string} boardId
   * @param {{template?:unknown}} body
   */
  setTemplate:(by,boardId,body)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'admin');
   if(typeof body.template!=='boolean') throw new Refused(400,'templateInvalid');
   if(body.template!==access.template) {
    await db.query('update plan_board.boards set template=$2 where id=$1',[access.id,body.template]);
    await recordActivity(db,by,{board:access.id,kind:'board.template',before:{template:access.template},after:{template:body.template}});
   }
   return {id:access.id,template:body.template};
  }),

  /**
   * A new board made from a template the person reads, by the name and visibility given, its maker its first Admin and
   * its only member: the template's description, settings, Voting and labels, its open lists in order with what is set on
   * each, and, unless `cards` is false, each one's open Plan cards with their descriptions and images, labels and
   * checklists (each item ticked or not). Nobody's name comes with it: no member of the board, a card or an item, and no
   * dates, comments, attachments or activity. The new board is no template. It is an activity entry naming the template,
   * and each list and card made one naming what it came from.
   * @param {Asker} by @param {string} boardId @param {{name?:unknown,visibility?:unknown,cards?:unknown}} body @returns {Promise<Board>}
   */
  fromTemplate:(by,boardId,body)=>inCompany(by,async db=>{
   if(!makesBoards(by)) { if(!by.person) throw notFound(); throw new Refused(403,'readOnly'); }
   // Locked, so a change made to the template meanwhile is copied whole or not at all.
   const source=await readBoard(db,by,boardId,{lock:true});
   if(!source.template) throw new Refused(400,'notTemplate');
   const name=nameOf(typeof body.name==='string'?body.name.replace(/\s+/g,' '):body.name,200);
   // A board made from a template is the Company's unless another audience is chosen, whatever the template's own.
   const visibility=body.visibility??'company';
   if(typeof visibility!=='string'||!visibilities.includes(/** @type {any} */(visibility))) throw new Refused(400,'visibilityInvalid');
   if(body.cards!==undefined&&typeof body.cards!=='boolean') throw new Refused(400,'cardsInvalid');
   const keepCards=body.cards!==false;
   const columns=['description','voting',...Object.values(settingColumns)].join(',');
   const [row]=await db.query(`insert into plan_board.boards(company_id,name,made_by,visibility,${columns})
    select company_id,$2,$3,$4,${columns} from plan_board.boards where id=$1 returning id,name,made_at,visibility,template`,[source.id,name,by.person,visibility]);
   await db.query("insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,'admin',$3)",[by.company,row.id,by.person]);
   await recordActivity(db,by,{board:row.id,kind:'board.created',after:{name,visibility,fromTemplate:source.id,cards:keepCards}});
   // Its labels, each the template's by name and colour, in the order they were made.
   /** @type {Map<string,string>} */
   const labels=new Map();
   // Each made when its own was, to the microsecond, in Postgres (a JavaScript Date would round it), so they keep their order.
   for(const label of await db.query('select id from plan_board.labels where board_id=$1 order by created_at,id',[source.id])) {
    const [made]=await db.query(`insert into plan_board.labels(company_id,board_id,name,colour,created_by,created_at)
     select company_id,$2,name,colour,$3,created_at from plan_board.labels where id=$1 returning id`,[label.id,row.id,by.person]);
    labels.set(label.id,made.id);
   }
   for(const list of await db.query('select id from plan_board.lists where board_id=$1 and archived_at is null order by pinned desc,position,created_at,id',[source.id])) {
    const [copy]=await db.query(`insert into plan_board.lists as l(company_id,board_id,name,position,colour,collapsed,pinned,card_limit,created_by)
     select company_id,$2,name,position,colour,collapsed,pinned,card_limit,$3 from plan_board.lists where id=$1 returning ${listColumns}`,[list.id,row.id,by.person]);
    await recordActivity(db,by,{board:row.id,list:copy.id,kind:'list.created',after:{name:copy.name,position:copy.position,copiedFrom:list.id}});
    if(!keepCards) continue;
    // A mirror shows a card of another board, and has nothing of its own to start from: it stays behind.
    for(const original of await db.query('select id from plan_board.cards where list_id=$1 and archived_at is null and mirror_of is null order by position,created_at,id',[list.id])) {
     const [card]=await db.query(`insert into plan_board.cards as c(company_id,board_id,list_id,name,position,complete,description,template,created_by)
      select company_id,$2,$3,name,position,complete,description,template,$4 from plan_board.cards where id=$1 returning ${cardColumns}`,[original.id,row.id,copy.id,by.person]);
     await copyFiles(db,original.id,card.id,by.person);
     await db.query(`insert into plan_board.card_labels(company_id,board_id,card_id,label_id)
      select $1,$2,$3,t.made from plan_board.card_labels x join unnest($5::uuid[],$6::uuid[]) as t(was,made) on t.was=x.label_id where x.card_id=$4`,
     [by.company,row.id,card.id,original.id,[...labels.keys()],[...labels.values()]]);
     for(const checklist of await db.query('select id from plan_board.checklists where card_id=$1 order by position,created_at,id',[original.id])) {
      const [made]=await db.query(`insert into plan_board.checklists(company_id,board_id,card_id,name,position,created_by)
       select company_id,$2,$3,name,position,$4 from plan_board.checklists where id=$1 returning id`,[checklist.id,row.id,card.id,by.person]);
      await db.query(`insert into plan_board.checklist_items(company_id,board_id,checklist_id,name,position,checked,created_by)
       select company_id,$2,$3,name,position,checked,$4 from plan_board.checklist_items where checklist_id=$1`,[checklist.id,row.id,made.id,by.person]);
     }
     await recordActivity(db,by,{board:row.id,list:copy.id,card:card.id,kind:'card.created',after:{name:card.name,list:copy.id,position:card.position,copiedFrom:original.id}});
    }
   }
   return boardOf(row,roleOn(by,'admin'));
  }),
});
