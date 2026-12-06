import { bodyOf, id } from './requests.mjs';

// The routes of board collections (#1383): the Company's collections, made, renamed and deleted, and a board put in one
// or taken out.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const collectionsRoutes=[
 ['GET',/^\/api\/collections$/,async(store,by)=>[200,await store.collections(by)]],
 ['POST',/^\/api\/collections$/,async(store,by,_,request)=>[201,await store.makeCollection(by,await bodyOf(request))]],
 ['PATCH',new RegExp(`^/api/collections/${id}$`,'i'),async(store,by,[collection],request)=>[200,await store.renameCollection(by,collection,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/collections/${id}$`,'i'),async(store,by,[collection])=>[200,await store.deleteCollection(by,collection)]],
 ['PUT',new RegExp(`^/api/collections/${id}/boards/${id}$`,'i'),async(store,by,[collection,board])=>[200,await store.collect(by,collection,board,true)]],
 ['DELETE',new RegExp(`^/api/collections/${id}/boards/${id}$`,'i'),async(store,by,[collection,board])=>[200,await store.collect(by,collection,board,false)]],
];
