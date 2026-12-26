// The route of the Plan board's search (#1390): the cards and boards a search finds, of those the person reads. A
// Company Viewer and a Guest search too; a visitor to a public board has no search (store/search.mjs).
import { searchFiltersOf } from '../public/saved-searches.mjs';

/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const searchRoutes=[
 ['GET',/^\/api\/search$/,async(store,by,_,request)=>{
  const asked=new URL(request.url??'/','http://plan-board').searchParams;
  const limit=Number(asked.get('limit'));
  // The app's search box shows a card by its name alone (`names`), as many as `limit`.
  // The search page's own filters (store/search.mjs, pageFiltersOf), as its address holds them.
  const filters=searchFiltersOf(asked);
  return [200,await store.search(by,asked.get('q')??'',{limit:Number.isSafeInteger(limit)&&limit>0?limit:undefined,filters,names:asked.get('names')==='1'})];
 }],
];
