import { bodyOf, id } from './requests.mjs';

// The route of a board's views (#1387): the view a person leaves a board in, theirs alone, so a Company Viewer and a
// Guest keep theirs too.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const viewsRoutes=[
 ['PUT',new RegExp(`^/api/boards/${id}/view$`,'i'),async(store,by,[board],request)=>[200,await store.chooseView(by,board,await bodyOf(request))],true],
];
