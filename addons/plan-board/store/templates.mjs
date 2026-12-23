import { Refused } from '../refused.mjs';
import { boardFor, boardOf, mayMakeBoards, readBoard, roleOn, settingColumns, visibilities } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { boardMade } from './boards.mjs';
import { origin, step } from './positions.mjs';
import { boardCopied, copyFiles } from './copies.mjs';
import { copyFields } from './custom-fields.mjs';
import { featureColumns } from './features.mjs';
import { cardColumns, locationColumns, nameOf } from './rows.mjs';

/** A template's categories (#2458), in the reference's order: the gallery's filter, each named in both catalogues. */
export const templateCategories=Object.freeze(/** @type {const} */(['business','design','education','engineering','marketing','projects','remote']));
/**
 * The templates the Plan board offers every Company (#3074), beside the Company's own: each its id (no board's, so never
 * a uuid), its category, and its name and lists as words of the catalogues (messages/templates.*.json), so a board made
 * from one has its lists in its maker's language. A Campaign plan under Marketing: a campaign's steps, in order.
 */
export const builtInTemplates=Object.freeze([
 Object.freeze({id:'campaign-plan',category:/** @type {const} */('marketing'),name:'builtInCampaignPlan',
  lists:Object.freeze(['campaignPlanGoal','campaignPlanIdeas','campaignPlanMaking','campaignPlanReview','campaignPlanScheduled','campaignPlanLive','campaignPlanResults'])}),
 // The layout's ready templates (#3704, design-reference-layout: Templates › Built into gtmworks), ten with the first.
 Object.freeze({id:'content-calendar',category:/** @type {const} */('marketing'),name:'builtInContentCalendar',
  lists:Object.freeze(['contentCalendarIdeas','contentCalendarWriting','contentCalendarEditing','contentCalendarScheduled','contentCalendarPublished'])}),
 Object.freeze({id:'weekly-meeting',category:/** @type {const} */('business'),name:'builtInWeeklyMeeting',
  lists:Object.freeze(['weeklyMeetingAgenda','weeklyMeetingDiscussing','weeklyMeetingDecisions','weeklyMeetingActionItems','weeklyMeetingDone'])}),
 Object.freeze({id:'editorial-review',category:/** @type {const} */('marketing'),name:'builtInEditorialReview',
  lists:Object.freeze(['editorialReviewSubmitted','editorialReviewInReview','editorialReviewChangesAsked','editorialReviewApproved','editorialReviewPublished'])}),
 Object.freeze({id:'design-requests',category:/** @type {const} */('design'),name:'builtInDesignRequests',
  lists:Object.freeze(['designRequestsRequests','designRequestsBriefed','designRequestsInDesign','designRequestsFeedback','designRequestsDelivered'])}),
 Object.freeze({id:'course-launch',category:/** @type {const} */('education'),name:'builtInCourseLaunch',
  lists:Object.freeze(['courseLaunchOutline','courseLaunchLessonsToRecord','courseLaunchEditing','courseLaunchLaunchTasks','courseLaunchLive'])}),
 Object.freeze({id:'sprint-board',category:/** @type {const} */('engineering'),name:'builtInSprintBoard',
  lists:Object.freeze(['sprintBoardBacklog','sprintBoardThisSprint','sprintBoardInProgress','sprintBoardInReview','sprintBoardDone'])}),
 Object.freeze({id:'lesson-plans',category:/** @type {const} */('education'),name:'builtInLessonPlans',
  lists:Object.freeze(['lessonPlansIdeas','lessonPlansPlanning','lessonPlansReadyToTeach','lessonPlansTaught','lessonPlansToRevisit'])}),
 Object.freeze({id:'remote-team-hub',category:/** @type {const} */('remote'),name:'builtInRemoteTeamHub',
  lists:Object.freeze(['remoteTeamHubStartHere','remoteTeamHubTeamRituals','remoteTeamHubWhoIsWho','remoteTeamHubTools','remoteTeamHubQuestions'])}),
 Object.freeze({id:'project-tracker',category:/** @type {const} */('projects'),name:'builtInProjectTracker',
  lists:Object.freeze(['projectTrackerToDo','projectTrackerDoing','projectTrackerBlocked','projectTrackerDone'])})
]);
/** The built-in template of an id, or none. @param {unknown} id */
export const builtInTemplate=id=>builtInTemplates.find(one=>one.id===id)??null;

