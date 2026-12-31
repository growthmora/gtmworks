import { join } from 'node:path';
import { build } from 'vite';
import { builtStart } from './device-files.mjs';

// The Device app's files on a development server (#5783): built as a release has them, once the first page asks for them, and
// again at each change. A page opened after a change has it; there is no hot reload.
/** @param {string} dir the app's folder @returns {() => Promise<import('./device-files.mjs').DeviceStart>} */
export function developedStart(dir) {
 const built = join(dir, '.next/dev');
 /** @type {Promise<void>|undefined} */ let ready;
 const watching = async () => {
  const watcher = /** @type {any} */ (await build({ configFile: join(dir, 'device/vite.config.mts'), mode: 'production', logLevel: 'warn', build: { outDir: join(built, 'static/device'), watch: {} } }));
  await new Promise((resolve, reject) => watcher.on('event', (/** @type {any} */ event) => {
   if (event.code === 'BUNDLE_START') console.log('Building the Device app');
   if (event.code === 'ERROR') { console.error(event.error); reject(event.error); }
   if (event.code === 'END') resolve(undefined);
   void event.result?.close?.();
  }));
 };
 // Read afresh each time, since every build names its files anew.
 return async () => { await (ready ??= watching().catch(error => { ready = undefined; throw error; })); return builtStart(built)(); };
}
