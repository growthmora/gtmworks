import { bodyOf, cursorOf, id } from './requests.mjs';

// The routes of the board menu (#1381, #1701).
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const boardMenuRoutes=[
 ['PATCH',new RegExp(`^/api/boards/${id}$`,'i'),async(store,by,[board],request)=>[200,await store.changeBoard(by,board,await bodyOf(request))]],
 // The board menu (#1381): a person's own star and watch (a Viewer's too), a copy, a closed board deleted, joining a
 // board whose Company editing is on, and its archived items.
 ['PUT',new RegExp(`^/api/boards/${id}/star$`,'i'),async(store,by,[board],request)=>[200,await store.star(by,board,await bodyOf(request))],true],
 ['PUT',new RegExp(`^/api/boards/${id}/watch$`,'i'),async(store,by,[board],request)=>[200,await store.watchBoard(by,board,await bodyOf(request))],true],
 ['POST',new RegExp(`^/api/boards/${id}/copy$`,'i'),async(store,by,[board],request)=>[201,await store.copyBoard(by,board,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/boards/${id}$`,'i'),async(store,by,[board])=>[200,await store.deleteBoard(by,board)]],
 ['POST',new RegExp(`^/api/boards/${id}/join$`,'i'),async(store,by,[board])=>[201,await store.joinBoard(by,board)]],
 ['GET',new RegExp(`^/api/boards/${id}/archived$`,'i'),async(store,by,[board],request)=>{
  const asked=new URL(request.url??'/','http://plan-board').searchParams;
  return [200,await store.archived(by,board,{q:asked.get('q')?.slice(0,512)??'',after:cursorOf(asked.get('after'))})];
 }],
 ['POST',new RegExp(`^/api/boards/${id}/archived$`,'i'),async(store,by,[board],request)=>[200,await store.archivedAct(by,board,await bodyOf(request))]],
];