// Board templates (#1383, spec #1365 story 13): a board its Admins make a template, the Company's gallery of them (the
// boards list says which board is one, store/boards.mjs), and a new board made from one.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./boards.mjs').Board} Board */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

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
   * A template's category (#2458), picked by its Admins from the reference's list (templateCategories), or none: where
   * the gallery files it, no change to the board's work, so no activity entry. A board that is no template takes none. @param {Asker} by
   * @param {string} boardId @param {{category?:unknown}} body
   */
  setTemplateCategory:(by,boardId,body)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'admin');
   if(body.category!==null&&!templateCategories.includes(/** @type {any} */(body.category))) throw new Refused(400,'categoryInvalid');
   if(!access.template) throw new Refused(400,'notTemplate');
   if(body.category!==access.templateCategory) await db.query('update plan_board.boards set template_category=$2 where id=$1',[access.id,body.category]);
   return {id:access.id,templateCategory:body.category};
  }),
  /**
   * A new board made from a template the person reads, by the name and visibility given, its maker its first Admin and
   * its only member: the template's description, settings, features and Custom Fields (#1386) and labels, its open lists in order with what is set on
   * each, and, unless `cards` is false, each one's open Plan cards with their descriptions and images, their covers of a colour or a library photo and their locations (#4187), labels, Custom Fields' values and
   * checklists (each item ticked or not). Nobody's name comes with it: no member of the board, a card or an item, and no
   * dates, comments, attachments or activity. The new board is no template. It is an activity entry naming the template,
   * and each list and card made one naming what it came from.
   * @param {Asker} by @param {string} boardId @param {{name?:unknown,visibility?:unknown,cards?:unknown}} body @returns {Promise<Board>}
   */
  fromTemplate:(by,boardId,body)=>inCompany(by,async db=>{
   mayMakeBoards(by);
   // Locked, so a change made to the template meanwhile is copied whole or not at all.
   const source=await readBoard(db,by,boardId,{lock:true});
   if(!source.template) throw new Refused(400,'notTemplate');
   const name=nameOf(typeof body.name==='string'?body.name.replace(/\s+/g,' '):body.name,200);
   // A board made from a template is the Company's unless another audience is chosen, whatever the template's own.
   const visibility=body.visibility??'company';
   if(typeof visibility!=='string'||!visibilities.includes(/** @type {any} */(visibility))) throw new Refused(400,'visibilityInvalid');
   if(body.cards!==undefined&&typeof body.cards!=='boolean') throw new Refused(400,'cardsInvalid');
   const keepCards=body.cards!==false;
   // Its labels, each the template's by name and colour, in the order they were made.
   /** @type {Map<string,string>} */
   const labels=new Map();
   /** @type {(was:string,made:string)=>Promise<void>} */
   let valuesCopied=async()=>{};
   const row=await boardCopied(db,by,source.id,{name,visibility,columns:['description',...featureColumns,...Object.values(settingColumns)],
    after:{name,visibility,fromTemplate:source.id,cards:keepCards},
    made:async board=>{
     // Its Custom Fields, each card made keeping its values (#1386).
     valuesCopied=await copyFields(db,by,source.id,board);
     // Each made when its own was, to the microsecond, in Postgres (a JavaScript Date would round it), so they keep their order.
     for(const label of await db.query('select id from plan_board.labels where board_id=$1 order by created_at,id',[source.id])) {
      const [made]=await db.query(`insert into plan_board.labels(company_id,board_id,name,colour,created_by,created_at)
       select company_id,$2,name,colour,$3,created_at from plan_board.labels where id=$1 returning id`,[label.id,board,by.person]);
      labels.set(label.id,made.id);
     }
    },
    eachList:async(from,copy,board)=>{
     if(!keepCards) return;
     // A mirror shows a card of another board, and has nothing of its own to start from: it stays behind.
     for(const original of await db.query('select id from plan_board.cards where list_id=$1 and archived_at is null and mirror_of is null order by position,created_at,id',[from])) {
      const [card]=await db.query(`insert into plan_board.cards as c(company_id,board_id,list_id,name,position,complete,description,template,cover_colour,cover_photo,cover_size,${locationColumns},created_by)
       select company_id,$2,$3,name,position,complete,description,template,cover_colour,cover_photo,cover_size,${locationColumns},$4 from plan_board.cards where id=$1 returning ${cardColumns}`,[original.id,board,copy.id,by.person]);
      await copyFiles(db,original.id,card.id,by.person);
      await valuesCopied(original.id,card.id);
      await db.query(`insert into plan_board.card_labels(company_id,board_id,card_id,label_id)
       select $1,$2,$3,t.made from plan_board.card_labels x join unnest($5::uuid[],$6::uuid[]) as t(was,made) on t.was=x.label_id where x.card_id=$4`,
      [by.company,board,card.id,original.id,[...labels.keys()],[...labels.values()]]);
      for(const checklist of await db.query('select id from plan_board.checklists where card_id=$1 order by position,created_at,id',[original.id])) {
       const [made]=await db.query(`insert into plan_board.checklists(company_id,board_id,card_id,name,position,created_by)
        select company_id,$2,$3,name,position,$4 from plan_board.checklists where id=$1 returning id`,[checklist.id,board,card.id,by.person]);
       await db.query(`insert into plan_board.checklist_items(company_id,board_id,checklist_id,name,position,checked,created_by)
        select company_id,$2,$3,name,position,checked,$4 from plan_board.checklist_items where checklist_id=$1`,[checklist.id,board,made.id,by.person]);
      }
      await recordActivity(db,by,{board,list:copy.id,card:card.id,kind:'card.created',after:{name:card.name,list:copy.id,position:card.position,copiedFrom:original.id}});
     }
    }});
   return boardOf(row,roleOn(by,'admin'));
  }),
  /**
   * A new board made from a built-in template (#3074, `builtInTemplates`), as from the Company's own (#1383): by the name
   * and visibility given, the Company's unless another is chosen, its maker its first Admin and its only member, with the
   * template's lists in order, named in the maker's language (`lists`, its words as the page that asked read them). Its
   * entry names the template, and each list's its own. An id that is no built-in template is no template (404).
   * @param {Asker} by @param {string} id @param {{name?:unknown,visibility?:unknown,lists:string[]}} body @returns {Promise<Board>}
   */
  fromBuiltIn:(by,id,body)=>inCompany(by,async db=>{
   mayMakeBoards(by);
   const template=builtInTemplate(id);
   if(!template||body.lists.length!==template.lists.length) throw new Refused(404,'notFound');
   const name=nameOf(typeof body.name==='string'?body.name.replace(/\s+/g,' '):body.name,200);
   const visibility=body.visibility??'company';
   if(typeof visibility!=='string'||!visibilities.includes(/** @type {any} */(visibility))) throw new Refused(400,'visibilityInvalid');
   const made=await boardMade(db,by,name,visibility,{fromTemplate:template.id});
   for(const [n,list] of body.lists.entries()) {
    const listName=nameOf(list,512);
    const [row]=await db.query('insert into plan_board.lists(company_id,board_id,name,position,created_by) values ($1,$2,$3,$4,$5) returning id,position',
     [by.company,made.id,listName,origin+n*step,by.person]);
    await recordActivity(db,by,{board:made.id,list:row.id,kind:'list.created',after:{name:listName,position:row.position}});
   }
   return boardOf(made,roleOn(by,'admin'));
  }),
});
