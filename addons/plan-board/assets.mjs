import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pageAreasModule } from './areas.mjs';
import { ownStickers } from './stickers.mjs';

// The Add-on's own files, read once (#1821): every file of public/, its script, the modules beside it (a card link's QR
// code, #1379; a card's kind by its name, #1378; a description's Markdown, #1373), its stylesheets (each page links them joined as one, sheetsOf below, #2801;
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
 * The page's stylesheets, every one of public/ (#1821): gtmworks's values and the Add-on's own look first, then each
 * area's own in name order, so a new area's look is a file of its own and no line here. The split screen's own (#1394) is
 * in a page drawn in it alone, and the bell's (#1377) last, on a person's page alone, as each was linked before.
 * The board's own look is one part per area under public/styles/ (#2402), in the order app.css held them, so its cascade
 * is unchanged.
 */
const styleParts=['base','board','card','share','attachments','guests','board-menu','aging','checklists','card-actions','comments','templates'];
const boardLook=['tokens.css',...styleParts.map(area=>`styles/${area}.css`)];
const sheets=[...boardLook,...readdirSync(join(here,'public')).filter(name=>/^[a-z-]+\.css$/.test(name)&&!['tokens.css','bell.css'].includes(name)).sort()];
/**
 * The stylesheets a page links, as one file each (#2801): a page opened cold asked the gate for 45 of them, each admitting
 * the person again, before its modules. Each is the files it holds joined in the order they were linked, so the cascade
 * is the one the separate files made; it is served under the assets name like them, and named so the gate passes it to a
 * visitor as one of the page's files (contract.mjs visitorPath). A board's page (`sheets`, with the split screen's and the
 * bell's look as its page needs them) and a card's embed view (`sheets-embed`, its front alone).
 */
const sheetsFiles=Object.fromEntries([false,true].flatMap(split=>[false,true].map(bell=>[sheetsOf({split,bell}),
 [...sheets.filter(name=>split||name!=='split.css'),...bell?['bell.css']:[]]])));
sheetsFiles[sheetsOf({embed:true})]=[...boardLook,'fronts.css','card-embed.css'];
for(const [name,held] of Object.entries(sheetsFiles)) {
 if(files[`/${name}`]) throw new Error(`public/${name} would be hidden by the page's own stylesheet of that name.`);
 files[`/${name}`]={type:types.css,body:Buffer.concat(held.flatMap(file=>[Buffer.from(`/* ${file} */\n`),files[`/${file}`].body,Buffer.from('\n')]))};
}
/** The one stylesheet a page links, by what it shows. @param {{split?:boolean,bell?:boolean,embed?:boolean}} page */
export function sheetsOf({split=false,bell=false,embed=false}) { return embed?'sheets-embed.css':`sheets${split?'-split':''}${bell?'-bell':''}.css`; }
/** The files a page's stylesheet holds, in their order (sheetsOf). @param {string} name */
export const sheetsIn=name=>sheetsFiles[name]??[];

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
/**
 * Every module the page's scripts import, themselves first, each once, by its path under the Add-on (`/page/start.js`):
 * a page names them all in its head (`<link rel="modulepreload">`, #2801), so a browser opening it cold asks for every one
 * at once instead of in waves, a module's imports asked for only once it arrived. A module imported only when it is
 * needed (`import()`) is left to then. @param {string[]} entries paths such as `/app.js`
 */
export function modulesOf(entries) {
 const found=new Set();
 const waiting=[...entries].reverse();
 while(waiting.length) {
  const path=/** @type {string} */(waiting.pop());
  if(found.has(path)||!files[path]) continue;
  found.add(path);
  const code=files[path].body.toString('utf8');
  const named=[...code.matchAll(/(?:^|[;\n])\s*(?:import|export)\b[^'"`;]*?\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]|(?:^|[;\n])\s*import\s*['"](\.{1,2}\/[^'"]+)['"]/g)]
   .map(match=>new URL(/** @type {string} */(match[1]??match[2]),`http://plan-board${path}`).pathname);
  waiting.push(...named.reverse());
 }
 return [...found];
}
/** Whether a path is under an assets name, this one or an old page's (#2801). */
export const underAssets=(/** @type {string} */ path)=>/^\/assets\/[0-9a-f]{16}\//.test(path);
/** The file a path names, at its own address or under the assets name, and whether it may be kept. */
export function fileAt(/** @type {string} */ path) {
 const under=`/${assetsPath}/`;
 if(path.startsWith(under)) { const file=files[path.slice(under.length-1)]; return file?{file,kept:true}:null; }
 const file=files[path];
 return file?{file,kept:false}:null;
}
