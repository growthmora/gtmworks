// The routes of a person's Drawer (#1394): reading it, made the first time it is read. Its Plan cards are added, changed
// and moved to a board by the routes every Plan card has (routes/cards.mjs).
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const drawerRoutes=[
 ['GET',/^\/api\/me\/drawer$/,async(store,by)=>[200,await store.drawer(by)]],
];
