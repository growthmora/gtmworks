import { guest, uuid } from '../contract.mjs';
import { firstLabels } from '../labels.mjs';
import { Refused } from '../refused.mjs';
import { accessOf, boardOf, mayAdd, mayComment, memberReads, opensArchive, readBoard, readsBoard, roleOn, roleWith, sharedUsername, visibilities, withUsername } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { backgroundOf, backgroundRead } from './backgrounds.mjs';
import { fieldsOf } from './custom-fields.mjs';
import { contentOnBoard } from './content.mjs';
import { enteringOn } from './entering.mjs';
import { featuresOf } from './features.mjs';
import { viewOf } from './views.mjs';
import { cardColumns, cardOf, iso, labelColumns, listColumns, linked, mirrored } from './rows.mjs';
import { compareNames, nameOrder } from '../public/folded.mjs';

// The Company's boards (#1367, #1369, #1372, #1381, #1701): listing, opening and making one, a person's own settings, a
// board's whole contents as the page reads it, and watching its changes as they happen.
/** @typedef {import('./access.mjs').Access} Access */
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./access.mjs').BoardRole} BoardRole */
/** @typedef {import('./frame.mjs').Watcher} Watcher */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/**
 * A board as the Company's boards are listed: with the person's role on it (null when they only read it), so a page offers
 * a board to change only to who may change it (#1642); whether they starred it, and whether it is closed (#1381).
 * A template (#1383) is listed with it, so the Company's boards page shows it in its gallery of templates. Listed, it
 * comes with its background (#1395), for its tile on Home, and when it last changed (#3704), for the boards page's Sort by.
 * @typedef {{id:string,name:string,madeAt:string,activeAt?:string,visibility:string,role:BoardRole|null,starred:boolean,closed:boolean,template:boolean,background?:import('./backgrounds.mjs').Background}} Board
 */


/**
 * A new board of the Company written, its maker its first Admin, with the six unnamed labels every board starts with
 * (#1372), in the board's activity: one made by hand, proposed by the main Agent and made by the person (#2451), or made
 * from a built-in template, which its entry names (`more`, #3074).
 * @param {import('./frame.mjs').Connection} db @param {Asker} by @param {string} name @param {string} visibility
 * @param {Record<string,unknown>} [more] what else the board's `board.created` entry says
 * @returns {Promise<{id:string,name:string,made_at:string,visibility:string}>}
 */
export async function boardMade(db,by,name,visibility,more={}) {
 const [row]=await db.query('insert into plan_board.boards(company_id,name,made_by,visibility) values($1,$2,$3,$4) returning id,name,made_at,visibility',[by.company,name,by.person,visibility]);
 await db.query("insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,'admin',$3)",[by.company,row.id,by.person]);
 await db.query(`insert into plan_board.labels(company_id,board_id,colour,created_by,created_at)
  select $1,$2,colour,$3,now()+n*interval '1 microsecond' from unnest($4::text[]) with ordinality as first(colour,n)`,[by.company,row.id,by.person,firstLabels]);
 await recordActivity(db,by,{board:row.id,kind:'board.created',after:{name,visibility,...more}});
 return row;
}

/**
 * The people a board already names, who are not its members, as its read tells a Guest (#4452): on its cards, its
 * checklists' items or its votes, or named by a card's description or a rule, while they read the board. They are part of the
 * board, so a Guest reads their names there; nobody else of the Company is named to them. Its comments and its activity
 * name their own people. @param {import('./frame.mjs').Connection} db @param {Asker} by @param {string} board
 * @param {string[]} voters those the cards' read shows the Guest (rows.mjs votersRead) @returns {Promise<Array<{id:string,name:string,photo?:true}>>}
 */
const namedOn=async(db,by,board,voters)=>(await db.query(`select p.person_id as id,p.name,p.photo is not null as photo from plan_board.people p where p.company_id=$1 and ${readsBoard}
  and not exists(select 1 from plan_board.members o where o.board_id=$2 and o.person_id=p.person_id)
  and (p.person_id=any($3::uuid[]) or exists(select 1 from plan_board.card_members x where x.board_id=$2 and x.person_id=p.person_id)
   or exists(select 1 from plan_board.checklist_items x where x.board_id=$2 and x.person_id=p.person_id)
   or exists(select 1 from plan_board.cards x where x.board_id=$2 and strpos(lower(x.description),'](mention:'||p.person_id||')')>0)
   or exists(select 1 from plan_board.rules x where x.board_id=$2 and strpos(x.trigger::text||x.actions::text,p.person_id::text)>0))
  order by ${nameOrder('p.name')},p.person_id`,[by.company,board,voters])).map(({photo,...one})=>photo?{...one,photo:true}:one);

