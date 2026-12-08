import { gateHeaders } from '../contract.mjs';
import { bodyOf, id } from './requests.mjs';

// A board's buttons pressed (#1393): a card button on an open card, or a board button in the board's head, by whoever may
// change the board's cards; made, changed and deleted as the board's rules are (routes/automation.mjs).
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const buttonsRoutes=[
 ['POST',new RegExp(`^/api/rules/${id}/press$`,'i'),async(store,by,[rule],request)=>
  [200,await store.press(by,rule,await bodyOf(request),{origin:String(request.headers[gateHeaders.origin]??'')})]],
];
