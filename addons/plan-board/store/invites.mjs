import { randomBytes } from 'node:crypto';
import { guest } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { accessOf, actingRole, boardFor, cappedRole, idOf, notFound, roleOf, roleRefused } from './access.mjs';
import { recordActivity } from './activity.mjs';

// Joining a board (#1370, #1701): its invite link, opened and joined by, and the requests to join it, asked and answered.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** A new invite link's address: 32 random bytes, as a URL writes them. */
const newToken=()=>randomBytes(32).toString('base64url');

/** @param {StoreFrame} frame */
export const invitesStore=({inCompany})=>({

  /**
   * The board's invite link, made by an Admin with the role it gives (Member or Observer), or its role changed. Its
   * address stays while it lives. @param {Asker} by @param {string} boardId @param {{role?:unknown}} body
   */
  setLink:(by,boardId,body)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'admin');
   const role=roleOf(body.role,['member','observer']);
   const [was]=await db.query('select token,role from plan_board.invite_links where board_id=$1',[access.id]);
   if(was?.role===role) return was;
   const [link]=await db.query(`insert into plan_board.invite_links(company_id,board_id,token,role,made_by) values($1,$2,$3,$4,$5)
    on conflict (board_id) do update set role=excluded.role returning token,role`,[by.company,access.id,newToken(),role,by.person]);
   await recordActivity(db,by,{board:access.id,kind:'link.made',before:was?{role:was.role}:null,after:{role}});
   return link;
  }),
  /** The board's invite link deleted by an Admin: its address leads nowhere from now on. @param {Asker} by @param {string} boardId */
  deleteLink:(by,boardId)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'admin');
   const [gone]=await db.query('delete from plan_board.invite_links where board_id=$1 returning role',[access.id]);
   if(!gone) throw notFound();
   await recordActivity(db,by,{board:access.id,kind:'link.deleted',before:{role:gone.role}});
   return {};
  }),

  /**
   * What an invite link of the Company leads to: the board's name and the role it gives the person who opened it (a
   * Viewer of the Company an Observer), whether they are on it already and whether it is closed; the missing page for an address that is
   * no live link. @param {Asker} by @param {string} token
   */
  invitation:(by,token)=>inCompany(by,async db=>{
   const [link]=await db.query(`select l.board_id as board,b.name,l.role,m.role as member,b.closed_at is not null as closed from plan_board.invite_links l join plan_board.boards b on b.id=l.board_id
    left join plan_board.members m on m.board_id=l.board_id and m.person_id=$3::uuid where l.token=$1 and l.company_id=$2`,[String(token),by.company,by.person||null]);
   if(!link||!by.person||by.role===guest) throw notFound();
   return {board:link.board,name:link.name,role:actingRole(by.role,link.role),member:Boolean(link.member),closed:link.closed};
  }),
  /**
   * The person joins a board by its invite link, with the role it gives (a Viewer of the Company as an Observer). One
   * already on it keeps their role. @param {Asker} by @param {string} token
   */
  join:(by,token)=>inCompany(by,async db=>{
   const linked='select board_id as board,role from plan_board.invite_links where token=$1 and company_id=$2';
   const [found]=await db.query(linked,[String(token),by.company]);
   // A board's invite link is the Company's Members' alone (#1370); a Guest is invited by an Admin (#1371).
   if(!found||!by.person||by.role===guest) throw notFound();
   const [locked]=await db.query('select closed_at from plan_board.boards where id=$1 for update',[found.board]);
   // Deleted since its link was read.
   if(!locked) throw notFound();
   db.took(found.board);
   // A closed board takes no one new by its link until it is reopened.
   if(locked.closed_at) throw new Refused(409,'boardClosed');
   // Read again under the board's lock: a link deleted or given another role while this waited is the one there is now.
   const [link]=await db.query(linked,[String(token),by.company]);
   if(!link) throw notFound();
   const role=cappedRole(by.role,link.role);
   const [made]=await db.query(`insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,$4,$3)
    on conflict (board_id,person_id) do nothing returning role`,[by.company,link.board,by.person,role]);
   if(made) {
    await db.query('delete from plan_board.join_requests where board_id=$1 and person_id=$2',[link.board,by.person]);
    await recordActivity(db,by,{board:link.board,kind:'member.joined',after:{person:by.person,role}});
   }
   return {board:link.board};
  }),

  /**
   * A Member of the Company asks to be on a board they are not on, the board's Admins to answer. A private board can
   * be asked by its address, with nothing of it shown. @param {Asker} by @param {string} boardId
   */
  ask:(by,boardId)=>inCompany(by,async db=>{
   if(!by.person||by.role===guest) throw notFound();
   const access=await accessOf(db,by,boardId,{lock:true});
   // Someone's Drawer is asked to join by nobody (#1394): it is the missing page to all but its owner.
   if(access.drawer) throw notFound();
   if(access.member) throw new Refused(409,'alreadyMember');
   // A closed board is asked to join once it is reopened.
   if(access.closed) throw new Refused(409,'boardClosed');
   const [asked]=await db.query(`insert into plan_board.join_requests(company_id,board_id,person_id) values($1,$2,$3)
    on conflict (board_id,person_id) do nothing returning person_id`,[by.company,access.id,by.person]);
   if(asked) await recordActivity(db,by,{board:access.id,kind:'join.asked',after:{person:by.person}});
   return {asked:true};
  }),
  /**
   * An Admin answers a request to join: approved with a role (a Viewer of the Company an Observer only), or declined.
   * @param {Asker} by @param {string} boardId @param {string} personId @param {{role?:unknown}|null} approved null declines
   */
  answer:(by,boardId,personId,approved)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'admin');
   const [asked]=await db.query(`select r.person_id as id,p.name,p.role as "companyRole" from plan_board.join_requests r
    left join plan_board.people p on p.person_id=r.person_id and p.company_id=$3 where r.board_id=$1 and r.person_id=$2`,[access.id,idOf(personId),by.company]);
   if(!asked) throw notFound();
   if(!approved) {
    await db.query('delete from plan_board.join_requests where board_id=$1 and person_id=$2',[access.id,asked.id]);
    await recordActivity(db,by,{board:access.id,kind:'join.declined',before:{person:asked.id}});
    return {id:asked.id};
   }
   // One who has since left the Company can no longer be put on its board.
   if(!asked.companyRole) throw new Refused(404,'noSuchPerson');
   const role=roleOf(approved.role);
   if(cappedRole(asked.companyRole,role)!==role) throw roleRefused(asked.companyRole);
   await db.query('delete from plan_board.join_requests where board_id=$1 and person_id=$2',[access.id,asked.id]);
   await db.query(`insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,$4,$5)
    on conflict (board_id,person_id) do nothing`,[by.company,access.id,asked.id,role,by.person]);
   await recordActivity(db,by,{board:access.id,kind:'member.added',after:{person:asked.id,role}});
   return {id:asked.id,name:asked.name,role,companyRole:asked.companyRole};
  }),
});
