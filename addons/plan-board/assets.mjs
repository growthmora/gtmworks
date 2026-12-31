import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';
import { pageAreasModule } from './areas.mjs';
import { platforms } from './public/platforms.mjs';
import { ownStickers } from './stickers.mjs';

// The Add-on's own files, read once (#1821): every file of public/, its script, the modules beside it (a card link's QR
// code, #1379; a card's kind by its name, #1378; a description's Markdown, #1373), its stylesheets (each page links them joined as one, sheetsOf below, #2801;
// the board's own look is one file per area under public/styles/, #2402), a module for each area of the page under page/
// (#1701), each a name of letters and hyphens (contract.mjs), and
// gtmworks's own stickers, drawn for it (stickers.mjs, #1375), the logos of the platforms a channel may name (public/platforms.mjs, #5837), and the service worker that shows a person's desktop
// notifications (#1377), served at the Add-on's root so its scope is the whole Plan board. A new area's files are served
// as they are added, with no line here.
const here=dirname(fileURLToPath(import.meta.url));
const types=/** @type {Record<string,string>} */({js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8'});
/** @type {Record<string,{type:string,body:Buffer}>} */
const files=Object.fromEntries([
 ...readdirSync(join(here,'public')).filter(name=>/^[a-z-]+\.(?:js|mjs|css)$/.test(name)).map(name=>[`/${name}`,types[name.split('.')[1]]]),
 ...readdirSync(join(here,'public/styles')).filter(name=>/^[a-z-]+\.css$/.test(name)).map(name=>[`/styles/${name}`,types.css]),
 ...readdirSync(join(here,'public/page')).filter(name=>/^[a-z-]+\.js$/.test(name)).map(name=>[`/page/${name}`,types.js]),
 ...ownStickers.map(name=>[`/stickers/${name}.svg`,'image/svg+xml']),
 ...Object.keys(platforms).map(name=>[`/platforms/${name}.svg`,'image/svg+xml'])]
 .map(([path,type])=>[path,{type,body:readFileSync(join(here,'public',path.slice(1)))}]));
// And page/areas.js, which no file holds: a board's page areas imported in the order they start (areas.mjs, #1829). An
// area that says its start wrongly leaves it missing, so a board's page does not start, and says why; the Add-on's
// other pages, its API and its worker go on (tests/plan-board-areas.test.mjs fails such an area before it ships).
/** @type {unknown} */
let areasRefused=null;
try { files['/page/areas.js']={type:types.js,body:Buffer.from(pageAreasModule())}; } catch(error) { areasRefused=error; console.error(error); }

/**
 * The page's stylesheets, every one of public/ (#1821): gtmworks's values and the Add-on's own look first, then each
 * area's own in name order, so a new area's look is a file of its own and no line here. The top bar's is last, on a
 * person's page alone.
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
 * visitor as one of the page's files (contract.mjs visitorPath). A board's page (`sheets`, with the top bar's look as its
 * page needs it) and a card's embed view (`sheets-embed`, its front alone).
 */
const sheetsFiles=Object.fromEntries([false,true].map(bell=>[sheetsOf({bell}),[...sheets,...bell?['bell.css']:[]]]));
sheetsFiles[sheetsOf({embed:true})]=[...boardLook,'fronts.css','card-embed.css'];
for(const [name,held] of Object.entries(sheetsFiles)) {
 if(files[`/${name}`]) throw new Error(`public/${name} would be hidden by the page's own stylesheet of that name.`);
 files[`/${name}`]={type:types.css,body:Buffer.concat(held.flatMap(file=>[Buffer.from(`/* ${file} */\n`),files[`/${file}`].body,Buffer.from('\n')]))};
}
/** The one stylesheet a page links, by what it shows. @param {{bell?:boolean,embed?:boolean}} page */
export function sheetsOf({bell=false,embed=false}) { return embed?'sheets-embed.css':`sheets${bell?'-bell':''}.css`; }
/** The files a page's stylesheet holds, in their order (sheetsOf). @param {string} name */
export const sheetsIn=name=>sheetsFiles[name]??[];

/**
 * The scripts a page runs, bundled once as the Add-on starts (#3452, ADR 0056 item 1): a page opened cold asked the gate
 * for about 95 modules, six at a time, and its first Plan card waited for the last of them, the board's modules being one
 * knot of static imports. Each kind of page has one script, `built/<kind>.js` (pageScript below), which imports the
 * scripts the page ran one after another before (markdown.js, which reads a description and a comment (#1373), its own
 * module, app.js, on a person's page the notification socket, the search box and the menus, and page/wired.js last) in that order; rolldown keeps each module's body running in that order
 * (`strictExecutionOrder`), whatever chunk it is written into. Their code is written into a few chunks under `built/`:
 * `common` holds every module the app and a person's top bar import, `board` every module a board's page imports beside
 * them, and a module imported only when it is needed (`import()`) its own, loaded then. A board's page so asks for its
 * script and three chunks, each named under the assets name like every file, so a browser keeps them all.
 */
const pageKinds=/** @type {const} */(['','start','home','me','board-import','company-views','content-feed']);
/** The modules a page of this kind runs, in their order. @param {string} script @param {boolean} visitor */
export const modulesRun=(script,visitor)=>['/markdown.js',...script?[`/page/${script}.js`]:[],'/app.js',...visitor?[]:['/page/notes-live.js','/page/search.js','/page/menus.js'],'/page/wired.js'];
/** A kind's script's name under built/: its own module's, and `-visitor` for a visitor's. @param {string} script @param {boolean} visitor */
const kindOf=(script,visitor)=>`${script||'page'}${visitor?'-visitor':''}`;
// A visitor reads a public board alone (contract.mjs visitorPath): its page and the page that says a board is not theirs.
const kinds=pageKinds.flatMap(script=>(script===''||script==='start'?[false,true]:[false]).map(visitor=>({name:kindOf(script,visitor),modules:modulesRun(script,visitor)})));
const entries=Object.fromEntries(kinds.map(kind=>[`/built/${kind.name}.entry.js`,kind.modules.map(path=>`import '..${path}';\n`).join('')]));
const common=new Set(modulesOf(['/markdown.js','/app.js','/page/notes-live.js','/page/search.js','/page/menus.js','/page/wired.js']));
const board=new Set(modulesOf(['/page/start.js']));
const bundle=await rolldown({
 input:Object.fromEntries(kinds.map(kind=>[kind.name,`/built/${kind.name}.entry.js`])),
 platform:'browser',
 // Each module's path is written beside its code from the Add-on's public/ as root, wherever the Add-on runs from, so the
 // bundle (and the assets name made from it) is the same for the same files.
 cwd:'/',
 logLevel:'warn',
 plugins:[{
  name:'plan-board-public',
  // Every module is read from the files above, by its path under public/: nothing else is bundled.
  resolveId:(source,importer)=>importer?new URL(source,`http://plan-board${importer}`).pathname:source,
  load:id=>{
   if(entries[id]) return entries[id];
   // An area that says its start wrongly leaves page/areas.js missing: a board's page then does not start, and says why.
   if(id==='/page/areas.js'&&!files[id]) return `throw new Error(${JSON.stringify(String(areasRefused))});\nexport const areas = [];\n`;
   const file=files[id];
   if(!file) throw new Error(`public${id} is imported and is no file of the Add-on.`);
   return file.body.toString('utf8');
  },
 }],
});
const {output}=await bundle.generate({format:'es',entryFileNames:'built/[name].js',chunkFileNames:'built/[name].js',strictExecutionOrder:true,
 codeSplitting:{groups:[{name:'common',priority:2,test:id=>common.has(id)},{name:'board',priority:1,test:id=>board.has(id)}]}});
await bundle.close();
/** @type {Record<string,string[]>} each built file's static imports, by its path */
const builtImports={};
for(const chunk of output) {
 if(chunk.type!=='chunk') continue;
 if(files[`/${chunk.fileName}`]) throw new Error(`public/${chunk.fileName} would be hidden by the page's bundled script of that name.`);
 files[`/${chunk.fileName}`]={type:types.js,body:Buffer.from(chunk.code)};
 builtImports[`/${chunk.fileName}`]=chunk.imports.map(name=>`/${name}`);
}
/**
 * A page's one script and every chunk it imports, by their paths under the Add-on, the script first: the page names the
 * script and its chunks in its head (`modulepreload`), so a browser opening it cold asks for them all at once.
 * @param {string} script the page's own module under page/, or '' @param {boolean} visitor
 */
export function pageScript(script,visitor) {
 const own=`/built/${kindOf(script,visitor)}.js`;
 if(!builtImports[own]) throw new Error(`No page script is bundled for ${own}: name its page in assets.mjs pageKinds.`);
 const found=new Set();
 const waiting=[own];
 while(waiting.length) {
  const path=/** @type {string} */(waiting.shift());
  if(found.has(path)) continue;
  found.add(path);
  waiting.push(...builtImports[path]??[]);
 }
 return [...found];
}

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
 * Every module the given modules import, themselves first, each once, by its path under the Add-on (`/page/start.js`). A
 * module imported only when it is needed (`import()`) is left out. The bundle's chunks are drawn by it (#3452).
 * @param {string[]} entries paths such as `/app.js`
 */
function modulesOf(entries) {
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
