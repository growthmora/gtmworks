import { bodyOf, id } from './requests.mjs';

// The routes of board templates (#1383): a board made a template or turned back, and a board made from one.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const templatesRoutes=[
 ['PUT',new RegExp(`^/api/boards/${id}/template$`,'i'),async(store,by,[board],request)=>[200,await store.setTemplate(by,board,await bodyOf(request))]],
 // A template's category (#2458), where the gallery files it.
 ['PUT',new RegExp(`^/api/boards/${id}/template-category$`,'i'),async(store,by,[board],request)=>[200,await store.setTemplateCategory(by,board,await bodyOf(request))]],
 ['POST',new RegExp(`^/api/boards/${id}/from-template$`,'i'),async(store,by,[board],request)=>[201,await store.fromTemplate(by,board,await bodyOf(request))]],
];
