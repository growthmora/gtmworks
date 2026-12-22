import { isUuid } from './uuid.mjs';

// Screen notes' shapes, validation and picture bytes (#4104, ADR 0077), shared by the browser's routes and the Outside
// assistant's tools. The database holds the state machine and the read policy; this module reads and writes no row.
export const bucket = 'screen-notes';
const longestImage = 2 * 1024 * 1024;
/** The image types the private bucket accepts, by extension and magic bytes. */
const imageTypes = {
 png: { type: 'image/png', ext: 'png', test: (/** @type {Uint8Array} */ b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
 jpg: { type: 'image/jpeg', ext: 'jpg', test: (/** @type {Uint8Array} */ b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
 webp: { type: 'image/webp', ext: 'webp', test: (/** @type {Uint8Array} */ b) => b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP' },
};
export const picturePath = (/** @type {string} */ company, /** @type {string} */ person, /** @type {string} */ name) =>
 `${company.toLowerCase()}/${person.toLowerCase()}/${name}`;
export const pictureShape = (/** @type {unknown} */ path) => {
 if (typeof path !== 'string') return false;
 const parts = path.split('/');
 return parts.length === 3 && isUuid(parts[0]) && isUuid(parts[1]) && /^[0-9a-f]{32}\.(png|jpg|jpeg|webp)$/.test(parts[2]);
};

/** The type and bytes of a picture data URL, or null when it is not a PNG, JPEG or WebP of at most 2 MB. @param {unknown} value @returns {{type:string,ext:string,bytes:Uint8Array}|null} */
export function pictureOf(value) {
 if (typeof value !== 'string') return null;
 const comma = value.indexOf(',');
 if (comma < 0) return null;
 const head = value.slice(0, comma), body = value.slice(comma + 1);
 const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64$/.exec(head);
 if (!match) return null;
 if (body.length > Math.ceil(longestImage / 3) * 4 + 4) return null;
 let bytes;
 try { bytes = Buffer.from(body, 'base64'); } catch { return null; }
 if (!bytes.length || bytes.length > longestImage) return null;
 for (const [ext, kind] of Object.entries(imageTypes)) if (kind.test(bytes)) return { type: kind.type, ext, bytes: new Uint8Array(bytes) };
 return null;
}

/** The page's path without its Company address (`/c/<slug>`), as a note keeps it. */
export function pagePathWithoutSlug(path, slug) {
 const given = typeof path === 'string' && path.startsWith('/') ? path.split(/[?#]/)[0] || '/' : '/';
 const prefix = `/c/${slug}`;
 const cut = given === prefix ? '/' : given.startsWith(`${prefix}/`) ? given.slice(prefix.length) : given;
 return cut || '/';
}

/** The database row as the screens and the Outside assistant read a note. */
export function noteOf(/** @type {Record<string, any>} */ row, /** @type {Map<string,string>|Record<string,string>} */ people = {}) {
 const name = (/** @type {string|null} */ id) => id ? ((people instanceof Map ? people.get(id) : people[id]) ?? null) : null;
 return {
  id: row.id,
  company: row.company_id,
  person: { id: row.person_id, name: name(row.person_id) },
  session: row.session_id,
  words: row.words ?? '',
  picked: { kind: row.picked_kind, name: row.picked_name, role: row.picked_role ?? null, markup: row.picked_markup ?? null, box: row.picked_box ?? null },
  pagePath: row.page_path,
  viewport: row.viewport,
  version: row.version,
  errors: Array.isArray(row.errors) ? row.errors : [],
  picture: row.picture ? `/api/screen-notes/${row.id}/picture?company=${row.company_id}` : null,
  hasPicture: Boolean(row.picture),
  pictureFailed: row.picture_failed === true,
  pictureDeletedAt: row.picture_deleted_at ?? null,
  voiceError: row.voice_error ?? null,
  state: row.state,
  link: row.state_link ?? null,
  question: row.question ?? null,
  answer: row.answer ?? null,
  reason: row.reason ?? null,
  approvedBy: row.approved_by ?? null,
  madeAt: row.made_at,
  sentAt: row.sent_at ?? null,
  approvedAt: row.approved_at ?? null,
  readyAt: row.ready_at ?? null,
  liveAt: row.live_at ?? null,
  sentBackAt: row.sent_back_at ?? null,
  sentBackCount: row.sent_back_count ?? 0,
  closedAt: row.closed_at ?? null,
 };
}
export const noteColumns = 'id,company_id,person_id,session_id,words,picked_kind,picked_name,picked_role,picked_markup,picked_box,page_path,viewport,version,errors,picture,picture_failed,picture_deleted_at,voice_error,state,state_link,question,answer,reason,approved_by,made_at,sent_at,approved_at,ready_at,live_at,sent_back_at,sent_back_count,closed_at';

/** The names of the people a set of notes names, by id: who said it and who approved it. */
export async function notePeople(db, rows) {
 const ids = [...new Set(rows.flatMap(row => [row.person_id, row.approved_by].filter(value => isUuid(value))))];
 if (!ids.length) return new Map();
 const { data } = await db.from('people').select('id,name').in('id', ids);
 return new Map((data ?? []).map(row => [row.id, row.name]));
}
/** The plain answer a refusal from the database is given, or null for an unexpected failure. */
export function noteRefusal(error) {
 const message = String(error?.message ?? '');
 const reason = /(?:^|\s)(screenNote[A-Za-z]+)/.exec(message)?.[1];
 if (reason) return { reason, status: error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : error.code === '22023' ? 400 : 500 };
 if (error?.code === '42501') return { reason: 'screenNoteNotAllowed', status: 403 };
 if (error?.code === 'P0002') return { reason: 'screenNoteNotFound', status: 404 };
 return null;
}
