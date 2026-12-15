import { agentRole, guest, hasDrawer, uuid, visitor } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { listColumns } from './rows.mjs';

// Who may read and change a board (#1370, #1371, #1381, #1701): a person's role on a board from their Role in the Company,
// its visibility and its settings, and the board, list or Plan card a change is about, read and locked for it.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./boards.mjs').Board} Board */
/** @typedef {import('./frame.mjs').Connection} Connection */
export const notFound=()=>new Refused(404,'notFound');
/** The person asking: anyone with a standing in the Company, a Guest included, no visitor; else the missing page. @param {import('./frame.mjs').Asker} by */
export const personAsking=by=>{ if(!by.person||by.role===visitor) throw notFound(); return by.person; };
/** An id from an address, or the missing page. @param {string} id */
export const idOf=id=>{ if(!uuid.test(id)) throw notFound(); return id.toLowerCase(); };
/**
 * Whether the person `p` (a row of plan_board.people) reads the board `board` names, in SQL (#1370): any board but a
 * private one, which only its members and the Company's Administrators read; a Guest reads the boards they are on alone
 * (#1371). The people a Plan card's members are picked from (#1372), and those an item's reminder may go to (#1663).
 * @param {string} board
 */
// A person's Drawer (#1394) is read by its owner alone, a Company Administrator's own included. A function declaration, so
// rows.mjs, which access.mjs imports, may build its columns from it as it loads.
export function readsBoardOf(board) { return `(exists(select 1 from plan_board.boards b where b.id=${board} and b.drawer_of=p.person_id and p.role not in ('viewer','guest'))
 or (not exists(select 1 from plan_board.boards b where b.id=${board} and b.drawer_of is not null)
 and (p.role='owner' or (p.role<>'guest' and exists(select 1 from plan_board.boards b where b.id=${board} and b.visibility<>'private'))
 or exists(select 1 from plan_board.members m where m.board_id=${board} and m.person_id=p.person_id))))`; }
/**
 * Whether the card member `m` (a row of plan_board.card_members) reads the board of the Plan card `card` names, an alias
 * of plan_board.cards other than `b`, `m` and `p`, in SQL (#1663, #1698). A person taken off a private board, or on a board
 * made private, keeps their place on its cards, and every read of a card's members, and its reminder, names only those
 * who read its board now: added back, they are on their cards again. @param {string} card
 */
export function memberReads(card) {
 return `(exists(select 1 from plan_board.people p where p.company_id=${card}.company_id and p.person_id=m.person_id and ${readsBoardOf(`${card}.board_id`)})
  or ${agentOn(`${card}.board_id`,'m.person_id',`${card}.company_id`)})`;
}
/**
 * Whether the id `who` names one of the Company's Agents that is a member of the board `board` names, in SQL (#3421, ADR
 * 0068): such an Agent reads that board as itself, and is among the people a card's members, a checklist item's member and
 * a rule's "by <member>" are picked from. Its member row alone reads it: never the board's visibility.
 * @param {string} board @param {string} who @param {string} company
 */
export function agentOn(board,who,company) {
 return `exists(select 1 from plan_board.members am join plan_board.agents ag on ag.agent_id=am.person_id and ag.company_id=${company}
  where am.board_id=${board} and am.person_id=${who})`;
}
/** Whether a person of this standing makes boards (#1383): a Member of the Company who may write, never a Guest or a visitor. @param {Asker} by */
export const makesBoards=by=>Boolean(by.person)&&![guest,visitor,'viewer'].includes(by.role);
/**
 * Refuses a person who makes no board (makesBoards) before a board is made, copied or made from a template (#1768): the
 * missing page with no person, 403 readOnly for a Guest or a Company Viewer. @param {Asker} by
 */
