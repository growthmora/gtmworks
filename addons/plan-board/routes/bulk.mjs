import { bodyOf, id } from './requests.mjs';

// The route of Plan cards selected together (#1378): one act on up to 20 cards of a board, in one write.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const bulkRoutes=[
 ['POST',new RegExp(`^/api/boards/${id}/cards/bulk$`,'i'),async(store,by,[board],request)=>[200,await store.bulkCards(by,board,await bodyOf(request))]],
];
