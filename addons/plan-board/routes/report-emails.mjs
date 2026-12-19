import { bodyOf, id } from './requests.mjs';

// The routes of a board's report emails (#3704, store/report-emails.mjs): the person's own choices, read and set.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const reportEmailsRoutes=[
 ['GET',new RegExp(`^/api/boards/${id}/report-emails$`,'i'),async(store,by,[board])=>[200,await store.reportEmails(by,board)]],
 ['PUT',new RegExp(`^/api/boards/${id}/report-emails$`,'i'),async(store,by,[board],request)=>[200,await store.setReportEmail(by,board,await bodyOf(request))]],
];
