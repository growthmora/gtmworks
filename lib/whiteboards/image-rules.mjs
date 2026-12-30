import { imageTypes, maxBytes } from '../attachments.mjs';

// Which images a whiteboard takes (#5052): the kinds and the size a chat takes, read by the page and by the server.
/** @type {string[]} */
export const imageKinds = [...imageTypes];
export const largestImage = maxBytes;