export const mayMakeBoards=by=>{ if(!makesBoards(by)) throw by.person?new Refused(403,'readOnly'):notFound(); };
/**
 * Whether the asking person reads the board the SQL `board` names, as plan_board.people $1 (Company) and $2 (person): the
 * one test every store's read of several boards takes (#2861), so none of them drifts from readsBoardOf; a member Agent
 * (#3421) reads the boards it is a member of alone (agentOn). `board` is never
 * a column of an alias `b`, which readsBoardOf names its own boards. @param {string} board
 */
export const askerReads=board=>`(exists(select 1 from plan_board.people p where p.company_id=$1 and p.person_id=$2 and ${readsBoardOf(board)}) or ${agentOn(board,'$2::uuid','$1::uuid')})`;
/** Whether the person `p` reads the board $2. */
export const readsBoard=readsBoardOf('$2');
/** Whether a person of the Company reads a board (readsBoardOf), or an Agent that is its member (agentOn, #3421). @param {Connection} db @param {string} company @param {string} board @param {string} person */
export const personReads=async(db,company,board,person)=>(await db.query(`select 1 from plan_board.people p where p.company_id=$1 and p.person_id=$3 and ${readsBoard}
 union all select 1 where ${agentOn('$2::uuid','$3::uuid','$1::uuid')}`,[company,board,person])).length>0;
/** @param {{id:string,name:string,made_at:Date,visibility:string,starred?:boolean,closed_at?:Date|null,template?:boolean}} row @param {BoardRole|null} role the person's @returns {Board} */
export const boardOf=(row,role)=>({id:row.id,name:row.name,madeAt:row.made_at.toISOString(),visibility:row.visibility,role,starred:Boolean(row.starred),closed:Boolean(row.closed_at),template:Boolean(row.template)});

// Who may do what on a board (#1370, spec #1365 "Board roles"). A board's members each have a role on it: an Observer
// reads it, a Member also changes its lists and Plan cards, an Admin also changes its settings and its members. A
// Company Administrator acts as Admin on every board of the Company, whether on it or not; a Company Viewer is at most
// an Observer, whatever role they were given. Who is not on a board reads it when it is the Company's (a Member of the
// Company) or public (anyone with its address), and may ask to join it; a private board is the missing page to them.
// A Guest (#1371) reads the boards they are on alone, as a Member or an Observer: every other board, public or the
// Company's, is the missing page to them, and they ask to join none.
/** A board's roles, from the strongest. */
const boardRoles=Object.freeze(/** @type {const} */(['admin','member','observer']));
/** @typedef {typeof boardRoles[number]} BoardRole */
/** A board's visibilities. */
export const visibilities=Object.freeze(/** @type {const} */(['private','company','public']));
/**
 * The strongest role a person of a Company Role may be given on a board: a Viewer an Observer, a Guest (#1371) a Member, and
 * an Agent (#3421, standing `agent`) a Member.
 * @param {string} companyRole @param {BoardRole} role @returns {BoardRole}
 */
export const cappedRole=(companyRole,role)=>companyRole==='viewer'?'observer':(companyRole===guest||companyRole===agentRole)&&role==='admin'?'member':role;
/** Why a role is refused to a person of a Company Role. @param {string} companyRole */
export const roleRefused=companyRole=>new Refused(400,companyRole===guest?'guestNotAdmin':companyRole===agentRole?'agentNotAdmin':'viewerObserverOnly');
/**
 * The role a person acts in on a board, from the role they were given there and their Role in the Company: a Company
 * Administrator acts as Admin, a Company Viewer as an Observer at most. @param {string|null|undefined} companyRole @param {BoardRole} role @returns {BoardRole}
 */
export const actingRole=(companyRole,role)=>companyRole==='owner'?'admin':cappedRole(companyRole??'',role);
/** A board's settings by their names in its API, each its column (migrations/0009_board_menu.sql). */
export const settingColumns=Object.freeze({commenting:'commenting',addingMembers:'adding_members',companyEditing:'company_editing',
 showComplete:'show_complete',covers:'covers',cardCounts:'card_counts',cardAging:'card_aging',votingFrom:'voting_from',votesHidden:'votes_hidden'});
