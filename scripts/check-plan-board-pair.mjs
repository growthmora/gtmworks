import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// A release pins the Plan board Add-on's image by digest (#1546, lib/addons.mjs), but the image is whatever built its
// registry tag: a release that changes addons/plan-board/contract.mjs without raising the Add-on's version would ship a
// gate and an Add-on that disagree, and a visitor's board would never start (#1773). The release step calls this after
// it reads the pinned image, before anything is built, with the commit that image records and the release's own commit;
// a contract that differs from this release's is refused here, with the reason and what to do. A main build pins the
// Add-on image it built from its own commit (#3410): there the pair holds by construction, and a reused main image was
// built from an older commit whose Add-on folder is this one's, so its contract.mjs is read and found the same.
const contract='addons/plan-board/contract.mjs';
/** @param {string} message */
const refuse=message=>{ console.error(`::error::${message}`); process.exit(1); };
/** @param {string} path @param {string} jq */
const gh=(path,jq)=>{
 try { return execFileSync('gh',['api',`repos/${process.env.GITHUB_REPOSITORY}/${path}`,'--jq',jq],{encoding:'utf8'}).trim(); }
 catch(error) { return refuse(`cannot read ${path}: ${String(error.stderr||error.message).trim()}`); }
};

const [version,revision,releaseCommit]=process.argv.slice(2);
if(!process.env.GITHUB_REPOSITORY) refuse('GITHUB_REPOSITORY is not set');
if(!/^\d+\.\d+\.\d+$/.test(version??'')) refuse(`not a Plan board Add-on version: ${version??''}`);
if(!/^[0-9a-f]{40}$/.test(revision??'')) refuse(`no commit for the pinned Plan board Add-on image: ${revision??''}`);
if(!/^[0-9a-f]{40}$/.test(releaseCommit??'')) refuse(`no commit for this release: ${releaseCommit??''}`);
if(revision===releaseCommit) {
 console.log(`Plan board Add-on ${version}: its pinned image was built from this release's own commit (${releaseCommit}), so ${contract} is this release's`);
 process.exit(0);
}
const atImage=Buffer.from(gh(`contents/${contract}?ref=${revision}`,'.content'),'base64');
if(!atImage.equals(readFileSync(contract)))
 refuse(`the pinned Plan board Add-on ${version} was built from ${revision}, whose ${contract} differs from this release's: the gate and the Add-on ship as a pair, so raise the Add-on's version in addons/plan-board/package.json and lib/addons.mjs and tag it plan-board-v<new version>`);
console.log(`Plan board Add-on ${version}: ${contract} at its pinned image's commit (${revision}) is this release's`);
