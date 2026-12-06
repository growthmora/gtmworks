import { storeFrame } from './store/frame.mjs';
import { migrationsStore } from './store/migrations.mjs';
import { boardsStore } from './store/boards.mjs';
import { boardMenuStore } from './store/board-menu.mjs';
import { activityStore } from './store/activity.mjs';
import { labelsStore } from './store/labels.mjs';
import { attachmentsStore } from './store/attachments.mjs';
import { backgroundsStore } from './store/backgrounds.mjs';
import { stickersStore } from './store/stickers.mjs';
import { commentsStore } from './store/comments.mjs';
import { cardsStore } from './store/cards.mjs';
import { descriptionFilesStore } from './store/description-files.mjs';
import { listsStore } from './store/lists.mjs';
import { remindersStore } from './store/reminders.mjs';
import { membersStore } from './store/members.mjs';
import { invitesStore } from './store/invites.mjs';
import { guestsStore } from './store/guests.mjs';
import { cardActionsStore } from './store/card-actions.mjs';
import { bulkStore } from './store/bulk.mjs';
import { checklistsStore } from './store/checklists.mjs';
import { eraseStore } from './store/erase.mjs';
import { drawerStore } from './store/drawer.mjs';
import { plannerStore } from './store/planner.mjs';
import { splitStore } from './store/split.mjs';
import { templatesStore } from './store/templates.mjs';
import { collectionsStore } from './store/collections.mjs';
import { calendarStore } from './store/calendar.mjs';
import { notificationsStore } from './store/notifications.mjs';
import { emailStore } from './store/email.mjs';


// The Plan board's data (#1367, ADR 0045 item 2): a schema of its own in gtmworks's database, `plan_board`, reached by the
// Add-on's own role, which reaches nothing of gtmworks's but the Companies its rows belong to, and whether the Plan board
// is still on for one (public.plan_board_on, asked in each person's transaction but a snapshot read; erase says why). So
// a backup of the install holds the boards and a restore puts them back. Its tables are made by its own migrations
// (./migrations), each applied once, in name order, when the container starts; every table they make is on
// supabase/register.json under the Add-on.
//
// A board holds lists and Plan cards (#1368, spec #1365), and every change people make is written to the board's
// activity in the same transaction as the change itself, with who made it, when, and the values before and after. Every
// read and write runs in a transaction that tells the database the Company the gate said the person is in
// (plan_board.company): the tables' policies let it reach that Company's rows alone, and each query names it too.
//
// Every change reaches everyone on its board as it happens (#1369): once its transaction has committed, so once it is
// written and in the activity, the store hands its activity entry to whoever watches the board (`watch`), in the order
// the board's changes were made. A board's changes are made one at a time (each locks the board first, and is sent in
// the order it locked it), so their entries' ids rise in the order they are sent, and a page that read the board up to
// one entry (`contents`'s `lastChange`) takes every later one from the socket and misses none.
//
// A list's menu (#1380) acts on the whole list: copies it, moves it on its board or to another board of the Company with
// its Plan cards, moves, sorts or archives all its cards, and sets its colour, collapse, pin, card limit and who watches
// it; each act is an activity entry, and an act that changes each card is an entry for each card.
//
// A Plan card's comments (#1376) are Markdown its board's Members and Admins write, mention the board's members in, react
// to with emoji, and edit and delete when they are their own; a card's history is its comments and its other activity,
// newest first. A person watches a card or a whole board (a list, #1380), and a card's reminders reach its watchers too.
//
// A person is told of what others do on the boards they read (#1377): a mention, being put on a Plan card or a checklist
// item, a change of a card they follow, a due date coming. Each notification is made from the activity entry in the same
// transaction, and reaches the person's open pages and the browsers they allowed once it has committed.
//
// A person is sent their notifications by email too, as often as they chose and of the events they chose, once the
// install owner set a sending service (#1396); and a person emails a Plan card into a board, or a comment into a card,
// once the install receives email.
//
// This file is the store's one entry (#1701): it puts the store together from its areas under store/, one file per
// area, and says nothing else. addons/plan-board/README.md says which area lives where; a change of one area edits its
// file alone.
export { mayAdd, mayComment } from './store/access.mjs';
/** @typedef {import('./store/frame.mjs').Asker} Asker */
/** @typedef {import('./store/boards.mjs').Board} Board */
/** @typedef {import('./store/access.mjs').Access} Access */

/**
 * @param {string} url the Add-on role's connection (PLAN_BOARD_DATABASE_URL)
 * @param {{mailing?:boolean}} [options] whether the install sends email (#1396)
 */
export function boardStore(url,options={}) {
 const frame=storeFrame(url,options);
 const {pool}=frame;
 return {
  ...migrationsStore(frame),
  ...boardsStore(frame),
  ...boardMenuStore(frame),
  ...activityStore(frame),
  ...labelsStore(frame),
  ...attachmentsStore(frame),
  ...backgroundsStore(frame),
  ...stickersStore(frame),
  ...commentsStore(frame),
  ...cardsStore(frame),
  ...descriptionFilesStore(frame),
  ...listsStore(frame),
  ...remindersStore(frame),
  ...membersStore(frame),
  ...invitesStore(frame),
  ...guestsStore(frame),
  ...cardActionsStore(frame),
  ...bulkStore(frame),
  ...checklistsStore(frame),
  ...drawerStore(frame),
  ...plannerStore(frame),
  ...splitStore(frame),
  ...eraseStore(frame),
  ...templatesStore(frame),
  ...collectionsStore(frame),
  ...calendarStore(frame),
  ...notificationsStore(frame),
  ...emailStore(frame),
  end:()=>pool.end(),
 };
}
