import { bodyOf } from './requests.mjs';

// The route of the split screen (#1394): the layout a person left, theirs alone, so a Company Viewer and a Guest keep
// theirs too.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const splitRoutes=[
 ['PUT',/^\/api\/me\/layout$/,async(store,by,_,request)=>[200,await store.changeLayout(by,await bodyOf(request))],true],
];
