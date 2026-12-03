// The rules an Agent's Library holds every name and every upload to, shared by the screen, the routes and the Engine
// driver (#194, #1263), with nothing of the Engine in them so the browser can load them.
//
// The largest file a person uploads to an Agent's Library (#1263): the size gtmworks serves a download back at
// (lib/engine/files.mjs), so every file uploaded downloads back whole. The plugin holds the same number
// (lib/engine/gtmworks-plugin/library.py LIMIT), and the app's middleware passes a body of this size on whole
// (next.config.mjs). The browser checks it before a byte is sent.
export const libraryUploadLimit=25*1024*1024;
// One name of a Library path: not empty, at most 128 characters, not `.` or `..`, not hidden, and no slash, backslash,
// colon, NUL or other control character. The plugin holds the same rule (library.py NAME).
/** @param {unknown} part */
export const libraryName=part=>typeof part==='string'&&!!part&&part.length<=128&&part!=='.'&&part!=='..'&&!part.startsWith('.')&&!/[/:\\\u0000-\u001f\u007f]/.test(part);
