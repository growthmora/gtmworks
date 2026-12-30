import { bodyOf, id, largestCardBody } from './requests.mjs';

// "Manage this board" (#5563, store/managing.mjs): given to an Agent and taken back by a board's Admin, a person's route
// alone. And the routes of an Agent that manages the board, which app.mjs answers a member Agent with beside its others:
// every one refuses an Agent without the permission (403 agentNotManager), and their name does not end in `Routes`, so
// areas.mjs never adds them to a person's.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const managingRoutes=[
 ['PUT',new RegExp(`^/api/boards/${id}/members/${id}/manages$`,'i'),async(store,by,[board,agent],request)=>[200,await store.setManages(by,board,agent,await bodyOf(request))]],
];
/** @type {Route[]} */
export const managingAgentTools=[
 ['PATCH',new RegExp(`^/api/agent/boards/${id}$`,'i'),async(store,by,[board],request)=>[200,await store.managedBoardChange(by,board,await bodyOf(request,largestCardBody))]],
 ['POST',new RegExp(`^/api/agent/boards/${id}/lists$`,'i'),async(store,by,[board],request)=>[201,await store.managedList(by,board,await bodyOf(request))]],
 ['PATCH',new RegExp(`^/api/agent/lists/${id}$`,'i'),async(store,by,[list],request)=>[200,await store.managedListChange(by,list,await bodyOf(request))]],
 ['GET',new RegExp(`^/api/agent/boards/${id}/rules$`,'i'),async(store,by,[board])=>[200,await store.rules(by,board)]],
 ['POST',new RegExp(`^/api/agent/boards/${id}/rules$`,'i'),async(store,by,[board],request)=>[201,await store.makeRule(by,board,await bodyOf(request))]],
 ['GET',new RegExp(`^/api/agent/boards/${id}/rules/log$`,'i'),async(store,by,[board])=>[200,await store.ruleLog(by,board)]],
 ['PATCH',new RegExp(`^/api/agent/rules/${id}$`,'i'),async(store,by,[rule],request)=>[200,await store.changeRule(by,rule,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/agent/rules/${id}$`,'i'),async(store,by,[rule])=>[200,await store.deleteRule(by,rule)]],
];
