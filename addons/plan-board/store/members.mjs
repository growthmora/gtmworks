import { agentRole, guest, uuid } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { foldedSql, likes, nameOrder } from '../public/folded.mjs';
import { askedAs } from '../public/meant.mjs';
import { accessOf, actingRole, boardFor, cappedRole, guestLock, idOf, mayAdd, notFound, personAsking, readBoard, readsBoardOf, roleOf, roleRefused, sharedUsername, withUsername } from './access.mjs';
import { recordActivity, mirrorsOfBoard } from './activity.mjs';
import { withdrawAgentAsked } from './comments.mjs';
import { managingEnded } from './managing.mjs';

// Who is on a board (#1370, #1701): its members, the people a member is invited from, added, given a role and removed.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** The most people, and the most Agents, offered for what is typed; the page says when there may be more (page/sharing.js). */
const mostInvited=100;
/**
 * The board, locked unless `lock` is false, when the person may add and remove its members (mayAdd).
 * @param {Connection} db @param {Asker} by @param {string} id @param {{lock?:boolean}} [options]
 */
const adderBoard=async(db,by,id,{lock=true}={})=>{
 const access=await readBoard(db,by,id,{lock});
 // Who may change the board is told it is closed; anyone else that adding members is not theirs (#1370's word).
 if(access.closed&&(access.role==='admin'||access.role==='member')) throw new Refused(409,'boardClosed');
 if(!mayAdd(access)) throw new Refused(403,'adminOnly');
 return access;
};
/**
 * A person of the Company, by their id or by their email typed whole, with their Role in the Company ('guest' for a Guest
 * of it, #1371); refused when the Company has nobody so, whom an Admin invites as a Guest instead (inviteGuest). A Guest
 * names one by email alone, as nobody of the Company is offered to them (`invitable`, #4452).
 * @param {Connection} db @param {Asker} by @param {{person?:unknown,email?:unknown}} body @returns {Promise<{id:string,name:string,companyRole:string}>}
 */
async function personOf(db,by,body) {
 // One of the Company's Agents shown to the person adding it (#3421, ADR 0068 item 1): it joins as itself, its standing
 // `agent`, never a Guest and never a Company Member.
 if(typeof body.agent==='string'&&uuid.test(body.agent)) {
  const [agent]=await db.query(`select a.agent_id as id,a.name,'agent' as "companyRole" from plan_board.agents a
   join plan_board.agent_picks k on k.agent_id=a.agent_id and k.person_id=$3 where a.agent_id=$1 and a.company_id=$2`,[body.agent.toLowerCase(),by.company,by.person]);
  if(!agent) throw new Refused(404,'noSuchAgent');
  return agent;
 }
 const [found]=typeof body.person==='string'&&uuid.test(body.person)&&by.role!==guest
  ?await db.query('select person_id as id,name,role as "companyRole" from plan_board.people where person_id=$1 and company_id=$2',[body.person.toLowerCase(),by.company])
  :typeof body.email==='string'&&body.email.trim()
   ?await db.query('select person_id as id,name,role as "companyRole" from plan_board.people where email=lower($1) and company_id=$2',[body.email.trim(),by.company])
   :[];
 if(!found) throw new Refused(404,'noSuchPerson');
 return found;
}
/**
 * Whether the board would be left with no member who acts as its Admin if this person stopped being one: a member still
 * in the Company who acts as Admin (actingRole) counts, so a Company Administrator on it whatever they were given, and a
 * Viewer never. @param {Connection} db @param {Asker} by @param {string} board @param {string} person
 */
const lastAdmin=async(db,by,board,person)=>{
 const admins=(await db.query(`select m.person_id from plan_board.members m join plan_board.people p on p.person_id=m.person_id and p.company_id=$2
  where m.board_id=$1 and (p.role='owner' or (m.role='admin' and p.role not in ('viewer','guest')))`,[board,by.company])).map(row=>row.person_id);
 return admins.length===1&&admins[0]===person;
};

/**
 * A member's standing, in SQL, for a row `m` of plan_board.members with `p` its row of plan_board.people and `g` of
 * plan_board.agents, both left joined: their Role in the Company, or `agent` for an Agent (#3421).
 */