/** @typedef {{commenting:string,addingMembers:string,companyEditing:boolean,showComplete:boolean,covers:boolean,cardCounts:boolean,cardAging:string,votingFrom:string,votesHidden:boolean}} Settings */
const boardColumns=`b.id,b.name,b.visibility,b.description,b.template,b.template_category as "templateCategory",b.drawer_of as "drawerOf",b.closed_at as "closedAt",b.made_at as "madeAt",b.made_by as "madeBy",${Object.entries(settingColumns).map(([name,column])=>`b.${column} as "${name}"`).join(',')}`;
/** @param {Record<string,any>} row @returns {Settings} */
const settingsOf=row=>/** @type {Settings} */(Object.fromEntries(Object.keys(settingColumns).map(name=>[name,row[name]])));
/**
 * The role the person asking acts in on a board, from the role they were given there (null when they are not on it);
 * null when they are not on it and are no Company Administrator. @param {Asker} by @param {BoardRole|null} member @returns {BoardRole|null}
 */
export const roleOn=(by,member)=>member||by.role==='owner'?actingRole(by.role,member??'observer'):null;
/**
 * The role a person acts in on a board, as roleOn gives it, or Member for a Member of the Company not on a board that is
 * not private whose Company editing is on (#1381); never for a Guest (#1371), who acts on the boards they are on alone.
 * @param {Asker} by @param {BoardRole|null|undefined} member
 * @param {{companyEditing:boolean,visibility:string}} board @returns {BoardRole|null}
 */
export const roleWith=(by,member,board)=>by.role===agentRole?agentBoardRole(member):roleOn(by,member)??(board.companyEditing&&board.visibility!=='private'&&Boolean(by.person)&&by.role!=='visitor'&&by.role!=='viewer'&&by.role!==guest?'member':null);
/**
 * A member Agent's role on a board (#3421, ADR 0068 item 2): its member row's, never more than Member (an Agent is never a
 * board's Admin), and none when it is no member. Nothing else gives an Agent a role: not the Company's editing, not a
 * board's visibility. @param {BoardRole|null|undefined} member @returns {BoardRole|null}
 */
export const agentBoardRole=member=>member==='admin'?'member':member??null;
/**
 * Whether the Agent asking is one of the Company's Agents now (plan_board.agents, gtmworks's own list, read in this
 * transaction): a removed Agent is refused at once, a call already past the gate included (ADR 0068 item 2).
 * @param {Connection} db @param {Asker} by
 */
export const agentActive=async(db,by)=>(await db.query('select 1 from plan_board.agents where agent_id=$1 and company_id=$2',[by.agent,by.company])).length>0;
/**
 * What the person asking may do on a board: their role on it (null when they are not on it and are no Company
 * Administrator), whether they are its member, whether they read it, whether it is closed, and its settings. A Member of
 * the Company who is not on a board that is not private, whose Company editing is on, acts on it as a Member (#1381). A
 * person's Drawer (`drawer`, #1394) is its owner's alone: they act on it as a Member while they may have one (hasDrawer: a
 * Company Viewer or a Guest, as they may become, reads theirs no more), and nobody else reads it, a Company Administrator included.
 * @typedef {{id:string,name:string,visibility:string,role:BoardRole|null,member:boolean,reads:boolean,agent?:boolean,closed:boolean,description:string,madeAt:string,madeBy:string,settings:Settings,drawer:boolean,template:boolean}} Access
 */
/**
 * The person's access to a board of the Company, or the missing page when it is not the Company's. With `lock`, the
 * board is locked for the change about to be made.
 * @param {Connection} db @param {Asker} by @param {string} id @param {{lock?:boolean}} [options] @returns {Promise<Access>}
 */
