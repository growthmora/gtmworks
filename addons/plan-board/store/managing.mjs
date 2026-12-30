import { agentRole } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { boardFor, idOf, managedBoard, notFound } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { ruleStopped } from './automation.mjs';
import { withdrawAskedBy } from './comments.mjs';
import { boardChanged } from './board-menu.mjs';
import { listAdded, listChanged } from './lists.mjs';
import { origin, step } from './positions.mjs';

// "Manage this board" (#5563, ADR 0103): what a board's Admin lets one Agent do on that board beside a Member's acts. It is
// kept with the Agent's member row (members.manages_since and .manages_by) and read where the Agent's role is
// (access.mjs accessOf), after the board's lock and in the write's own transaction, so taking it back holds for a call
// already on its way. The Agent then makes, renames and moves the board's lists, changes its name, its description and
// how it shows (`changeable`), here, and makes its own buttons and rules and changes those (store/automation.mjs), which run as the Agent
// (store/rule-runs.mjs). It is no Admin: nothing else of a board is an act of it.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/**
 * What of the board an Agent that manages it changes, named one by one: a setting added to a board later is refused to
 * it until someone adds it here.
 */
export const changeable=Object.freeze(['name','description','showComplete','covers','cardCounts','cardAging']);
/** The fields a body asks to change, refused when one is none of `allowed`. @param {Record<string,unknown>} body @param {readonly string[]} allowed */
const askedOf=(body,allowed)=>{
 const asked=Object.keys(body).filter(field=>body[field]!==undefined);
 if(asked.some(field=>!allowed.includes(field))) throw new Refused(403,'notManaged');
 return asked;
};

/**
 * Every rule and button the Agent made on the board stopped, as it no longer manages it, in the transaction that ends
 * that: each says why in its log and on the board's activity, stays on the board, and does nothing until an Admin turns
 * it on, becoming its maker. What they asked of other Agents and no Run has started on yet is withdrawn.
 * @param {Connection} db @param {Asker} by @param {string} board @param {string} agent
 */
export async function managingEnded(db,by,board,agent) {
 for(const rule of await db.query('select id,board_id as board,name from plan_board.rules where board_id=$1 and maker=$2 and by_agent and enabled and stopped is null order by made_at,id for update',[board,agent]))
  await ruleStopped(db,{company:by.company,person:agent,agent,role:agentRole,page:by.page},rule,'agentNotManager');
 await withdrawAskedBy(db,board,agent);
}

/** @param {StoreFrame} frame */
export const managingStore=({inCompany})=>({

  /**
   * An Agent of the board let manage it, or no longer (`on`), by one of the board's Admins in their own session: by no
   * Agent, for itself or for another, and by no rule. An Observer Agent is refused until it is a Member, and a person
   * always. Each is an activity entry; what it already is writes nothing.
   * @param {Asker} by @param {string} boardId @param {string} agentId @param {{on?:unknown}} body
   */
  setManages:(by,boardId,agentId,body)=>inCompany(by,async db=>{
   if(by.agent||by.rule||by.role===agentRole) throw new Refused(403,'adminOnly');
   const access=await boardFor(db,by,boardId,'admin');
   if(typeof body.on!=='boolean') throw new Refused(400,'managesInvalid');
   const [member]=await db.query(`select m.person_id as id,m.role,m.manages_since is not null as manages,g.agent_id is not null as agent
    from plan_board.members m left join plan_board.agents g on g.agent_id=m.person_id and g.company_id=$3
    where m.board_id=$1 and m.person_id=$2`,[access.id,idOf(agentId),by.company]);
   if(!member) throw notFound();
   if(!member.agent) throw new Refused(400,'managesAgentsOnly');
   if(body.on&&member.role!=='member') throw new Refused(409,'managesMembersOnly');
   if(member.manages!==body.on) {
    await db.query(`update plan_board.members set manages_since=case when $3 then now() end,manages_by=case when $3 then $4::uuid end where board_id=$1 and person_id=$2`,
     [access.id,member.id,body.on,by.person]);
    await recordActivity(db,by,{board:access.id,kind:body.on?'member.manages_given':'member.manages_taken',after:{person:member.id}});
    if(!body.on) await managingEnded(db,by,access.id,member.id);
   }
   return {id:member.id,manages:body.on};
  }),

  /** A list an Agent that manages the board makes at its end. @param {Asker} by @param {string} boardId @param {Record<string,unknown>} body */
  managedList:(by,boardId,body)=>inCompany(by,async db=>{
   const board=await managedBoard(db,by,boardId);
   askedOf(body,['name']);
   return listAdded(db,by,board.id,body);
  }),

  /**
   * One change an Agent that manages the board makes to one of its open lists: its `name`, or its place on the same board,
   * `after` another of its lists or first (`after` null). @param {Asker} by @param {string} listId @param {Record<string,unknown>} body
   */
  managedListChange:(by,listId,body)=>inCompany(by,async db=>{
   const [found]=await db.query('select board_id as board from plan_board.lists where id=$1 and company_id=$2 and archived_at is null',[idOf(listId),by.company]);
   if(!found) throw notFound();
   const board=await managedBoard(db,by,found.board);
   // Moved to another board while this waited for the lock: the permission read is not that board's.
   if(!(await db.query('select 1 from plan_board.lists where id=$1 and board_id=$2',[idOf(listId),board.id])).length) throw new Refused(409,'changed');
   const asked=askedOf(body,['name','after']);
   if(asked.length!==1) throw new Refused(400,'oneChange');
   if(asked[0]==='name') return listChanged(db,by,listId,{name:body.name});
   const others=await db.query('select id,position from plan_board.lists where board_id=$1 and archived_at is null and id<>$2 order by position,created_at,id',[board.id,idOf(listId)]);
   const before=body.after===null?-1:others.findIndex(list=>typeof body.after==='string'&&list.id===body.after.toLowerCase());
   if(body.after!==null&&before<0) throw new Refused(400,'listInvalid');
   const low=others[before]?.position, high=others[before+1]?.position;
   const position=low===undefined?high===undefined?origin:high/2:high===undefined?low+step:(low+high)/2;
   return listChanged(db,by,listId,{position});
  }),

  /** One change an Agent that manages the board makes to how it shows (`changeable`). @param {Asker} by @param {string} boardId @param {Record<string,unknown>} body */
  managedBoardChange:(by,boardId,body)=>inCompany(by,async db=>{
   const board=await managedBoard(db,by,boardId);
   const asked=askedOf(body,changeable);
   if(asked.length!==1) throw new Refused(400,'oneChange');
   return boardChanged(db,by,board,asked[0],body);
  }),
});
