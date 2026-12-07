import { bodyOf } from './requests.mjs';

// The routes of Company views (#1389): the person's table or calendar across the boards they pick, and their choice of
// boards and view, theirs alone, so a Company Viewer and a Guest keep theirs too (the last element, true).
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const companyViewsRoutes=[
 ['GET',/^\/api\/company-views$/,async(store,by)=>[200,await store.companyViews(by)]],
 ['PUT',/^\/api\/company-views$/,async(store,by,_,request)=>[200,await store.chooseCompanyViews(by,await bodyOf(request))],true],
];
