import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// The files the Device app runs from (#5783), which device/vite.config.mts builds into the app's own static files, each under
// a name that carries its content, so a browser keeps it for good. `start.json` beside them says which ones start it.
// `worker` is the text of the service worker that keeps them on a device (device/worker.js), which names them all.
/** @typedef {{script:string,modules:string[],styles:string[],worker:string}} DeviceStart */
export const deviceFolder = 'static/device';
export const startFile = 'start.json';

// Said by the web server (scripts/web-server.mjs) and read by the page that starts the app (app/device/route.ts), which Next
// bundles apart from it, so it is held on `globalThis`.
const held = /** @type {Record<symbol,(() => Promise<DeviceStart>)|undefined>} */ (/** @type {unknown} */ (globalThis));
const named = Symbol.for('gtmworks.deviceStart');
/** @param {() => Promise<DeviceStart>} read */
export const startsDeviceApp = read => { held[named] = read; };
/** The files that start the Device app now served. @returns {Promise<DeviceStart>} */
export async function deviceStart() {
 const read = held[named];
 if (!read) throw new Error('This server has no Device app');
 return read();
}
/** A build's own, read once. @param {string} built the build's folder (`.next`) */
export function builtStart(built) {
 /** @type {Promise<DeviceStart>|undefined} */ let read;
 return () => read ??= readFile(join(built, deviceFolder, startFile), 'utf8').then(JSON.parse).catch(error => { read = undefined; throw error; });
}
