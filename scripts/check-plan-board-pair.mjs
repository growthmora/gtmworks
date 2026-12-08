import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// A release pins the Plan board Add-on's image by digest (#1546, lib/addons.mjs), but the image is whatever its
// plan-board-v<version> tag built: a release that changes addons/plan-board/contract.mjs without raising the Add-on's
// version would ship a gate and an Add-on that disagree, and a visitor's board would never start (#1773). The release
// step calls this after it reads the pinned image, before anything is built; a tag whose contract differs is refused
// here, with the reason and what to do.
const contract='addons/plan-board/contract.mjs';
/** @param {string} message */
const refuse=message=>{ console.error(`::error::${message}`); process.exit(1); };
/** @param {string} path @param {string} jq */
const gh=(path,jq)=>{
 try { return execFileSync('gh',['api',`repos/${process.env.GITHUB_REPOSITORY}/${path}`,'--jq',jq],{encoding:'utf8'}).trim(); }
 catch(error) { return refuse(`cannot read ${path}: ${String(error.stderr||error.message).trim()}`); }
};

const [version]=process.argv.slice(2);
if(!process.env.GITHUB_REPOSITORY) refuse('GITHUB_REPOSITORY is not set');
if(!/^\d+\.\d+\.\d+$/.test(version??'')) refuse(`not a Plan board Add-on version: ${version??''}`);
// The commit the tag names, peeling an annotated tag to the commit it points at.
let [type,sha]=gh(`git/ref/tags/plan-board-v${version}`,'.object.type + " " + .object.sha').split(' ');
if(type==='tag') [type,sha]=gh(`git/tags/${sha}`,'.object.type + " " + .object.sha').split(' ');
if(type!=='commit'||!/^[0-9a-f]{40}$/.test(sha??'')) refuse(`plan-board-v${version} names no commit: ${type} ${sha??''}`);
const atTag=Buffer.from(gh(`contents/${contract}?ref=${sha}`,'.content'),'base64');
if(!atTag.equals(readFileSync(contract)))
 refuse(`plan-board-v${version} names ${sha}, whose ${contract} differs from this release's: the gate and the Add-on ship as a pair, so raise the Add-on's version in addons/plan-board/package.json and lib/addons.mjs and tag it plan-board-v<new version>`);
console.log(`Plan board Add-on ${version}: ${contract} at plan-board-v${version} (${sha}) is this release's`);
