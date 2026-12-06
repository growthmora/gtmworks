import { bodyOf, id } from './requests.mjs';

// The routes of a Plan card's checklists and their items (#1374, #1701).
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const checklistsRoutes=[
 // A card's checklists and their items (#1374); an item turned into a card.
 ['POST',new RegExp(`^/api/cards/${id}/checklists$`,'i'),async(store,by,[card],request)=>[201,await store.addChecklist(by,card,await bodyOf(request))]],
 ['PATCH',new RegExp(`^/api/checklists/${id}$`,'i'),async(store,by,[checklist],request)=>[200,await store.changeChecklist(by,checklist,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/checklists/${id}$`,'i'),async(store,by,[checklist])=>[200,await store.deleteChecklist(by,checklist)]],
 ['POST',new RegExp(`^/api/checklists/${id}/items$`,'i'),async(store,by,[checklist],request)=>[201,await store.addItem(by,checklist,await bodyOf(request))]],
 ['PATCH',new RegExp(`^/api/items/${id}$`,'i'),async(store,by,[item],request)=>[200,await store.changeItem(by,item,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/items/${id}$`,'i'),async(store,by,[item])=>[200,await store.deleteItem(by,item)]],
 ['POST',new RegExp(`^/api/items/${id}/card$`,'i'),async(store,by,[item])=>[201,await store.convertItem(by,item)]],
];
