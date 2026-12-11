import { hasDrawer } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { addressOn } from './email.mjs';
import { drawerOf } from './drawer.mjs';
import { mirrored } from './rows.mjs';

// The Inbox's "More" menu (#2596, spec #2350, ADR 0045): the person's own address for mailing cards into their Drawer, and
// the Drawer's archived cards. The Drawer itself is store/drawer.mjs's; a card is archived and sent back by the routes every
// Plan card has (store/cards.mjs changeCard `archived`), so this reads and nothing more.
//
// Email to Inbox. Each person with a Drawer has one address, made the first time it is asked for, in the same table as
// their boards' addresses (store/email.mjs): a message sent to it from their own email address is a card at the top of
// their Drawer, named and described as a board's (mail-in.mjs subjectWords). A new address ends the old one. Mail to an ended
// address, or from anyone but its person, makes nothing (store/email.mjs addressOf).
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** @param {StoreFrame} frame */
export const inboxStore=({inCompany})=>({
  /**
   * The person's own address for mailing cards into their Drawer: its secret part (`token`), which the routes write at the
   * install's receiving domain. `renew` makes a new one, which the old one no longer reaches. Refused (403 noDrawer) for
   * someone with no Drawer. @param {Asker} by @param {{renew?:unknown}} [change]
   */
  inboxEmail:(by,change={})=>inCompany(by,async db=>{
   if(!by.person||!hasDrawer(by.role)) throw new Refused(403,'noDrawer');
   if(change.renew!==undefined&&typeof change.renew!=='boolean') throw new Refused(400,'renewInvalid');
   const {board}=await drawerOf(db,by);
   const {token}=await addressOn(db,by,board,{renew:change.renew===true},'top');
   return {token};
  }),
  /**
   * The Drawer's archived cards, the newest archived first, as the person sees them (a mirror shows its card's name only
   * while they read that card's board). Theirs alone, as their Drawer is. @param {Asker} by
   */
  inboxArchived:by=>inCompany(by,async db=>{
   if(!by.person||!hasDrawer(by.role)) throw new Refused(403,'noDrawer');
   const {board}=await drawerOf(db,by);
   const cards=await db.query(`select c.id,c.name,c.mirror_of as "mirrorOf",c.archived_at as "archivedAt" from plan_board.cards c
    where c.board_id=$1 and c.archived_at is not null order by c.archived_at desc,c.id limit 1000`,[board]);
   return {cards:await mirrored(db,by,cards)};
  }),
});