/** @param {StoreFrame} frame */
export const boardsStore=({inCompany,watchers})=>({
  /**
   * The Company's boards the person reads, each with the person's role on it: every one for a Company Administrator; for
   * a Guest those they are on alone (#1371); for anyone else those they are on and those of the Company or public. The open ones, the person's starred boards first
   * (#1381), each group oldest first; or, with `closed`, the closed ones, latest closed first. With `collection`, only
   * the boards in that collection of the Company (#1383).
   * @param {Asker} by @param {{closed?:boolean,collection?:string|null}} [options] @returns {Promise<Board[]>}
   */
  boards:(by,{closed=false,collection=null}={})=>inCompany(by,async db=>(await db.query(`select b.id,b.name,b.made_at,b.visibility,b.closed_at,b.template,b.template_category as "templateCategory",
   b.background_colour as "groundColour",b.background_file as "groundFile",b.background_photo as "groundPhoto",
   b.company_editing as "companyEditing",m.role as member,
   (select a.at from plan_board.activity a where a.board_id=b.id order by a.id desc limit 1) as "activeAt",
   exists(select 1 from plan_board.board_stars s where s.board_id=b.id and s.person_id=$3::uuid) as starred from plan_board.boards b
   left join plan_board.members m on m.board_id=b.id and m.person_id=$3::uuid
   where b.company_id=$1 and ($2 or (b.visibility<>'private' and not $5) or m.role is not null)
   and (b.closed_at is not null)=$4
   and ($6::uuid is null or exists(select 1 from plan_board.collection_boards x where x.board_id=b.id and x.collection_id=$6::uuid))
   order by ${closed?'b.closed_at desc':'starred desc,b.made_at'},b.id`,
  [by.company,by.role==='owner',by.person||null,closed,by.role===guest,collection&&uuid.test(collection)?collection.toLowerCase():null]))
   // Each with its background, for its tile on Home (#1395).
   // A template with its category (#2458), for the gallery's filter.
   // When it last changed (#3704), for the boards page's Sort by: its newest activity, or when it was made.
   .map(row=>({...boardOf(row,roleWith(by,row.member,row)),activeAt:new Date(row.activeAt??row.made_at).toISOString(),templateCategory:row.templateCategory??null,background:backgroundOf({colour:row.groundColour,file:row.groundFile,photo:row.groundPhoto})}))),
  /**
   * One board of the Company and the person's access to it, or null when it is not the Company's. A private board the
   * person does not read comes back with `reads` false, no name, and whether they asked to join it, for the page that
   * lets them ask. @param {Asker} by @param {string} id @returns {Promise<Access&{asked?:boolean}|null>}
   */
  async board(by,id) {
   if(!uuid.test(id)) return null;
   try {
    return await inCompany(by,async db=>{
     const access=await accessOf(db,by,id);
     if(access.reads) return access;
     // A Guest is told nothing of a board they are not on: the missing page, not a page that lets them ask (#1371).
     if(by.role===guest) return null;
     // Nothing of a board they do not read but whether they already asked to join it.
     const [asked]=by.person?await db.query('select 1 from plan_board.join_requests where board_id=$1 and person_id=$2',[access.id,by.person]):[];
     return {...access,name:'',description:'',asked:Boolean(asked)};
    });
   } catch(error) { if(error instanceof Refused&&error.status===404) return null; throw error; }
  },
  /**
   * A new board of the Company, its maker its first Admin, in the board's activity. It is the Company's unless the
   * maker chose private or public.
   * @param {Asker} by @param {string} name @param {unknown} [visibility] as the request named it @returns {Promise<Board>}
   */
  make:(by,name,visibility='company')=>inCompany(by,async db=>{
   // A Guest makes no board of the Company (#1371); the page offers them none.
   if(by.role===guest) throw new Refused(403,'readOnly');
   if(typeof visibility!=='string'||!visibilities.includes(/** @type {any} */(visibility))) throw new Refused(400,'visibilityInvalid');
   const row=await boardMade(db,by,name,visibility);
   // Its maker was just put on it as Admin; a Company Viewer acts on it as the Observer they are at most.
   return boardOf(row,roleOn(by,'admin'));
  }),
  /**
   * The board a Plan card is on, for the card's own address (#1372), as `board` answers it for the person: any open card
   * of an open list of a board of the Company, or null.
   * @param {Asker} by @param {string} card
   */
  async cardBoard(by,card) {
   if(!uuid.test(card)) return null;
   // An archived card of an open list too (#1379): it opens saying it is archived, to be sent back or deleted.
   const [row]=await inCompany(by,db=>db.query(`select c.board_id as board from plan_board.cards c join plan_board.lists l on l.id=c.list_id
    where c.id=$1 and c.company_id=$2 and l.archived_at is null`,[card.toLowerCase(),by.company]));
   return row?this.board(by,row.board):null;
  },
  /**
   * A person's own choices on the Plan board: colour-blind mode (#1372), their keyboard shortcuts (#1841), and their use
   * of AI (#2584): whether a card's AI acts are
   * offered to them, and the Agent their @ list offers first (null when they picked none). @param {Asker} by
   */
  settings:by=>inCompany(by,async db=>{
   const [row]=await db.query('select colour_blind as "colourBlind",shortcuts,ai_acts as "aiActs",ai_agent as "aiAgent" from plan_board.person_settings where company_id=$1 and person_id=$2',[by.company,by.person]);
   return row??{colourBlind:false,shortcuts:true,aiActs:true,aiAgent:null};
  }),
  /**
   * One of the person's own choices changed, for them alone: colour-blind mode, keyboard shortcuts, whether a card's AI acts
   * are offered to them (#2584), or the Agent their @ list offers first (#2584; null puts none first). That Agent is one
   * of the Agents picked for them, the ones the @ list offers: any other is refused.
   * @param {Asker} by @param {{colourBlind?:unknown,shortcuts?:unknown,aiActs?:unknown,aiAgent?:unknown}} body
   */
  changeSettings:(by,body)=>inCompany(by,async db=>{
   if(!['colourBlind','shortcuts','aiActs','aiAgent'].some(name=>body[name]!==undefined)) throw new Refused(400,'settingsInvalid');
   if(body.colourBlind!==undefined&&typeof body.colourBlind!=='boolean') throw new Refused(400,'colourBlindInvalid');
   if(body.shortcuts!==undefined&&typeof body.shortcuts!=='boolean') throw new Refused(400,'shortcutsInvalid');
   if(body.aiActs!==undefined&&typeof body.aiActs!=='boolean') throw new Refused(400,'aiActsInvalid');
   const agent=typeof body.aiAgent==='string'&&uuid.test(body.aiAgent)?body.aiAgent.toLowerCase():null;
   if(body.aiAgent!==undefined&&body.aiAgent!==null&&!agent) throw new Refused(400,'aiAgentInvalid');
   if(agent&&!(await db.query('select 1 from plan_board.agent_picks where person_id=$1 and agent_id=$2',[by.person,agent])).length) throw new Refused(400,'aiAgentInvalid');
   // Each choice sent is dated with it (#2893), so an erasure takes the choices made before its request and keeps the rest.
   const [row]=await db.query(`insert into plan_board.person_settings(company_id,person_id,colour_blind,shortcuts,ai_acts,ai_agent,colour_blind_at,shortcuts_at,ai_acts_at,ai_agent_at)
    values ($1,$2,coalesce($3::boolean,false),coalesce($4::boolean,true),coalesce($5::boolean,true),$7::uuid,
     case when $3::boolean is null then null else now() end,case when $4::boolean is null then null else now() end,
     case when $5::boolean is null then null else now() end,case when $6::boolean then now() end)
    on conflict (company_id,person_id) do update set colour_blind=coalesce($3::boolean,person_settings.colour_blind),
    shortcuts=coalesce($4::boolean,person_settings.shortcuts),ai_acts=coalesce($5::boolean,person_settings.ai_acts),
    ai_agent=case when $6::boolean then $7::uuid else person_settings.ai_agent end,
    colour_blind_at=coalesce(excluded.colour_blind_at,person_settings.colour_blind_at),shortcuts_at=coalesce(excluded.shortcuts_at,person_settings.shortcuts_at),
    ai_acts_at=coalesce(excluded.ai_acts_at,person_settings.ai_acts_at),ai_agent_at=coalesce(excluded.ai_agent_at,person_settings.ai_agent_at),set_at=now()
    returning colour_blind as "colourBlind",shortcuts,ai_acts as "aiActs",ai_agent as "aiAgent"`,
    [by.company,by.person,body.colourBlind??null,body.shortcuts??null,body.aiActs??null,body.aiAgent!==undefined,agent]);
   return row;
  }),

  /**
   * A board with its open lists in order, the pinned ones first, each with its open cards in order and whether the asker
   * watches it, and its archived lists, all as of its change `lastChange` (the id of its newest activity entry, 0 for
   * none): every later one comes on the board's socket. With them, what the board menu shows (#1381): its description,
   * who made it and when, whether it is closed, its settings, and the asker's star, watch and what they may do. Each card
   * says when it was last changed (`touched`), for card aging.
   * @param {Asker} by @param {string} id
   */
  contents:(by,id)=>inCompany(by,async db=>{
   const access=await readBoard(db,by,id);
   const {role,member,visibility,id:boardId,name}=access;
   const board={id:boardId,name};
   const lists=await db.query(`select ${listColumns},exists(select 1 from plan_board.list_watchers w where w.list_id=l.id and w.person_id=$2) as watching
    from plan_board.lists l where l.board_id=$1 order by l.pinned desc,l.position,l.created_at,l.id`,[board.id,by.person||null]);
   // Each with when it was last changed, for card aging (#1381); a mirror with the card it shows (#1379); a link to a
   // board with that board as the person may see it (#1378).
   const cards=await linked(db,by,await mirrored(db,by,await db.query(`select ${cardColumns},greatest(c.created_at,(select max(a.at) from plan_board.activity a where a.card_id=c.id)) as touched
    from plan_board.cards c join plan_board.lists l on l.id=c.list_id where c.board_id=$1 and c.archived_at is null and l.archived_at is null order by c.position,c.created_at,c.id`,[board.id])));
   // Its archived cards of open lists, the last archived first (#1379): opened from Archived items, sent back or deleted;
   // none to a visitor of a public board, who opens no archive, nor its cards' files (#1674).
   const archivedCards=!opensArchive(by)?[]:(await linked(db,by,await mirrored(db,by,await db.query(`select ${cardColumns},c.archived_at as "archivedAt" from plan_board.cards c join plan_board.lists l on l.id=c.list_id
    where c.board_id=$1 and c.archived_at is not null and l.archived_at is null order by c.archived_at desc,c.id`,[board.id])))).map(card=>({...cardOf(card),archivedAt:iso(card.archivedAt)}));
   // Its features, each on or off, and its Custom Fields in their order (#1386).
   const features=await featuresOf(db,board.id);
   const fields=await fieldsOf(db,board.id);
   // Its background (#1382): a colour, an uploaded image or a library photo with whom it is by.
   const background=await backgroundRead(db,board.id);
   const [{last}]=await db.query('select coalesce(max(id),0) as last from plan_board.activity where board_id=$1',[board.id]);
   // The Plan cards the asker watches (#1376), and the board's members, whom a comment mentions.
   const watched=new Set(by.person?(await db.query('select card_id from plan_board.card_watchers where board_id=$1 and person_id=$2',[board.id,by.person])).map(row=>row.card_id):[]);
   const members=(await db.query('select person_id from plan_board.members where board_id=$1 order by added_at,person_id',[board.id])).map(row=>row.person_id);
   // Whether the asker has AI acts on it they have not decided (acts.mjs `actsOn`): their page reads those next and
   // is not settled until it has drawn (#4483).
   const [mine]=await db.query(`select exists(select 1 from plan_board.board_stars where board_id=$1 and person_id=$2::uuid) as starred,
    exists(select 1 from plan_board.board_watchers where board_id=$1 and person_id=$2::uuid) as watching,
    exists(select 1 from plan_board.agent_acts where board_id=$1 and person_id=$2::uuid and decided_at is null) as acts,
    (select p.name from plan_board.people p where p.person_id=$3 and p.company_id=$4) as "madeByName"`,[board.id,by.person||null,access.madeBy,by.company]);
   // The view the person last left the board in (#1387).
   const view=await viewOf(db,by,board.id);
   const open=lists.filter(list=>!list.archivedAt).map(list=>({...list,cards:cards.filter(card=>card.list===list.id).map(card=>({...cardOf(card),...by.role==='visitor'?{channels:null,platforms:[]}:{},touched:new Date(card.touched).toISOString(),watching:watched.has(card.id)}))}));
   // Its labels in the order they were made, and the people a card's members are picked from: those who read the board
   // (#1372), and the Agents that are its members (#3421), each marked as one with its face's colour; a person with a photo
   // is marked so (#3420), and the page draws it from gtmworks's photo route. A visitor is shown only the names of the people already on its cards.
   // A Guest picks from the board's own members alone (#4452): an open board is read by the whole Company, whose people are
   // not theirs to know. Those the board already names (`named`) come beside them, to be drawn and never offered.
   const labels=await db.query(`select ${labelColumns} from plan_board.labels where board_id=$1 order by created_at,id`,[board.id]);
   const people=by.role==='visitor'
    ?await db.query(`select p.person_id as id,p.name from plan_board.people p where p.company_id=$1 and exists(select 1 from plan_board.card_members m
      join plan_board.cards c on c.id=m.card_id where c.board_id=$2 and m.person_id=p.person_id and ${memberReads('c')}) order by ${nameOrder('p.name')},p.person_id`,[by.company,board.id])
    :await db.query(`select p.person_id as id,p.name,p.photo is not null as photo,null as agent,null as colour,${by.role===guest?'null':sharedUsername} as username from plan_board.people p where p.company_id=$1 and ${readsBoard}
      ${by.role===guest?'and exists(select 1 from plan_board.members o where o.board_id=$2 and o.person_id=p.person_id)':''}
      union all select g.agent_id,g.name,false,true,g.colour,null from plan_board.members m join plan_board.agents g on g.agent_id=m.person_id and g.company_id=$1 where m.board_id=$2
      order by 1`,[by.company,board.id]).then(rows=>rows.sort((one,other)=>compareNames(one.name,other.name)).map(withUsername).map(({agent,colour,photo,...one})=>agent?{...one,agent:true,colour}:photo?{...one,photo:true}:one));
   const named=by.role===guest?await namedOn(db,by,board.id,[...cards,...archivedCards].flatMap(card=>card.voters)):null;
   const entering=await enteringOn(db,by,board.id);
   return {...board,visibility,features,fields,background,template:access.template,templateCategory:access.templateCategory,description:access.description,madeAt:access.madeAt,madeBy:{id:access.madeBy,name:mine.madeByName},closed:access.closed,settings:access.settings,
    you:{role,member,starred:mine.starred,watching:mine.watching,view,mayComment:mayComment(access,by),mayAdd:mayAdd(access),...mine.acts&&{acts:true}},members:by.role==='visitor'?[]:members,
    content:await contentOnBoard(db,by,board.id),...entering&&{entering},
    lists:open,archivedLists:opensArchive(by)?lists.filter(list=>list.archivedAt):[],archivedCards,labels,people,...named&&{named},lastChange:last};
  },{snapshot:true}),
  /**
   * The id of a board's newest activity entry, 0 for none, as `contents` reads its `lastChange`: what a board's socket
   * says in its hello once it watches the board, every later change coming on it (live.mjs, #3081). Asked after the
   * socket read the person's access to the board. @param {Asker} by @param {string} id @returns {Promise<number>}
   */
  lastChange:(by,id)=>inCompany(by,async db=>{
   const [{last}]=await db.query('select coalesce(max(id),0) as last from plan_board.activity where board_id=$1',[id]);
   return Number(last);
  }),
  /**
   * The Plan cards of a board's archived lists, for whoever reads the board (its export, #1382): the board's read holds
   * those lists without their cards. @param {Asker} by @param {string} id
   */
  archivedListCards:(by,id)=>inCompany(by,async db=>{
   const access=await readBoard(db,by,id);
   return (await mirrored(db,by,await db.query(`select ${cardColumns},c.archived_at as "archivedAt" from plan_board.cards c join plan_board.lists l on l.id=c.list_id
    where c.board_id=$1 and l.archived_at is not null order by l.archived_at desc,l.id,c.position,c.created_at,c.id`,[access.id]))).map(card=>({...cardOf(card),archivedAt:iso(card.archivedAt)}));
  },{snapshot:true}),
  /**
   * Watches a board's changes: `watcher` is handed each one once it is committed, in the order they were made, and told
   * when one may have been missed, until the answer is called. @param {string} board @param {Watcher} watcher @returns {()=>void}
   */
  watch(board,watcher) {
   const id=board.toLowerCase();
   const watching=watchers.get(id)??new Set();
   watchers.set(id,watching);
   watching.add(watcher);
   return ()=>{ watching.delete(watcher); if(!watching.size&&watchers.get(id)===watching) watchers.delete(id); };
  },
});
