import { randomUUID } from 'node:crypto';
import { imageType } from '../../addons/plan-board/contract.mjs';
import { serviceDb } from '../company-engine.mjs';
import { isUuid } from '../uuid.mjs';
import { imageKinds, largestImage } from './image-rules.mjs';
import { readBoard } from './server.mjs';

// The images on whiteboards (#5052, ADR 0092): each in its board's folder of the private `whiteboards` bucket, which only the
// server's own key reaches. The board is asked first, as the person it is done for: who reads it reads its images, who may
// change it adds one. A board deleted for good has its folder emptied by the worker (./image-drops.mjs).
/** @typedef {import('./server.mjs').Db} Db */
export const bucket = 'whiteboards';
const folder = (/** @type {any} */ service) => (service ?? serviceDb()).storage.from(bucket);
const invalid = (/** @type {string} */ message) => ({ error: { code: '22023', message } });
/** The board alone, as the person reads it: what is on it is not asked for. @param {Db} db @param {string} board */
const head = async (db, board) => { const read = await readBoard(db, board, Number.MAX_SAFE_INTEGER); return 'error' in read ? read : { board: read.answer.board }; };
const readOnly = { error: { code: '42501', message: 'whiteboardReadOnly' } };

/** An image a person puts on a board: its id. What it is, is read from its own bytes. @param {Db} db @param {{board:string,bytes:Uint8Array,service?:any}} given @returns {Promise<{image:string}|{error:any}>} */
export async function putImage(db, { board, bytes, service }) {
 const asked = await head(db, board); if ('error' in asked) return asked; if (!asked.board.edits) return readOnly;
 const type = imageType(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
 if (!type || !imageKinds.includes(type) || bytes.byteLength > largestImage) return invalid('whiteboardImageInvalid');
 const image = randomUUID(); const { error } = await folder(service).upload(`${board.toLowerCase()}/${image}`, bytes, { contentType: type });
 return error ? { error } : { image };
}

/** An image of a board the person may read; null when there is none. @param {Db} db @param {{board:string,image:string,service?:any}} asked @returns {Promise<{file:Blob}|{error:any}|null>} */
export async function readImage(db, { board, image, service }) {
 const asked = await head(db, board); if ('error' in asked) return asked; if (!isUuid(image)) return null;
 const { data, error } = await folder(service).download(`${board.toLowerCase()}/${image.toLowerCase()}`);
 return error || !data ? null : { file: data };
}

/** The images of one board copied to another of the same Company, under the same ids, for a person who reads the first and may
 * change the second: those that came. @param {Db} db @param {{board:string,from:unknown,images:unknown,service?:any}} asked @returns {Promise<{images:string[]}|{error:any}>} */
export async function copyImages(db, { board, from, images, service }) {
 if (!isUuid(from) || !Array.isArray(images) || images.length > 500 || !images.every(isUuid)) return invalid('whiteboardInvalid');
 const [source, target] = await Promise.all([head(db, from), head(db, board)]);
 if ('error' in source) return source; if ('error' in target) return target;
 if (!target.board.edits || source.board.company !== target.board.company) return readOnly;
 return { images: await copied(service, from, board, images) };
}
/** @param {any} service @param {string} from @param {string} to @param {string[]} images */
async function copied(service, from, to, images) {
 const files = folder(service); const all = [...new Set(images.map(image => image.toLowerCase()))]; /** @type {string[]} */ const came = [];
 // A few at a time, so a board of many images does not open a request for each at once.
 for (let at = 0; at < all.length; at += 8) await Promise.all(all.slice(at, at + 8).map(async image => {
  const { error } = await files.copy(`${from.toLowerCase()}/${image}`, `${to.toLowerCase()}/${image}`);
  // One pasted there before is there already.
  if (!error || /already exists|duplicate/i.test(String(error.message ?? ''))) came.push(image);
 }));
 return came;
}

/** A copied board's images, brought to the copy, which its maker has just made of a board they read. @param {Db} db @param {string} from @param {string} to @param {any} [service] */
export async function copyBoardImages(db, from, to, service) {
 const read = await readBoard(db, to); if ('error' in read) return;
 const images = read.answer.items.flatMap(item => !('removed' in item) && item.kind === 'image' && isUuid(item.data?.image) ? [item.data.image] : []);
 if (images.length) await copied(service, from, to, images);
}
