import { guest, uuid, visitor } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { askerReads, lockedCard, memberReads, personAsking, roleWith } from './access.mjs';
import { addOne, changeOne } from './cards.mjs';
import { claimKey, keptFor } from './request-keys.mjs';
import { requestOf } from './rows.mjs';

// What a whiteboard asks of the Plan board (#5053, ADR 0092): where a person may add a Plan card, a card made of a node, and
// how the cards nodes are joined to are going, each as the person who asks may read it. A whiteboard keeps a card's id alone.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** @typedef {{id:string,state:'gone'|'closed'}|{id:string,state:'found',name:string,list:string,complete:boolean,completed?:{at:string,by:{id:string,name:string|null,agent:boolean}},people:{id:string,name:string|null,agent:boolean}[]}} Joined */

/** The most cards one read names: more than a whiteboard's nodes may be joined to is asked in parts. */
export const mostJoined=500;

/** @param {StoreFrame} frame */
export const whiteboardsStore=({inCompany})=>({
 /**
  * The boards the person may add a Plan card to, each with its open lists in their order; none for whoever only reads.
  * @param {Asker} by @returns {Promise<{id:string,name:string,lists:{id:string,name:string}[]}[]>}
  */
 cardPlaces:by=>inCompany(by,async db=>{
  personAsking(by);
  const boards=await db.query(`select o.id,o.name,o.visibility,o.company_editing as "companyEditing",m.role as member,
   coalesce((select json_agg(json_build_object('id',l.id,'name',l.name) order by l.position,l.id) from plan_board.lists l where l.board_id=o.id and l.archived_at is null),'[]'::json) as lists
   from plan_board.boards o left join plan_board.members m on m.board_id=o.id and m.person_id=$2
   where o.company_id=$1 and o.closed_at is null and not o.template and ${askerReads('o.id')} order by lower(o.name),o.id`,[by.company,by.person]);
  return boards.filter(board=>['admin','member'].includes(roleWith(by,board.member,board)??'')).map(({id,name,lists})=>({id,name,lists}));
 },{snapshot:true}),

 /**
  * A Plan card with its name and its description, at the end of a list, once for the person's key: a repeat answers the card
  * the first made. @param {Asker} by @param {{list?:unknown,name?:unknown,description?:unknown,request?:unknown}} body
  */
 cardOnce:(by,body)=>inCompany(by,async db=>{
  const person=personAsking(by); const request=requestOf(body.request);
  if(!request) throw new Refused(400,'requestInvalid');
  if(body.description!==undefined&&typeof body.description!=='string') throw new Refused(400,'descriptionInvalid');
  if(typeof body.list!=='string'||!uuid.test(body.list)) throw new Refused(400,'listInvalid');
  const key={table:'card_requests',company:by.company,owner:person,key:request};
  const {fresh,row}=await claimKey(db,key);
  if(!fresh&&row.card_id) { const card=await lockedCard(db,by,row.card_id,{may:'read',archived:'any'}); return {id:card.id,repeated:true}; }
  const made=await addOne(db,by,body.list,{name:body.name});
  if(body.description) await changeOne(db,by,made.id,{description:body.description});
  await keptFor(db,key,{card_id:made.id});
  return {id:made.id,repeated:false};
 }),

 /**
  * How these cards are going, all in one read: a card's name, its list, whether it is complete, by whom and when where its activity
  * says it (`completed`, #5243; an Agent's act is told as the Agent's), and who is on it; `gone` for
  * one archived, on an archived list or a closed board, or deleted; `closed`, with nothing of it, for one on a board the
  * person does not read. @param {Asker} by @param {unknown} asked @returns {Promise<Joined[]>}
  */
 joinedCards:(by,asked)=>inCompany(by,async db=>{
  if(!Array.isArray(asked)||asked.length>mostJoined||asked.some(id=>typeof id!=='string'||!uuid.test(id))) throw new Refused(400,'cardsInvalid');
  const person=personAsking(by); const ids=[...new Set(asked.map(id=>id.toLowerCase()))];
  const rows=ids.length?await db.query(`select c.id,c.name,l.name as list,c.complete,done.completed,(c.archived_at is not null or l.archived_at is not null or o.closed_at is not null) as gone,
   ${askerReads('c.board_id')} as reads,
   coalesce((select json_agg(json_build_object('id',m.person_id,'name',coalesce((select p.name from plan_board.people p where p.person_id=m.person_id and p.company_id=c.company_id),
     (select g.name from plan_board.agents g where g.agent_id=m.person_id and g.company_id=c.company_id)),
     'agent',exists(select 1 from plan_board.agents g where g.agent_id=m.person_id and g.company_id=c.company_id)) order by m.added_at,m.person_id)
    from plan_board.card_members m where m.card_id=c.id and ${memberReads('c')}),'[]'::json) as people
   from plan_board.cards c join plan_board.lists l on l.id=c.list_id join plan_board.boards o on o.id=c.board_id
   left join lateral (select case when (a.after->>'complete')::boolean then json_build_object('at',a.at,'by',json_build_object('id',coalesce(a.agent_id,a.person_id),
     'name',case when a.agent_id is null then coalesce((select p.name from plan_board.people p where p.person_id=a.person_id and p.company_id=a.company_id),
       (select g.name from plan_board.agents g where g.agent_id=a.person_id and g.company_id=a.company_id)) else (select g.name from plan_board.agents g where g.agent_id=a.agent_id and g.company_id=a.company_id) end,
     'agent',a.agent_id is not null or exists(select 1 from plan_board.agents g where g.agent_id=a.person_id and g.company_id=a.company_id))) end as completed
    from plan_board.activity a where a.card_id=c.id and a.kind='card.completed' order by a.id desc limit 1) done on c.complete
   where c.company_id=$1 and c.id=any($3::uuid[])`,[by.company,person,ids]):[];
  const found=new Map(rows.map(row=>[row.id,row]));
  return ids.map(id=>{
   const row=found.get(id);
   if(!row) return {id,state:'gone'};
   if(!row.reads) return {id,state:'closed'};
   return row.gone?{id,state:'gone'}:{id,state:'found',name:row.name,list:row.list,complete:row.complete,...row.completed?{completed:row.completed}:{},people:row.people};
  });
 },{snapshot:true}),
});
/** Whether a person of this standing is asked at all: a visitor of a public board reads no whiteboard. @param {Asker} by */
export const asksOfWhiteboards=by=>Boolean(by.person)&&by.role!==visitor&&by.role!==guest;
