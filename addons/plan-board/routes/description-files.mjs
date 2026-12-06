import { bytesOf, id } from './requests.mjs';

// The route of an image put in a Plan card's description (#1373, #1701).
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const descriptionFilesRoutes=[
 // An image put on a card from its description's editor (#1373): the file's own bytes, its name in the address.
 ['POST',new RegExp(`^/api/cards/${id}/files$`,'i'),async(store,by,[card],request)=>
  [201,await store.addFile(by,card,{name:new URL(request.url??'/','http://plan-board').searchParams.get('name'),bytes:await bytesOf(request)})]],
];
