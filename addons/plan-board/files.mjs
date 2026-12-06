// The files people put on a Plan card: the images of its description (#1373), kept in the Add-on's schema, and its
// attachments, cover and uploaded stickers (#1375), kept in the install's storage (contract.mjs). How large one may be,
// what an image is, read from its own bytes, and what the viewer opens. Read by the Add-on's server (app.mjs) and its
// store (db.mjs).

/** The largest file a person puts on a Plan card: 10 MiB, whichever kind it is. */
export { largestFile } from './contract.mjs';
/**
 * An image's type, read from its own first bytes (#1373): PNG, JPEG, GIF or WebP, whatever its sender called it; null
 * for anything else (an SVG among them, which could carry a script). @param {Buffer} bytes
 */
export function imageType(bytes) {
 if(bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))) return 'image/png';
 if(bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff) return 'image/jpeg';
 if(bytes.length>=6&&['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString('latin1'))) return 'image/gif';
 if(bytes.length>=12&&bytes.subarray(0,4).toString('latin1')==='RIFF'&&bytes.subarray(8,12).toString('latin1')==='WEBP') return 'image/webp';
 return null;
}
/** The types an image is shown in place as, and may be a cover or an uploaded sticker (#1375). SVG is not one: it is a page. */
export const imageTypes=Object.freeze(['image/png','image/jpeg','image/gif','image/webp']);
/** Whether a file of this type is shown in place, in the viewer: an image, or a PDF (#1375). @param {unknown} type */
export const viewable=type=>imageTypes.includes(/** @type {string} */(type))||type==='application/pdf';
