// Puts the app's font, its colours and the shell into each idea's one self-contained index.html: node lab/ideas/build.mjs <repository>
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here=dirname(fileURLToPath(import.meta.url)); const fonts=join(process.argv[2]??'.','components/paperclip/fonts');
const font=(file,name,weight,range)=>`@font-face{font-family:${name};font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(join(fonts,file)).toString('base64')}) format("woff2");unicode-range:${range}}`;
const css=font('InterVariable-Latin.woff2','InterVariable','100 900','U+0000-02FF,U+2000-206F,U+20AC,U+2190-2193,U+2212')+font('IBM-Plex-Sans-Arabic-400.woff2','"IBM Plex Sans Arabic"','400','U+0600-06FF,U+FE70-FEFF')+readFileSync(join(here,'shell/shell.css'),'utf8');
const js=readFileSync(join(here,'shell/shell.js'),'utf8');
for(const round of readdirSync(here).filter(name=>name.startsWith('round-'))) for(const idea of readdirSync(join(here,round))) {
 const from=join(here,round,idea,'source.html'); if(!existsSync(from)) continue;
 writeFileSync(join(here,round,idea,'index.html'),readFileSync(from,'utf8').replace('/*SHELL CSS*/',()=>css).replace('/*SHELL JS*/',()=>js)); console.log(round,idea);
}
