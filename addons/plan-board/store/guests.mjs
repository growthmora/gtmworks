import { createHash, randomBytes } from 'node:crypto';
import { guest } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { boardFor, guestLock, idOf, notFound, roleOf } from './access.mjs';
import { recordActivity } from './activity.mjs';

// Guests from outside the Company (#1371, #1701): invited by email, settled on their boards when they arrive, listed for
// a Company Administrator and removed.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** An email as typed for a Guest's invitation: whole, one @ and a dot after it, at most 120 characters, kept lower case. @param {unknown} value */
function emailOf(value) {
 const email=typeof value==='string'?value.trim().toLowerCase():'';
 if(email.length>120||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Refused(400,'emailInvalid');
 return email;
}
/** The way gtmworks's invite links are made (lib/company-link.mjs): 256 random bits written in hex, of which only the sha256 is kept. */
const newLinkSecret=()=>randomBytes(32).toString('hex');
const linkHash=(/** @type {string} */ secret)=>createHash('sha256').update(secret).digest('hex');

/**
 * A Guest invited to a board the transaction holds locked as its Admin (#1371), or brought in with a board (#1398): a
 * person who is nobody in the Company, by their email, as a Member or an Observer (never an Admin). gtmworks makes a
 * Guest link for it (public.plan_board_guest_link), and the board and role it gives are kept here until it is claimed;
 * an activity entry for the board's Admins. The link's address is answered once, to be copied, and kept nowhere.
 * @param {import('./frame.mjs').Connection} db @param {Asker} by @param {string} board @param {{email?:unknown,role?:unknown}} body
 * @returns {Promise<{email:string,role:string,link:string,id:string}>} `id` the link's own, which the import waits on
 */
export async function guestInvited(db,by,board,body) {
 if(body.role==='admin') throw new Refused(400,'guestNotAdmin');
 const role=roleOf(body.role,['member','observer']);
 const email=emailOf(body.email);
 const [known]=await db.query('select 1 from plan_board.people where email=$1 and company_id=$2',[email,by.company]);
 if(known) throw new Refused(409,'personInCompany');
 const secret=newLinkSecret();
 let link;
 try { [{link}]=await db.query('select public.plan_board_guest_link($1,$2,$3,$4) as link',[by.company,by.person,email,linkHash(secret)]); }
 catch(error) { if(/** @type {{code?:string}} */(error).code==='42501') throw new Refused(403,'adminOnly'); throw error; }
 await db.query('insert into plan_board.guest_invitations(link_id,company_id,board_id,role,email,made_by) values($1,$2,$3,$4,$5,$6)',[link,by.company,board,role,email,by.person]);
 await recordActivity(db,by,{board,kind:'guest.invited',after:{email,role}});
 return {email,role,link:`/join#code=${secret}`,id:link};
}

/** @param {StoreFrame} frame */
export const guestsStore=({inCompany})=>({

  // ---------- Guests from outside the Company (#1371) ----------

  /**
   * A person who is nobody in the Company invited to the board by an Admin, by their email, as a Member or an Observer
   * (never an Admin): gtmworks makes a Guest link for it (public.plan_board_guest_link), and the board and role it gives
   * are kept here until it is claimed. The link's address is answered once, to be copied, and kept nowhere.
   * @param {Asker} by @param {string} boardId @param {{email?:unknown,role?:unknown}} body
   */
  inviteGuest:(by,boardId,body)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'admin');
   const {email,role,link}=await guestInvited(db,by,access.id,body);
   return {email,role,link};
  }),

  /**
   * A Guest arrives: every board a Guest link they claimed was made for that they are not on yet, they are put on with
   * the role it gives, each in that board's activity as their joining. Asked on each of their requests, before it is
   * answered, so they land on their boards. @param {Asker} by
   */
  arrived:by=>inCompany(by,async db=>{
   if(by.role!==guest||!by.person) return [];
   await guestLock(db,by.person);
   // A board they were on before their Guest standing began (as a Member of the Company since removed) is not theirs as a
   // Guest: they are taken off it, and are on the boards they were invited to or added to as a Guest alone.
   // The start is compared in the database alone: read into JavaScript it would lose its microseconds.
   const since=`(select g.guest_since from plan_board.people g where g.person_id=$1 and g.company_id=$2 and g.role='guest')`;
   const [standing]=await db.query(`select ${since} is not null as guest`,[by.person,by.company]);
   if(!standing.guest) return [];
   const stale=await db.query(`select board_id as board from plan_board.members where person_id=$1 and company_id=$2 and added_at<${since} order by board_id`,[by.person,by.company]);
   for(const {board} of stale) {
    await db.query('select id from plan_board.boards where id=$1 for update',[board]);
    db.took(board);
    const [gone]=await db.query(`delete from plan_board.members where board_id=$3 and person_id=$1 and company_id=$2 and added_at<${since} returning role`,[by.person,by.company,board]);
    if(gone) await recordActivity(db,by,{board,kind:'member.removed',before:{person:by.person,role:gone.role,guest:true}});
   }
   // So is an invitation claimed in an earlier standing of theirs and never settled (they became a Member before they
   // arrived): it goes, and only those claimed in this standing put them on a board.
   await db.query(`delete from plan_board.guest_invitations i using plan_board.guest_links l
    where l.id=i.link_id and l.used_by=$1 and i.company_id=$2 and l.used_at<${since}`,[by.person,by.company]);
   const waiting=await db.query(`select i.link_id as link,i.board_id as board,i.role from plan_board.guest_invitations i join plan_board.guest_links l on l.id=i.link_id
    where l.used_by=$1 and i.company_id=$2 order by i.board_id,i.made_at`,[by.person,by.company]);
   const joined=[];
   for(const one of waiting) {
    await db.query('select id from plan_board.boards where id=$1 for update',[one.board]);
    db.took(one.board);
    // Read again under the board's lock: one taken by a request beside this one is gone.
    const [still]=await db.query('delete from plan_board.guest_invitations where link_id=$1 returning role',[one.link]);
    if(!still) continue;
    const [made]=await db.query(`insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,$4,$3)
     on conflict (board_id,person_id) do nothing returning role`,[by.company,one.board,by.person,still.role]);
    // What a board brought in holds of theirs (#1398) becomes theirs with the invitation it was waiting on: the comments
    // they wrote, under their name until now, and the Plan cards they were on.
    await db.query('update plan_board.comments set person_id=$2,author_name=null,author_link=null where author_link=$1 and board_id=$3',[one.link,by.person,one.board]);
    await db.query(`with waiting as (delete from plan_board.import_card_guests where link_id=$1 and board_id=$3 returning company_id,board_id,card_id)
     insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by) select company_id,board_id,card_id,$2,$2 from waiting on conflict do nothing`,[one.link,by.person,one.board]);
    if(!made) continue;
    await recordActivity(db,by,{board:one.board,kind:'member.joined',after:{person:by.person,role:still.role,guest:true}});
    joined.push(one.board);
   }
   return joined;
  }),

  /**
   * The Company's Guests, for a Company Administrator: each with the boards they are on and their role there.
   * @param {Asker} by
   */
  guests:by=>inCompany(by,async db=>{
   if(by.role!=='owner') throw new Refused(403,'adminOnly');
   const guests=await db.query(`select p.person_id as id,p.name from plan_board.people p where p.company_id=$1 and p.role='guest' order by p.name,p.person_id`,[by.company]);
   const boards=await db.query(`select m.person_id as person,b.id,b.name,m.role from plan_board.members m join plan_board.boards b on b.id=m.board_id
    where m.company_id=$1 and m.person_id=any($2::uuid[]) order by b.made_at,b.id`,[by.company,guests.map(one=>one.id)]);
   return guests.map(one=>({...one,boards:boards.filter(board=>board.person===one.id).map(({id,name,role})=>({id,name,role}))}));
  }),

  /**
   * A Guest removed by a Company Administrator: taken off every board of the Company, each in that board's activity, and
   * their Guest standing ended in gtmworks in the same transaction (public.plan_board_end_guest), so the gate lets them in
   * nowhere and closes their sockets. @param {Asker} by @param {string} personId
   */
  removeGuest:(by,personId)=>inCompany(by,async db=>{
   if(by.role!=='owner') throw new Refused(403,'adminOnly');
   const [found]=await db.query(`select person_id as id,email from plan_board.people where person_id=$1 and company_id=$2 and role='guest'`,[idOf(personId),by.company]);
   if(!found) throw notFound();
   // Arrivals for them wait until this ends, so none adds a board after the boards are read here.
   await guestLock(db,found.id);
   const on=await db.query('select board_id as board from plan_board.members where person_id=$1 and company_id=$2 order by board_id',[found.id,by.company]);
   for(const {board} of on) {
    await db.query('select id from plan_board.boards where id=$1 for update',[board]);
    db.took(board);
    const [gone]=await db.query('delete from plan_board.members where board_id=$1 and person_id=$2 returning role',[board,found.id]);
    if(gone) await recordActivity(db,by,{board,kind:'member.removed',before:{person:found.id,role:gone.role,guest:true}});
   }
   // Invitations still waiting for them, by a link they claimed or one sent to their email, go too: gtmworks cancels those
   // links with the standing, and a later Guest link puts them on its own board alone.
   await db.query(`delete from plan_board.guest_invitations where company_id=$1
    and (email=$2 or link_id in (select id from plan_board.guest_links where used_by=$3))`,[by.company,found.email,found.id]);
   // Made a Member while this ran, they are no Guest to remove: the refusal rolls back every board taken from them here.
   try { await db.query('select public.plan_board_end_guest($1,$2,$3)',[by.company,found.id,by.person]); }
   catch(error) {
    const code=/** @type {{code?:string}} */(error).code;
    if(code==='42501') throw new Refused(403,'adminOnly');
    if(code==='P0002') throw notFound();
    throw error;
   }
   return {id:found.id};
  }),
});
