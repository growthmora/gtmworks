// The board a person viewed last in a Company (#4547): the one question Work and the Plan tab ask before they open the Plan
// board, by the server for the address /c/<slug>/work (lib/plan-board-gate.mjs planBoardLast) and by the browser for a press
// (lib/plan-board-open.ts). The Add-on answers it (addons/plan-board/routes/home.mjs) from what it already keeps, `board_views`.

import { isUuid } from './uuid.mjs';

/** The path a Company's Add-on is served under, behind its gate. @param {string} slug */
export const planBoardPrefix=slug=>`/c/${slug}/plan/addon`;
/** The Add-on's own path that answers it: `{board}`, a board's id or null. */
export const lastBoardPath='/api/me/last-board';
/** The Add-on's own path that answers the boards the person opened lately, the latest first (#5147): `{boards}`, `?limit=` of them. */
export const recentBoardsPath='/api/me/recent-boards';
/** How long the Add-on may take to say it before Work opens the Plan board's Home instead. */
export const lastBoardPatience=3000;
/** The board an answer names, or null for any other answer. @param {unknown} answer @returns {string|null} */
export const lastBoardOf=answer=>{
 const board=/** @type {any} */(answer)?.board;
 return isUuid(board)?board.toLowerCase():null;
};
/** Where Work opens for a person: their last board's address, or the Plan board's Home. @param {string} slug @param {string|null} board */
export const planAddress=(slug,board)=>`/c/${slug}/plan${board?`/b/${board}`:''}`;
