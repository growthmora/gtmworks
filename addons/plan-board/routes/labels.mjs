import { bodyOf, id } from './requests.mjs';

// The routes of a board's labels and a Plan card's (#1372, #1701).
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const labelsRoutes=[
 ['POST',new RegExp(`^/api/cards/${id}/labels$`,'i'),async(store,by,[card],request)=>[200,await store.addCardLabel(by,card,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/cards/${id}/labels/${id}$`,'i'),async(store,by,[card,label])=>[200,await store.removeCardLabel(by,card,label)]],
 ['POST',new RegExp(`^/api/boards/${id}/labels$`,'i'),async(store,by,[board],request)=>[201,await store.makeLabel(by,board,await bodyOf(request))]],
 ['PATCH',new RegExp(`^/api/labels/${id}$`,'i'),async(store,by,[label],request)=>[200,await store.changeLabel(by,label,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/labels/${id}$`,'i'),async(store,by,[label])=>[200,await store.deleteLabel(by,label)]],
];
