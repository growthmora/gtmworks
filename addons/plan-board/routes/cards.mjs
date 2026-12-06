import { bodyOf, id, largestCardBody } from './requests.mjs';

// The routes of a list's Plan cards (#1368, #1372, #1701): adding one, changing it, its members and its reminders.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const cardsRoutes=[
 ['POST',new RegExp(`^/api/lists/${id}/cards$`,'i'),async(store,by,[list],request)=>[201,await store.addCard(by,list,await bodyOf(request))]],
 ['PATCH',new RegExp(`^/api/cards/${id}$`,'i'),async(store,by,[card],request)=>[200,await store.changeCard(by,card,await bodyOf(request,largestCardBody))]],
 // The open card (#1372): its members, its labels and the board's, and the reminders that came due.
 ['POST',new RegExp(`^/api/cards/${id}/members$`,'i'),async(store,by,[card],request)=>[200,await store.addCardMember(by,card,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/cards/${id}/members/${id}$`,'i'),async(store,by,[card,person])=>[200,await store.removeCardMember(by,card,person)]],
 ['GET',new RegExp(`^/api/cards/${id}/reminders$`,'i'),async(store,by,[card])=>[200,await store.reminders(by,card)]],
];
