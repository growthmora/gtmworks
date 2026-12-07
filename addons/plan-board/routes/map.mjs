import { bodyOf, id } from './requests.mjs';

// The routes of a Plan card's location (#1389): set by a place found or a point on the map, and taken off.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const mapRoutes=[
 ['PUT',new RegExp(`^/api/cards/${id}/location$`,'i'),async(store,by,[card],request)=>[200,await store.setLocation(by,card,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/cards/${id}/location$`,'i'),async(store,by,[card])=>[200,await store.removeLocation(by,card)]],
];
