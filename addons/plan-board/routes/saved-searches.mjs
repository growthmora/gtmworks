import { bodyOf, id } from './requests.mjs';

// The routes of saved searches (#1865): the person's own, listed, saved and deleted. They are the person's alone, so a
// Company Viewer and a Guest, who search, save theirs too (the last element, true).
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const savedSearchesRoutes=[
 ['GET',/^\/api\/saved-searches$/,async(store,by)=>[200,await store.savedSearches(by)]],
 ['POST',/^\/api\/saved-searches$/,async(store,by,_,request)=>{ const {saved,made}=await store.saveSearch(by,await bodyOf(request)); return [made?201:200,{...saved,made}]; },true],
 ['DELETE',new RegExp(`^/api/saved-searches/${id}$`,'i'),async(store,by,[saved])=>[200,await store.deleteSavedSearch(by,saved)],true],
];
