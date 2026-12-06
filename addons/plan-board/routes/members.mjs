import { bodyOf, id } from './requests.mjs';

// The routes of who is on a board (#1370, #1701): its members, the people they are invited from, its invite link and
// the requests to join it.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const membersRoutes=[
 ['GET',new RegExp(`^/api/boards/${id}/members$`,'i'),async(store,by,[board])=>[200,await store.members(by,board)]],
 ['GET',new RegExp(`^/api/boards/${id}/people$`,'i'),async(store,by,[board],request)=>
  [200,await store.invitable(by,board,new URL(request.url??'/','http://plan-board').searchParams.get('q')?.slice(0,320)??'')]],
 ['POST',new RegExp(`^/api/boards/${id}/members$`,'i'),async(store,by,[board],request)=>[201,await store.addMember(by,board,await bodyOf(request))]],
 ['PATCH',new RegExp(`^/api/boards/${id}/members/${id}$`,'i'),async(store,by,[board,person],request)=>[200,await store.changeMember(by,board,person,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/boards/${id}/members/${id}$`,'i'),async(store,by,[board,person])=>[200,await store.removeMember(by,board,person)],true],
 ['PUT',new RegExp(`^/api/boards/${id}/link$`,'i'),async(store,by,[board],request)=>[200,await store.setLink(by,board,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/boards/${id}/link$`,'i'),async(store,by,[board])=>[200,await store.deleteLink(by,board)]],
 ['POST',new RegExp(`^/api/boards/${id}/requests$`,'i'),async(store,by,[board])=>[201,await store.ask(by,board)],true],
 ['PUT',new RegExp(`^/api/boards/${id}/requests/${id}$`,'i'),async(store,by,[board,person],request)=>[200,await store.answer(by,board,person,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/boards/${id}/requests/${id}$`,'i'),async(store,by,[board,person])=>[200,await store.answer(by,board,person,null)]],
];
