import { bodyOf, id } from './requests.mjs';

// The routes of Guests from outside the Company (#1371, #1701).
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const guestsRoutes=[
 // A Guest from outside the Company, invited by their email (#1371).
 ['POST',new RegExp(`^/api/boards/${id}/guests$`,'i'),async(store,by,[board],request)=>[201,await store.inviteGuest(by,board,await bodyOf(request))]],
 // The Company's Guests, for a Company Administrator, and one removed.
 ['GET',/^\/api\/guests$/,async(store,by)=>[200,await store.guests(by)]],
 ['DELETE',new RegExp(`^/api/guests/${id}$`,'i'),async(store,by,[person])=>[200,await store.removeGuest(by,person)]],
];
