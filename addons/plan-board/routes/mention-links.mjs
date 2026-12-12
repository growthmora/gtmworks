// The route of card and board mentions (#2455, store/mention-links.mjs): the names of the Plan cards and boards a
// comment or a description mentions, of those the person reads now, for the page to draw each mention.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const mentionLinksRoutes=[
 ['GET',/^\/api\/mentioned$/,async(store,by,_,request)=>{
  const asked=new URL(request.url??'/','http://plan-board').searchParams;
  return [200,await store.mentioned(by,{cards:asked.get('cards'),boards:asked.get('boards')})];
 }],
];
