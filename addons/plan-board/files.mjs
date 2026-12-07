// The files people put on a Plan card: the images of its description (#1373), its attachments, cover and uploaded
// stickers (#1375), all kept in the install's storage (contract.mjs, #1719), each at most `largestFile` there. What an
// image is, read from its own bytes, is the contract's, since gtmworks's gate reads an upload's type by it too
// (lib/plan-board-files.mjs); here, what the viewer opens. Read by the Add-on's server (app.mjs) and its store (db.mjs).
import { imageTypes } from './contract.mjs';

export { imageType, imageTypes } from './contract.mjs';
/** Whether a file of this type is shown in place, in the viewer: an image, or a PDF (#1375). @param {unknown} type */
export const viewable=type=>imageTypes.includes(/** @type {string} */(type))||type==='application/pdf';
