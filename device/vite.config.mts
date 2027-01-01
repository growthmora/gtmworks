import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import ts from 'typescript';
import packed from '../package.json' with { type: 'json' };
import { exportedNames } from '../scripts/exported-names.mjs';
import { deviceFolder, startFile, type DeviceStart } from '../lib/device-files.mjs';
import { movedPaths } from '../lib/device-screens.mjs';

// Builds the Device app (#5783, ADR 0115) from the components gtmworks's pages draw, with the compiler Next builds them with.
// `scripts/build.sh` runs it after Next's own build, and the files go out with the app's static files.
const root=join(import.meta.dirname,'..'), base=`/_next/${deviceFolder}/`;
const bridge=(name:string)=>join(import.meta.dirname,name);

/** Each server action a component imports is, on the device, a call by its name (device/server-action.ts). */
const serverActions=():Plugin=>({name:'gtmworks:server-actions',enforce:'pre',transform:{filter:{id:/\.tsx?$/,code:/['"]use server['"]/},handler(code,id) {
 const file=ts.createSourceFile(id,code,ts.ScriptTarget.Latest), [first]=file.statements;
 if(!first||!ts.isExpressionStatement(first)||!ts.isStringLiteral(first.expression)||first.expression.text!=='use server') return null;
 const names=exportedNames(code);
 return {code:`import { serverAction } from ${JSON.stringify(bridge('server-action.ts'))};\n${names.map(name=>`export const ${name}=serverAction(${JSON.stringify(name)});`).join('\n')}\n`,map:null};
}}});

/** Nothing of Next, of Node or of the server alone reaches the device: a module that asks for one fails the build by name. */
const deviceOnly=():Plugin=>({name:'gtmworks:device-only',enforce:'pre',resolveId:{filter:{id:/^(?:next(?:\/|$)|node:|server-only$)/},handler(asked,from) {
 this.error(`${from?.replace(`${root}/`,'')} asks for ${asked}, which the Device app does not have (device/vite.config.mts)`);
}}});

/** What starts the app is one script and one stylesheet: a module the first load shares with a screen fetched later stays with the
 * rest of the first load, where the bundler would give each set of them a file of its own, which pack worse and ask more often. */
const inTheStart=new Set<string>();
const startTogether=():Plugin=>({name:'gtmworks:device-together',renderStart() {
 inTheStart.clear();
 const walk=(id:string)=>{ if(inTheStart.has(id)) return; inTheStart.add(id); this.getModuleInfo(id)?.importedIds.forEach(walk); };
 for(const id of this.getModuleIds()) if(this.getModuleInfo(id)?.isEntry) walk(id);
}});

/** Writes which files start the app, for the page that starts it (app/device/route.ts), and the service worker that keeps them (#5796): those
 * and what opens each screen, with the fonts. A part loaded later still is kept once it has been asked for. */
const startsWith=():Plugin=>({name:'gtmworks:device-start',generateBundle:{order:'post',handler(_,files) {
 const entry=Object.values(files).find(file=>file.type==='chunk'&&file.isEntry);
 if(entry?.type!=='chunk') this.error('The Device app has no entry');
 const modules=new Set<string>(), styles=new Set<string>();
 const walk=(name:string)=>{ const chunk=files[name]; if(chunk?.type!=='chunk') return;
  for(const next of chunk.imports) if(!modules.has(next)) { modules.add(next); walk(next); }
  for(const style of chunk.viteMetadata?.importedCss??[]) styles.add(style); };
 walk(entry.fileName);
 const keeps=new Set([entry.fileName,...modules,...styles,...Object.keys(files).filter(name=>name.endsWith('.woff2'))]);
 const keep=(name:string)=>{ const chunk=files[name]; if(chunk?.type!=='chunk') return;
  for(const next of chunk.viteMetadata?.importedCss??[]) keeps.add(next);
  for(const next of chunk.imports) if(!keeps.has(next)) { keeps.add(next); keep(next); } };
 for(const first of [entry.fileName,...modules]) { const chunk=files[first]; if(chunk?.type==='chunk') for(const screen of chunk.dynamicImports) { keeps.add(screen); keep(screen); } }
 const release={build:process.env.NEXT_DEPLOYMENT_ID||entry.fileName,start:base+entry.fileName,files:[...keeps].map(name=>base+name),folder:base,moved:movedPaths};
 const start:DeviceStart={script:base+entry.fileName,modules:[...modules].map(name=>base+name),styles:[...styles].map(name=>base+name),
  worker:`const release = ${JSON.stringify(release)};\n${readFileSync(bridge('worker.js'),'utf8')}`};
 this.emitFile({type:'asset',fileName:startFile,source:JSON.stringify(start)});
}}});

export default defineConfig({
 root,base,publicDir:false,
 plugins:[deviceOnly(),serverActions(),react(),babel({parallel:true,presets:[reactCompilerPreset()],exclude:[/[\\/]node_modules[\\/]/,/\0rolldown\/runtime\.js/]}),startTogether(),startsWith()],
 resolve:{alias:[
  {find:/^next\/navigation$/,replacement:bridge('next-navigation.ts')},{find:/^next\/link$/,replacement:bridge('next-link.tsx')},
  {find:/^@\//,replacement:`${root}/`},
  // The one stylesheet that names files of its own (components/paperclip/theme.css) is imported by app/globals.css, and Tailwind
  // hands it on with no word of which file each rule came from.
  {find:/^\.\/fonts\//,replacement:join(root,'components/paperclip/fonts/')},
 ]},
 define:{'process.env.NEXT_DEPLOYMENT_ID':JSON.stringify(process.env.NEXT_DEPLOYMENT_ID??'')},
 build:{
  outDir:join(root,'.next',deviceFolder),emptyOutDir:true,target:packed.browserslist.map(name=>name.replace(' ','')),reportCompressedSize:false,
  rolldownOptions:{input:join(import.meta.dirname,'main.tsx'),output:{entryFileNames:'[name]-[hash].js',chunkFileNames:'[name]-[hash].js',assetFileNames:'[name]-[hash][extname]',codeSplitting:{groups:[{name:id=>inTheStart.has(id)?'start':null,debugName:'start'}]}}},
 },
});
