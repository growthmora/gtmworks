import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Each build of the app names itself (#3525): Next's deploymentId, a fresh identity for every build, even of the same
// source, since two builds of one source share none of their Server Action ids (#3502). Next writes it into the page
// (`data-dpl-id`), puts it on every file a document loads, its lazily loaded ones included (`?dpl=<id>`), and sends it on
// every RSC read and Server Action (`x-deployment-id`), so a request says which build drew the document it came from.
// It is not a secret: it names a build, and opens or decrypts nothing. scripts/build.sh gives a build its identity in
// NEXT_DEPLOYMENT_ID, once, so `next build` and the workers it starts read the same one.

/** A new build's identity. */
export function freshIdentity() { return `g${randomBytes(12).toString('hex')}`; }

/** The identity a finished build was given, read from its `.next` folder; null when there is none.
 * @param {string} dir the app's folder */
export function builtIdentity(dir) {
  try { return identityOf(readFileSync(join(dir, '.next/required-server-files.json'), 'utf8')); } catch { return null; }
}

/** The identity named by a build's `required-server-files.json`, read as text wherever it is (a folder, a running
 * container); null when it names none. @param {string} serverFilesText */
export function identityOf(serverFilesText) {
  try {
    const id = JSON.parse(serverFilesText)?.config?.deploymentId;
    return typeof id === 'string' && id ? id : null;
  } catch { return null; }
}

// `node lib/build-identity.mjs fresh` prints a new build's identity (scripts/build.sh).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] !== 'fresh') { console.error('usage: node lib/build-identity.mjs fresh'); process.exit(2); }
  console.log(freshIdentity());
}
