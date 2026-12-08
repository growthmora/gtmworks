import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// A release pins the Plan board Add-on's image by digest (#1546, lib/addons.mjs), but the image is whatever built its
// registry tag: a release that changes addons/plan-board/contract.mjs without raising the Add-on's version would ship a
// gate and an Add-on that disagree, and a visitor's board would never start (#1773). The release step calls this after
// it reads the pinned image, before anything is built, with the commit that image records; a contract that differs from
// this release's is refused here, with the reason and what to do.
const contract='addons/plan-board/contract.mjs';
/** @param {string} message */
const refuse=message=>{ console.error(`::error::${message}`); process.exit(1); };
/** @param {string} path @param {string} jq */
const gh=(path,jq)=>{
 try { return execFileSync('gh',['api',`repos/${process.env.GITHUB_REPOSITORY}/${path}`,'--jq',jq],{encoding:'utf8'}).trim(); }
 catch(error) { return refuse(`cannot read ${path}: ${String(error.stderr||error.message).trim()}`); }
};

const [version,revision]=process.argv.slice(2);
if(!process.env.GITHUB_REPOSITORY) refuse('GITHUB_REPOSITORY is not set');
if(!/^\d+\.\d+\.\d+$/.test(version??'')) refuse(`not a Plan board Add-on version: ${version??''}`);
if(!/^[0-9a-f]{40}$/.test(revision??'')) refuse(`no commit for the pinned Plan board Add-on image: ${revision??''}`);
const atImage=Buffer.from(gh(`contents/${contract}?ref=${revision}`,'.content'),'base64');
if(!atImage.equals(readFileSync(contract)))
 refuse(`the pinned Plan board Add-on ${version} was built from ${revision}, whose ${contract} differs from this release's: the gate and the Add-on ship as a pair, so raise the Add-on's version in addons/plan-board/package.json and lib/addons.mjs and tag it plan-board-v<new version>`);
console.log(`Plan board Add-on ${version}: ${contract} at its pinned image's commit (${revision}) is this release's`);
