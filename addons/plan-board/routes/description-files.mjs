import { storedOf } from './attachments.mjs';
import { id } from './requests.mjs';
import { Refused } from '../refused.mjs';

// The route of an image put in a Plan card's description (#1373, #1701).
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const descriptionFilesRoutes=[
 // An image put on a card from its description's editor (#1373): the file gtmworks's gate stored for the request, as an
 // attachment's is (#1719), with the name the page sent it by.
 ['POST',new RegExp(`^/api/cards/${id}/files$`,'i'),async(store,by,[card],request)=>{
  const file=storedOf(request);
  if(!file) throw new Refused(400,'fileMissing');
  return [201,await store.addFile(by,card,{name:file.name,stored:file.stored})];
 }],
];