const memberStanding=`coalesce(p.role,case when g.agent_id is not null then '${agentRole}' end)`;

/** @param {StoreFrame} frame */
export const membersStore=({inCompany})=>({

  // ---------- who is on a board, and who may see it (#1370) ----------

  /**
   * The board's people as anyone who reads it sees them: its members with their role (an Administrator's or a Viewer's
   * as it acts), its visibility and the asker's own standing. Its Admins see too its invite link and the requests to join.
   * @param {Asker} by @param {string} boardId
   */
  members:(by,boardId)=>inCompany(by,async db=>{
   const access=await readBoard(db,by,boardId);
   // An Agent on the board (#3421) is listed beside its people, with its own name, its face's colour and whether it
   // manages the board (#5563).
   // A person with a photo is marked so (#3420). One removed from the Company since is no one's to list or change: their
   // place on the board is kept beside it, and is theirs again if they come back.
   const members=(await db.query(`select m.person_id as id,coalesce(p.name,g.name,'') as name,m.role,m.manages_since as manages,(select b.name from plan_board.people b where b.person_id=m.manages_by and b.company_id=$2) as "managesBy",${memberStanding} as "companyRole",
    case when g.agent_id is null then null else g.colour end as colour,p.photo is not null as photo,${!by.person||by.role===guest?'null':sharedUsername} as username from plan_board.members m
    left join plan_board.people p on p.person_id=m.person_id and p.company_id=$2 left join plan_board.agents g on g.agent_id=m.person_id and g.company_id=$2
    where m.board_id=$1 and (p.person_id is not null or g.agent_id is not null)
    order by m.added_at,m.person_id`,[access.id,by.company]))
    .map(withUsername).map(({colour,photo,manages,managesBy,...row})=>({...row,role:actingRole(row.companyRole,row.role),...row.companyRole===agentRole
     // Who let it, and when, is its Admins' to read.
     ?{agent:true,colour,manages:Boolean(manages),...manages&&access.role==='admin'?{managing:{by:managesBy??null,at:new Date(manages).toISOString()}}:{}}:photo?{photo:true}:{}}));
   const [asked]=by.person?await db.query('select 1 from plan_board.join_requests where board_id=$1 and person_id=$2',[access.id,by.person]):[];
   const answer={visibility:access.visibility,members,you:{id:by.person||null,role:access.role,member:access.member,asked:Boolean(asked),mayAdd:mayAdd(access)}};
   if(access.role!=='admin') return answer;
   const [link]=await db.query('select token,role from plan_board.invite_links where board_id=$1',[access.id]);
   const requests=await db.query(`select r.person_id as id,p.name,${by.role===guest?'null':sharedUsername} as username,p.role as "companyRole",r.asked_at as "askedAt" from plan_board.join_requests r
    join plan_board.people p on p.person_id=r.person_id and p.company_id=$2 where r.board_id=$1 order by r.asked_at,r.person_id`,[access.id,by.company]);
   return {...answer,link:link??null,requests:requests.map(withUsername)};
  }),

  /**
   * A face's photo (#3514): the name of a person's photo (public.people.photo, through plan_board.people), answered to a
   * reader who may see that person on the Plan board: themselves; a Member of the Company another Member of it, as
   * gtmworks's own photo route answers them; and anyone, a Guest included either way, who reads a board the person is a
   * member of or wrote a comment on, or on which they are a card's member while they still read it (a Guest taken off a
   * private board keeps their place on its cards, which no read shows, memberReads), so a Guest's face shows to the
   * board's other people and a Member's to a Guest. Anyone else, a visitor, and a person with no photo, is the missing page.
   * @param {Asker} by @param {string} personId @returns {Promise<string>}
   */
  facePhoto:(by,personId)=>inCompany(by,async db=>{
   const reader=personAsking(by), person=idOf(personId);
   const [row]=await db.query(`select o.photo from plan_board.people o where o.company_id=$1 and o.person_id=$3 and o.photo is not null
    and exists(select 1 from plan_board.people p where p.company_id=$1 and p.person_id=$2 and (p.person_id=o.person_id
     or (p.role<>'guest' and o.role<>'guest')
     or exists(select 1 from plan_board.boards pb where pb.company_id=$1 and ${readsBoardOf('pb.id')} and (
      exists(select 1 from plan_board.members bm where bm.board_id=pb.id and bm.person_id=o.person_id)
      or (exists(select 1 from plan_board.card_members cm where cm.board_id=pb.id and cm.person_id=o.person_id)
       and (o.role='owner' or (o.role<>'guest' and pb.visibility<>'private')))
      or exists(select 1 from plan_board.comments c where c.board_id=pb.id and c.person_id=o.person_id)))))`,[by.company,reader,person]);
   if(typeof row?.photo!=='string') throw notFound();
   return row.photo;
  },{snapshot:true}),

  /**
   * People of the Company a board Admin may invite, at most `mostInvited` and as many Agents: not on the board yet, whose name holds what was typed, or whose
   * email is what was typed, whole. Each comes with their Role in the Company, so a Viewer is offered Observer alone.
   * Nobody's email is answered back. A Guest whom the board lets add members is offered nobody: the Company's people are
   * not theirs to know (#4452), and they add someone by an email they already have, typed whole.
   * @param {Asker} by @param {string} boardId @param {string} typed
   */
  invitable:(by,boardId,typed)=>inCompany(by,async db=>{
   const access=await adderBoard(db,by,boardId);
   const said=typed.replace(/\s+/g,' ').trim();
   if(!said||by.role===guest) return [];
   return askedAs(said,async words=>{
   const people=await db.query(`select p.person_id as id,p.name,${sharedUsername} as username,p.role as "companyRole" from plan_board.people p where p.company_id=$2
    and not exists(select 1 from plan_board.members m where m.board_id=$1 and m.person_id=p.person_id)
    and (${foldedSql('p.name')} like all($4::text[]) or p.email=lower($3)) order by ${nameOrder('p.name')},p.person_id limit ${mostInvited}`,[access.id,by.company,words,likes(words)]);
   // And the Company's Agents shown to the person adding (#3421, ADR 0033 item 5), whose name holds what was typed: an
   // Agent joins as a Member or an Observer, never an Admin.
   const agents=await db.query(`select a.agent_id as id,a.name,'${agentRole}' as "companyRole",true as agent,a.colour from plan_board.agent_picks k
    join plan_board.agents a on a.agent_id=k.agent_id and a.company_id=$2 where k.person_id=$4
    and not exists(select 1 from plan_board.members m where m.board_id=$1 and m.person_id=a.agent_id)
    and ${foldedSql('a.name')} like all($3::text[]) order by ${nameOrder('a.name')},a.agent_id limit ${mostInvited}`,[access.id,by.company,likes(words),by.person]);
   return [...people.map(withUsername),...agents];
   },found=>!found.length);
  }),

  /**
   * A person of the Company put on the board by an Admin, by their id or email, with a role: a Viewer of the Company as
   * an Observer only. One who asked to join is answered so.
   * @param {Asker} by @param {string} boardId @param {{person?:unknown,email?:unknown,role?:unknown}} body
   */
  addMember:(by,boardId,body)=>inCompany(by,async db=>{
   await adderBoard(db,by,boardId,{lock:false});
   const role=roleOf(body.role);
   let person=await personOf(db,by,body);
   // A Guest is added holding their lock before the board's, the order their removal takes, and read again under it: a
   // removal under way ends first and they are no one to add, or it waits and finds this board among theirs.
   if(person.companyRole===guest) { await guestLock(db,person.id); person=await personOf(db,by,body); }
   const access=await adderBoard(db,by,boardId);
   // A Member who may add members (#1381) adds no Admin.
   if(role==='admin'&&access.role!=='admin') throw new Refused(403,'adminOnly');
   if(cappedRole(person.companyRole,role)!==role) throw roleRefused(person.companyRole);
   const [made]=await db.query(`insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,$4,$5)
    on conflict (board_id,person_id) do nothing returning person_id`,[by.company,access.id,person.id,role,by.person]);
   if(!made) throw new Refused(409,'alreadyMember');
   await db.query('delete from plan_board.join_requests where board_id=$1 and person_id=$2',[access.id,person.id]);
   await recordActivity(db,by,{board:access.id,kind:'member.added',after:{person:person.id,role}});
   return {id:person.id,name:person.name,role,companyRole:person.companyRole};
  }),

  /**
   * A member's role changed by an Admin; a Company Viewer is an Observer only, and the board keeps one Admin at least.
   * @param {Asker} by @param {string} boardId @param {string} personId @param {{role?:unknown}} body
   */
  changeMember:(by,boardId,personId,body)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'admin');
   const role=roleOf(body.role);
   const [member]=await db.query(`select m.person_id as id,m.role,${memberStanding} as "companyRole" from plan_board.members m
    left join plan_board.people p on p.person_id=m.person_id and p.company_id=$3
    left join plan_board.agents g on g.agent_id=m.person_id and g.company_id=$3 where m.board_id=$1 and m.person_id=$2`,[access.id,idOf(personId),by.company]);
   if(!member) throw notFound();
   if(cappedRole(member.companyRole,role)!==role) throw roleRefused(member.companyRole);
   if(member.role===role) return {id:member.id,role};
   if(member.role==='admin'&&await lastAdmin(db,by,access.id,member.id)) throw new Refused(409,'lastAdmin');
   // An Agent made an Observer manages the board no more (#5563): the permission is a Member's.
   await db.query("update plan_board.members set role=$3,manages_since=case when $3='member' then manages_since end,manages_by=case when $3='member' then manages_by end where board_id=$1 and person_id=$2",[access.id,member.id,role]);
   await recordActivity(db,by,{board:access.id,kind:'member.role',before:{person:member.id,role:member.role},after:{person:member.id,role}});
   if(member.companyRole===agentRole&&role!=='member') await managingEnded(db,by,access.id,member.id);
   return {id:member.id,role};
  }),

  /**
   * A member taken off the board: by an Admin, or by themselves, leaving it. The board keeps one Admin at least.
   * @param {Asker} by @param {string} boardId @param {string} personId
   */
  removeMember:(by,boardId,personId)=>inCompany(by,async db=>{
   const leaving=Boolean(by.person)&&idOf(personId)===by.person;
   const access=leaving?await accessOf(db,by,boardId,{lock:true}):await adderBoard(db,by,boardId);
   if(leaving&&!access.member) throw notFound();
   // Nobody leaves a closed board either: it is kept as it was closed until it is reopened.
   if(leaving&&access.closed) throw new Refused(409,'boardClosed');
   const [member]=await db.query(`select m.person_id as id,m.role,${memberStanding} as "companyRole" from plan_board.members m
    left join plan_board.people p on p.person_id=m.person_id and p.company_id=$3
    left join plan_board.agents g on g.agent_id=m.person_id and g.company_id=$3 where m.board_id=$1 and m.person_id=$2`,[access.id,idOf(personId),by.company]);
   if(!member) throw notFound();
   // A Member who may remove members (#1381) removes no one who acts as Admin.
   if(!leaving&&access.role!=='admin'&&actingRole(member.companyRole,member.role)==='admin') throw new Refused(403,'adminOnly');
   if(member.role==='admin'&&await lastAdmin(db,by,access.id,member.id)) throw new Refused(409,'lastAdmin');
   await db.query('delete from plan_board.members where board_id=$1 and person_id=$2',[access.id,member.id]);
   // Who reads the board changed: the boards showing a card of it as a mirror read again once this commits (#1688).
   await mirrorsOfBoard(db,access.id);
   await recordActivity(db,by,leaving?{board:access.id,kind:'member.left',before:{person:member.id,role:member.role}}
    :{board:access.id,kind:'member.removed',before:{person:member.id,role:member.role}});
   // An Agent off the board manages it no more, and a Run another Agent's rule asked of it there is not started (#5563).
   if(member.companyRole===agentRole) { await managingEnded(db,by,access.id,member.id); await withdrawAgentAsked(db,access.id,member.id); }
   return {id:member.id};
  }),
});
