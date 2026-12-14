#!/usr/bin/env node
// gtmworks's plugin package from the command line (#3206), by the contract in ./plugin-package.mjs:
//
//   node lib/engine/plugin-package-write.mjs write <source folder> <package folder>   writes the package, prints its revision
//   node lib/engine/plugin-package-write.mjs manifest <source folder>                 prints the package's plugin.yaml
//
// scripts/install.sh runs `manifest` in its node image, never on the host, reading the source through a read-only mount:
// the container writes nothing on the host's disk, so a rootless Docker's user mapping cannot refuse it, and the
// installer copies the plugin's other files itself.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pluginFiles, pluginRevision, stampedManifest, writePackage } from './plugin-package.mjs';

const [command,source,target,...rest]=process.argv.slice(2);
const done=promise=>promise.then(text=>process.stdout.write(text),failure=>{ console.error(failure?.message??failure); process.exitCode=1; });
if(command==='write'&&source&&target&&!rest.length) done(writePackage(source,target).then(revision=>`${revision}\n`));
else if(command==='manifest'&&source&&!target) done(pluginFiles(source).then(async files=>stampedManifest(await readFile(join(source,'plugin.yaml'),'utf8'),pluginRevision(files))));
else {
 console.error('usage: node lib/engine/plugin-package-write.mjs write <source folder> <package folder> | manifest <source folder>');
 process.exitCode=2;
}
