import { bodyOf, id } from './requests.mjs';

// The routes of a board's features (#1386): each turned on or off by the board's Admins.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const featuresRoutes=[
 ['PATCH',new RegExp(`^/api/boards/${id}/features$`,'i'),async(store,by,[board],request)=>[200,await store.changeFeature(by,board,await bodyOf(request))]],
];
