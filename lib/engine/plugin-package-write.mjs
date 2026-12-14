#!/usr/bin/env node
// gtmworks's plugin package written from the command line (#3206), by the contract in ./plugin-package.mjs:
//
//   node lib/engine/plugin-package-write.mjs <source folder> <package folder>   writes the package, prints its revision
//
// scripts/install.sh runs it in its node image, never on the host, before every Engine's file names the revision.
import { writePackage } from './plugin-package.mjs';

const [source,target,...rest]=process.argv.slice(2);
if(!source||!target||rest.length) {
 console.error('usage: node lib/engine/plugin-package-write.mjs <source folder> <package folder>');
 process.exitCode=2;
} else {
 writePackage(source,target).then(revision=>console.log(revision),failure=>{ console.error(failure?.message??failure); process.exitCode=1; });
}
