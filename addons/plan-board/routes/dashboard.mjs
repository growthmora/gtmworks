import { bodyOf, id } from './requests.mjs';

// The routes of a board's Dashboard (#1388): its tiles read, added, changed and removed.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const dashboardRoutes=[
 ['GET',new RegExp(`^/api/boards/${id}/dashboard$`,'i'),async(store,by,[board])=>[200,await store.dashboard(by,board)]],
 ['POST',new RegExp(`^/api/boards/${id}/dashboard/tiles$`,'i'),async(store,by,[board],request)=>[201,await store.addTile(by,board,await bodyOf(request))]],
 ['PATCH',new RegExp(`^/api/boards/${id}/dashboard/tiles/${id}$`,'i'),async(store,by,[board,tile],request)=>[200,await store.changeTile(by,board,tile.toLowerCase(),await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/boards/${id}/dashboard/tiles/${id}$`,'i'),async(store,by,[board,tile])=>[200,await store.removeTile(by,board,tile.toLowerCase())]],
];