export async function accessOf(db,by,id,{lock=false}={}) {
 const [found]=await db.query(`select b.id from plan_board.boards b where b.id=$1 and b.company_id=$2${lock?' for update':''}`,[idOf(id),by.company]);
 if(!found) throw notFound();
 if(lock) db.took(found.id);
 // The board and the person's role are read after the board is locked, in statements of their own: one waiting on the
 // lock then reads what a change committed meanwhile gave or took, not what there was when it started to wait.
 const [board]=await db.query(`select ${boardColumns} from plan_board.boards b where b.id=$1`,[found.id]);
 let [{role:member}={role:null}]=by.person?await db.query('select role from plan_board.members where board_id=$1 and person_id=$2',[board.id,by.person]):[];
 // A member Agent reaches the boards it is a member of alone, while it is one of the Company's Agents (#3421): its row
 // and its being active are read here, in the change's own transaction, after the board's lock.
 if(by.role===agentRole&&member&&!await agentActive(db,by)) member=null;
 const drawer=board.drawerOf!==null;
 const role=drawer?(by.person&&board.drawerOf===by.person&&hasDrawer(by.role)?cappedRole(by.role,'member'):null):roleWith(by,member,board);
 // A Guest (#1371) reads the boards they are on alone.
 const reads=role!==null||(!drawer&&by.role!==guest&&by.role!==agentRole&&(board.visibility==='public'||(board.visibility==='company'&&Boolean(by.person)&&by.role!=='visitor')));
 return {id:board.id,name:board.name,visibility:board.visibility,role,member:Boolean(member),reads,agent:by.role===agentRole,closed:board.closedAt!==null,template:board.template,templateCategory:board.templateCategory??null,
  description:board.description,madeAt:new Date(board.madeAt).toISOString(),madeBy:board.madeBy,settings:settingsOf(board),drawer};
}
/**
 * Whether the person may comment on the board's Plan cards, as its commenting setting says (#1381): nobody; its Members
 * and Admins; its Observers too; every Member of the Company who reads it; or anyone signed in who reads it. Nobody
 * comments on a closed board. The comments of a later ticket of #1365 ask this. @param {Access} access @param {Asker} by
 */
export function mayComment(access,by) {
 if(access.closed||!access.reads) return false;
 // A member Agent comments as a Member of its board alone (#3421): an Observer Agent writes nothing.
 if(by.role===agentRole) return access.role==='admin'||access.role==='member';
 const signedIn=Boolean(by.person)&&by.role!=='visitor';
 switch(access.settings.commenting) {
  case 'members': return access.role==='admin'||access.role==='member';
  case 'observers': return access.role!==null;
  case 'company': case 'public': return access.role!==null||signedIn;
  default: return false;
 }
}
/**
 * Whether the person may add and remove the board's members (#1381): its Admins, and its Members too when its setting
 * says so. A Member adds no Admin and removes none. @param {Access} access
 */
export const mayAdd=access=>!access.closed&&!access.agent&&(access.role==='admin'||(access.role==='member'&&access.member&&access.settings.addingMembers==='members'));
/**
 * The board when the person reads it, locked when `lock` is set; the missing page otherwise.
 * @param {Connection} db @param {Asker} by @param {string} id @param {{lock?:boolean}} [options]
 */
export const readBoard=async(db,by,id,{lock=false}={})=>{
 const access=await accessOf(db,by,id,{lock});
 if(!access.reads) throw notFound();
 return access;
};
/**
 * The board, locked, when the person's role on it is at least `least`: refused with 403 when they read it but may not
 * make the change, the missing page when they do not read it. A closed board takes no change but its reopening and its
 * deletion (`closed`): 409 boardClosed. With `lock` false, only asked, the board not locked (an upload asked of before
 * the gate reads it, #1674).
 * @param {Connection} db @param {Asker} by @param {string} id @param {'member'|'admin'} least @param {{closed?:boolean,lock?:boolean}} [options]
 */
