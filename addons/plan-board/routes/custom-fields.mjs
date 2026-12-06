import { bodyOf, id } from './requests.mjs';

// The routes of a board's Custom Fields and a Plan card's values of them (#1386).
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const customFieldsRoutes=[
 ['POST',new RegExp(`^/api/boards/${id}/fields$`,'i'),async(store,by,[board],request)=>[201,await store.makeField(by,board,await bodyOf(request))]],
 ['PATCH',new RegExp(`^/api/fields/${id}$`,'i'),async(store,by,[field],request)=>[200,await store.changeField(by,field,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/fields/${id}$`,'i'),async(store,by,[field])=>[200,await store.deleteField(by,field)]],
 ['POST',new RegExp(`^/api/fields/${id}/options$`,'i'),async(store,by,[field],request)=>[201,await store.addOption(by,field,await bodyOf(request))]],
 ['PATCH',new RegExp(`^/api/options/${id}$`,'i'),async(store,by,[option],request)=>[200,await store.changeOption(by,option,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/options/${id}$`,'i'),async(store,by,[option])=>[200,await store.deleteOption(by,option)]],
 ['PUT',new RegExp(`^/api/cards/${id}/fields/${id}$`,'i'),async(store,by,[card,field],request)=>[200,await store.setFieldValue(by,card,field,await bodyOf(request))]],
];
