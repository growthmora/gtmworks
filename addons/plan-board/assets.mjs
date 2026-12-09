import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pageAreasModule } from './areas.mjs';
import { ownStickers } from './stickers.mjs';

// The Add-on's own files, read once (#1821): every file of public/, its script, the modules beside it (a card link's QR
// code, #1379; a card's kind by its name, #1378; a description's Markdown, #1373), its stylesheets (pages.mjs links them;
// the board's own look is one file per area under public/styles/, #2402), a module for each area of the page under page/
// (#1701), each a name of letters and hyphens (contract.mjs), and
// gtmworks's own stickers, drawn for it (stickers.mjs, #1375), and the service worker that shows a person's desktop
// notifications (#1377), served at the Add-on's root so its scope is the whole Plan board. A new area's files are served
// as they are added, with no line here.
const here=dirname(fileURLToPath(import.meta.url));
const types=/** @type {Record<string,string>} */({js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8'});
/** @type {Record<string,{type:string,body:Buffer}>} */
const files=Object.fromEntries([
 ...readdirSync(join(here,'public')).filter(name=>/^[a-z-]+\.(?:js|mjs|css)$/.test(name)).map(name=>[`/${name}`,types[name.split('.')[1]]]),
 ...readdirSync(join(here,'public/styles')).filter(name=>/^[a-z-]+\.css$/.test(name)).map(name=>[`/styles/${name}`,types.css]),
 ...readdirSync(join(here,'public/page')).filter(name=>/^[a-z-]+\.js$/.test(name)).map(name=>[`/page/${name}`,types.js]),
 ...ownStickers.map(name=>[`/stickers/${name}.svg`,'image/svg+xml'])]
 .map(([path,type])=>[path,{type,body:readFileSync(join(here,'public',path.slice(1)))}]));
// And page/areas.js, which no file holds: a board's page areas imported in the order they start (areas.mjs, #1829). An
// area that says its start wrongly leaves it missing, so a board's page does not start, and says why; the Add-on's
// other pages, its API and its worker go on (tests/plan-board-areas.test.mjs fails such an area before it ships).
try { files['/page/areas.js']={type:types.js,body:Buffer.from(pageAreasModule())}; } catch(error) { console.error(error); }

/**
 * Where a page links the files (#1887): under a name made from all of them, `assets/<16 hex>/`, so a browser keeps them
 * and a page loaded again asks the gate for none of them. Every file went through the gate's sign-in and Role checks
 * on every load (a board's page asked for 54), which made a board slow to open, most of all on a busy machine. The
 * name changes whenever any file does, so a page never runs a module of one release beside one of another; a file is
 * also served at its own address, as the service worker must be (its scope is the address it was served at).
 */
export const assetsName=createHash('sha256').update(Object.entries(files).sort(([one],[other])=>one<other?-1:1)
 .map(([path,file])=>`${path}\0${createHash('sha256').update(file.body).digest('hex')}`).join('\n')).digest('hex').slice(0,16);
export const assetsPath=`assets/${assetsName}`;
/** A file under the assets name kept for a year, by this browser alone (it came through a person's sign-in). */
export const keptHeaders={'Cache-Control':'private, max-age=31536000, immutable'};
/** The file a path names, at its own address or under the assets name, and whether it may be kept. */
export function fileAt(/** @type {string} */ path) {
 const under=`/${assetsPath}/`;
 if(path.startsWith(under)) { const file=files[path.slice(under.length-1)]; return file?{file,kept:true}:null; }
 const file=files[path];
 return file?{file,kept:false}:null;
}