export const boardFor=async(db,by,id,least,{closed=false,lock=true}={})=>{
 const access=await readBoard(db,by,id,{lock});
 if(access.role!=='admin'&&(least==='admin'||access.role!=='member')) throw new Refused(403,least==='admin'?'adminOnly':'readOnly');
 if(access.closed&&!closed) throw new Refused(409,'boardClosed');
 return access;
};
/** A role a body names. @param {unknown} value @param {readonly string[]} allowed */
export const roleOf=(value,allowed=boardRoles)=>{
 if(typeof value!=='string'||!allowed.includes(value)) throw new Refused(400,'roleInvalid');
 return /** @type {BoardRole} */(value);
};
/**
 * Holds a Guest's arrivals and their removal apart for the rest of the transaction: taken before any board's lock by
 * both, so the two never wait on each other in turn. @param {Connection} db @param {string} person
 */
export async function guestLock(db,person) { await db.query("select pg_advisory_xact_lock(hashtext('plan_board.guest'),hashtext($1))",[person]); }
/**
 * Refused (409 erasing) when the person's Drawer is one an Administrator's request to delete the Company's Plan board data
 * (#1367) is about to take: made before the request, it takes nothing more, as a board about to go takes no file
 * (store/attachments.mjs). @param {Connection} db @param {string} board a Drawer's id
 */
export const refuseErasingDrawer=async(db,board)=>{
 const erasing=await db.query(`select 1 from plan_board.boards b join public.addon_erasures e on e.company_id=b.company_id
  and e.addon='plan-board' and e.erased_at is null and b.made_at<=e.requested_at where b.id=$1`,[board]);
 if(erasing.length) throw new Refused(409,'erasing');
};
/**
 * The board, locked for a change of its lists or Plan cards, when the person is its Member or Admin. With `lists`, the
 * change is of its lists themselves: a Drawer's one list is not added to, moved or copied (#1394). With `cards`, a Plan
 * card is added, moved or copied to it: a Drawer about to be erased takes none (refuseErasingDrawer).
 * @param {Connection} db @param {Asker} by @param {string} id @param {{lists?:boolean,cards?:boolean}} [options]
 */
export const lockedBoard=async(db,by,id,{lists=false,cards=false}={})=>{
 const access=await boardFor(db,by,id,'member');
 if(lists&&access.drawer) throw new Refused(400,'drawerList');
 // A card added to a Drawer, whichever way its list was found (#1394, #1801).
 if(cards&&access.drawer) await refuseErasingDrawer(db,access.id);
 return access.id;
};
/**
 * A list of a board of the Company, its board locked for the change, which is of one of three things. By default it is
 * of the list itself, and a Drawer's one list is not renamed, archived, moved, copied, coloured, limited, pinned,
 * collapsed or watched, nor are all its cards moved to another list it does not have (#1394). With `cards` 'added', a
 * Plan card is added to it (lockedBoard); with `cards` 'changed', its own cards are sorted or archived, as on any
 * board (#1808).
 * @param {Connection} db @param {Asker} by @param {string} id @param {unknown} [onBoard] the board the page asked from
 * @param {{cards?:'added'|'changed'}} [options]
 */
/**
 * Whether a page that names the board it asked from (`onBoard`) asked from another board than `board`, the one the row
 * is on now: nothing is changed there unseen (#1674). A page that names none asks from anywhere. @param {unknown} onBoard @param {string} board
 */
export const askedElsewhere=(onBoard,board)=>onBoard!==undefined&&onBoard!==null&&(typeof onBoard!=='string'||onBoard.toLowerCase()!==board);
export const lockedList=async(db,by,id,onBoard,{cards}={})=>{
 const [found]=await db.query('select l.board_id as board from plan_board.lists l where l.id=$1 and l.company_id=$2',[idOf(id),by.company]);
 if(!found) throw notFound();
 await lockedBoard(db,by,found.board,{lists:!cards,cards:cards==='added'});
 // Read once the board is locked, so a change that waited for another starts from what that one left.
 const [list]=await db.query(`select ${listColumns},l.board_id as board from plan_board.lists l where l.id=$1`,[idOf(id)]);
 // Moved to another board before the lock was taken: the lock held is not its board's, and the page reads it again.
 if(list.board!==found.board) throw new Refused(409,'changed');
 // Asked from the board the page shows, when it names one: a list moved away from it since is not acted on there unseen.
 if(askedElsewhere(onBoard,list.board)) throw new Refused(409,'changed');
 return list;
};
/**
 * Whether the person opens a board's archive (#1379, #1674): someone signed in who reads the board; a visitor of a public
 * board reads its open cards alone. @param {Asker} by
 */
