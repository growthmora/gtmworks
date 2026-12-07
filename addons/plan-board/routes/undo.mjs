import { bodyOf, id } from './requests.mjs';

// The routes of undo, redo and repeat (#1391): Z, Shift+Z and R on a board, read from its activity record.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const undoRoutes=[
 ['POST',new RegExp(`^/api/boards/${id}/undo$`,'i'),async(store,by,[board],request)=>[200,await store.undo(by,board,await bodyOf(request))]],
 ['POST',new RegExp(`^/api/boards/${id}/redo$`,'i'),async(store,by,[board],request)=>[200,await store.redo(by,board,await bodyOf(request))]],
 ['POST',new RegExp(`^/api/boards/${id}/repeat$`,'i'),async(store,by,[board],request)=>[200,await store.repeat(by,board,await bodyOf(request))]],
];
