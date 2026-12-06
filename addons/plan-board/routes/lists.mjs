import { bodyOf, id } from './requests.mjs';

// The routes of a board's lists and their menu (#1368, #1380, #1701).
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const listsRoutes=[
 ['POST',new RegExp(`^/api/boards/${id}/lists$`,'i'),async(store,by,[board],request)=>[201,await store.addList(by,board,await bodyOf(request))]],
 ['PATCH',new RegExp(`^/api/lists/${id}$`,'i'),async(store,by,[list],request)=>[200,await store.changeList(by,list,await bodyOf(request))]],
 // The list menu's acts on a whole list (#1380).
 ['POST',new RegExp(`^/api/lists/${id}/copy$`,'i'),async(store,by,[list],request)=>[201,await store.copyList(by,list,await bodyOf(request))]],
 ['POST',new RegExp(`^/api/lists/${id}/move-cards$`,'i'),async(store,by,[list],request)=>[200,await store.moveAllCards(by,list,await bodyOf(request))]],
 ['POST',new RegExp(`^/api/lists/${id}/sort$`,'i'),async(store,by,[list],request)=>[200,await store.sortCards(by,list,await bodyOf(request))]],
 ['POST',new RegExp(`^/api/lists/${id}/archive-cards$`,'i'),async(store,by,[list],request)=>[200,await store.archiveCards(by,list,await bodyOf(request))]],
];
