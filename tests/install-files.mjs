import { readFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';

// What the install*.test.mjs files share.

// The helper image the installer runs, pinned by its digest (#3186): the stand-ins below match the run by it.
export const alpineImage=readFileSync('scripts/install.sh','utf8').match(/^alpine_image=(\S+)$/m)[1];
export const nodeImage=readFileSync('scripts/install.sh','utf8').match(/^node_image=(\S+)$/m)[1];
// A source checkout names its owner in lib/repository.json (#1217), which the installer reads for a source update.
export const copyRepository=directory=>{ mkdirSync(join(directory,'lib'),{recursive:true}); copyFileSync('lib/repository.json',join(directory,'lib/repository.json')); };

// Every run writes the revision of the files its template mounts into each Engine's file (#4499), which
// tests/update-engine-files.test.mjs holds; a test about the rest of that file reads it without the line.
export const withoutFilesRevision=text=>text.replace(/^ENGINE_(FILES_REVISION|TEMPLATE|SANDBOX_IMAGE)=.*\n/gm,'');
// An Engine starts from its own release's folder (#4492), named by what is in it.
export const fromOwnRelease=command=>command.join(' ').replace(/-f \.engines\/\.releases\/[^ ]+\/scripts\/engine-template-\d+-\d+\.yml /,'-f <its release> ');
