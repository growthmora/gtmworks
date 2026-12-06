// The route of the Plan board's search (#1390): the cards and boards a search finds, of those the person reads. A
// Company Viewer and a Guest search too; a visitor to a public board has no search (store/search.mjs).
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const searchRoutes=[
 ['GET',/^\/api\/search$/,async(store,by,_,request)=>{
  const asked=new URL(request.url??'/','http://plan-board').searchParams;
  const limit=Number(asked.get('limit'));
  // The search page's own filters (store/search.mjs, pageFiltersOf).
  const filters=Object.fromEntries(['updated','board','closed','starred','descriptions','sort'].map(name=>[name,asked.get(name)]));
  return [200,await store.search(by,asked.get('q')??'',{limit:Number.isSafeInteger(limit)&&limit>0?limit:undefined,filters})];
 }],
];
