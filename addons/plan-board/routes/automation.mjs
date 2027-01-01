import { bodyOf, id } from './requests.mjs';

// The routes of a board's automation rules (#1392): read with their log by whoever reads the board; made, changed,
// turned on and off and deleted by its Admins.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const automationRoutes=[
 ['GET',new RegExp(`^/api/boards/${id}/rules$`,'i'),async(store,by,[board])=>[200,await store.rules(by,board)]],
 ['POST',new RegExp(`^/api/boards/${id}/rules$`,'i'),async(store,by,[board],request)=>[201,await store.makeRule(by,board,await bodyOf(request))]],
 ['POST',new RegExp(`^/api/boards/${id}/rules/set$`,'i'),async(store,by,[board],request)=>[201,await store.makeRules(by,board,await bodyOf(request))]],
 ['GET',new RegExp(`^/api/boards/${id}/rules/log$`,'i'),async(store,by,[board],request)=>{
  const asked=new URL(request.url??'/','http://plan-board').searchParams;
  const before=Number.parseInt(asked.get('before')??'',10);
  return [200,await store.ruleLog(by,board,{rule:asked.get('rule'),before:Number.isSafeInteger(before)?before:undefined,problems:asked.get('problems')==='true'})];
 }],
 ['PATCH',new RegExp(`^/api/rules/${id}$`,'i'),async(store,by,[rule],request)=>[200,await store.changeRule(by,rule,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/rules/${id}$`,'i'),async(store,by,[rule])=>[200,await store.deleteRule(by,rule)]],
];