export const opensArchive=by=>Boolean(by.person)&&by.role!==visitor;
/**
 * Whether the person reads a Plan card's file (#1674): as they open the card. An open card's, whoever reads its board (a
 * visitor a public board's); an archived card's, or one of an archived list, only someone signed in who reads its board,
 * as its archive opens for them alone: a visitor who kept its address reads it no more. The missing page otherwise.
 * @param {Connection} db @param {Asker} by @param {string} card
 */
export async function readCardFile(db,by,card) {
 const [found]=await db.query(`select c.board_id as board,(c.archived_at is not null or l.archived_at is not null) as archived
  from plan_board.cards c join plan_board.lists l on l.id=c.list_id where c.id=$1 and c.company_id=$2`,[card,by.company]);
 if(!found) throw notFound();
 await readBoard(db,by,found.board);
 if(found.archived&&!opensArchive(by)) throw notFound();
}
/**
 * An open Plan card of a board of the Company (in an open list), its board locked for the change and the card read
 * once it is, so a change that waited for another starts from what that one left. By default the person changes the
 * card (a Member or Admin of its board); `may` 'comment' asks only that they may comment on it (#1376), and 'read' that
 * they read its board (watching it is their own). With `archived`, an archived card of an open list is the one asked
 * for (#1379): `true` that one alone, `'any'` either.
 * @param {Connection} db @param {Asker} by @param {string} id
 * @param {{may?:'change'|'comment'|'read',archived?:boolean|'any',board?:string,cards?:boolean,onBoard?:unknown}} [options] `onBoard`, the board the
 * page showed the card on, when it names one: a card on another board now is refused 409 cardMoved, so nothing is written
 * where the person did not see it (#1674); `board`, a board already locked
 * for the change (a card moving to another board locks both, in their order) and not locked again: a card no longer on
 * it is refused 409 changed, the board it is on now neither locked nor checked (#1769); `cards`, a change that makes a
 * card on its own board (an item turned into a card, #1811): a Drawer about to be erased takes none
 */
export const lockedCard=async(db,by,id,{may='change',archived=false,board,cards=false,onBoard}={})=>{
 const [found]=await db.query('select c.board_id as board from plan_board.cards c where c.id=$1 and c.company_id=$2',[idOf(id),by.company]);
 if(!found) throw notFound();
 if(askedElsewhere(onBoard,found.board)) throw new Refused(409,'cardMoved');
 if(board!==undefined&&found.board!==board) throw new Refused(409,'changed');
 if(may==='change') { if(board===undefined) await lockedBoard(db,by,found.board,{cards}); }
 else {
  const access=await accessOf(db,by,found.board,{lock:true});
  if(!access.reads||!by.person) throw notFound();
  if(may==='comment'&&!mayComment(access,by)) throw new Refused(403,'commentRefused');
 }
 const [card]=await db.query(`select c.id,c.board_id as board,c.list_id as list,c.name,c.position,c.start_at,c.due_at,c.complete,c.repeat,c.repeat_zone,c.reminder,c.description,
  c.cover_attachment,c.cover_colour,c.cover_photo,c.cover_size,c.number,c.template,c.mirror_of,c.archived_at
  from plan_board.cards c join plan_board.lists l on l.id=c.list_id where c.id=$1 and l.archived_at is null
  ${archived==='any'?'':archived?'and c.archived_at is not null':'and c.archived_at is null'}`,[idOf(id)]);
 if(!card) throw notFound();
 // Its list moved to another board before the lock was taken: the page reads the board again.
 if(card.board!==found.board) throw new Refused(409,'changed');
 return card;
};
