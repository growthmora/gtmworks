import { id } from './requests.mjs';

// What a board's lists do to a card that enters them (#5841, store/entering.mjs), read by whoever reads the board's rules.
/** @type {import('./requests.mjs').Route[]} */
export const enteringRoutes=[
 ['GET',new RegExp(`^/api/boards/${id}/entering$`,'i'),async(store,by,[board])=>[200,await store.entering(by,board)]],
];
