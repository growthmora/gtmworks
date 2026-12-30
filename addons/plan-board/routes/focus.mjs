import { bodyOf, id } from './requests.mjs';

// Focus and the board's schedule list (#5556, store/focus.mjs).
/** @type {import('./requests.mjs').Route[]} */
export const focusRoutes=[
 ['GET',new RegExp(`^/api/boards/${id}/focus$`,'i'),async(store,by,[board])=>[200,await store.focus(by,board)]],
 ['PUT',new RegExp(`^/api/boards/${id}/schedule-list$`,'i'),async(store,by,[board],request)=>[200,await store.setScheduleList(by,board,await bodyOf(request))]],
];
