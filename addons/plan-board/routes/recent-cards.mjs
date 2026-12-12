import { id } from './requests.mjs';

// The routes of Recent cards (#2451, store/recent-cards.mjs): a card noted as opened by the board's page, and the cards
// the person opened lately, for the search box; and what they opened or attached lately, for Attachment › Recent (#2551).
// Each the person's own; a Viewer has recent cards too.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const recentCardsRoutes=[
 ['POST',new RegExp(`^/api/cards/${id}/viewed$`,'i'),async(store,by,[card],request)=>{ request.resume(); return [200,await store.cardViewed(by,card)]; },true],
 ['GET',/^\/api\/me\/recent-cards$/,async(store,by)=>[200,await store.recentCards(by)]],
 // Attachment › Recent (#2551): the cards and boards the person opened lately and the links they attached, but the card asked about.
 ['GET',/^\/api\/me\/recent-to-attach$/,async(store,by,_,request)=>[200,await store.recentToAttach(by,{card:new URL(request.url??'/','http://plan-board').searchParams.get('card')??undefined})]],
];
