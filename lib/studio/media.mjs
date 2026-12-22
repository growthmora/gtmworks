import { randomUUID } from 'node:crypto';
import { supabaseSettings } from '../supabase-settings.mjs';
import { isUuid } from '../uuid.mjs';
import { mediaName } from './slides.mjs';

// The pictures and videos of a Company's posts (lab): each in its Company's folder of the private bucket `studio`, under
// a new name that is never used again, so it may be kept by the browser for good. Only the server's own key reaches the
// bucket; app/api/studio/media asks who the person is first. A file is what its bytes say it is, never what its sender did.

export const largestMedia = 50 * 1024 * 1024;
const kinds = /** @type {Record<string,string>} */ ({ png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm' });
/** @param {Buffer} bytes */
export function mediaKind(bytes) {
 const head = bytes.subarray(0, 12), latin = head.toString('latin1');
 if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
 if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpg';
 if (latin.startsWith('GIF87a') || latin.startsWith('GIF89a')) return 'gif';
 if (latin.startsWith('RIFF') && latin.slice(8, 12) === 'WEBP') return 'webp';
 if (latin.slice(4, 8) === 'ftyp') return 'mp4';
 if (head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return 'webm';
 return null;
}
const storageOf = (env = process.env) => { const url = supabaseSettings(env).url, key = env.SUPABASE_SERVICE_ROLE_KEY; return url && key ? { url: url.replace(/\/$/, ''), key } : null; };
const pathOf = (/** @type {string} */ company, /** @type {string} */ name) => { if (!isUuid(company) || !mediaName(name)) throw new Error('A Studio file is named by its Company and its own name.'); return `${company.toLowerCase()}/${name}`; };

/**
 * A file kept for a Company: its new name, or why not.
 * @param {string} company @param {ReadableStream<Uint8Array>|null} body
 * @returns {Promise<{name:string}|{refused:'tooLarge'|'notMedia'|'unavailable'}>}
 */
export async function keepMedia(company, body, { storage = storageOf(), fetching = fetch } = {}) {
 if (!storage) return { refused: 'unavailable' };
 /** @type {Uint8Array[]} */
 const parts = []; let size = 0;
 if (body) for await (const part of /** @type {any} */ (body)) { size += part.byteLength; if (size > largestMedia) return { refused: 'tooLarge' }; parts.push(part); }
 const bytes = Buffer.concat(parts), kind = mediaKind(bytes);
 if (!kind) return { refused: 'notMedia' };
 const name = `${randomUUID()}.${kind}`;
 const answer = await fetching(`${storage.url}/storage/v1/object/studio/${pathOf(company, name)}`, { method: 'POST', headers: { authorization: `Bearer ${storage.key}`, apikey: storage.key, 'content-type': kinds[kind], 'x-upsert': 'false' }, body: bytes, signal: AbortSignal.timeout(60000) }).catch(() => null);
 await answer?.body?.cancel();
 return answer?.ok ? { name } : { refused: 'unavailable' };
}
/** A Company's file as the storage answers it, a part of it when a player asks for a part. @param {string} company @param {string} name @param {string|null} [range] */
export async function readMedia(company, name, range = null, { storage = storageOf(), fetching = fetch } = {}) {
 if (!storage || !isUuid(company) || !mediaName(name)) return null;
 const answer = await fetching(`${storage.url}/storage/v1/object/authenticated/studio/${pathOf(company, name)}`, { headers: { authorization: `Bearer ${storage.key}`, apikey: storage.key, ...(range ? { range } : {}) }, signal: AbortSignal.timeout(60000) }).catch(() => null);
 if (!answer?.ok) { await answer?.body?.cancel(); return null; }
 return { answer, type: kinds[name.split('.')[1]] };
}
