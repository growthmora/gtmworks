// The local app's fake Engine (scripts/cloud-hermes.mjs, unchanged) with a small door for the measuring walk: it can
// hold an answer, let it go, and give a question a worded answer. Run it from the repository instead of cloud-hermes:
//   node <this file> <repository>
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root=resolve(process.argv[2]??process.cwd());
const source=readFileSync(join(root,'scripts/cloud-hermes.mjs'),'utf8')
 .replaceAll("'../tests/",`'${pathToFileURL(join(root,'tests')).href}/`).replaceAll("from './",`from '${pathToFileURL(join(root,'scripts')).href}/`)
 +'\nglobalThis.measuredEngine=fake;\n';
const copy=join(root,`node_modules/.cache/measured-engine-${process.pid}.mjs`);
writeFileSync(copy,source); try { await import(pathToFileURL(copy).href); } finally { rmSync(copy,{force:true}); }
const fake=globalThis.measuredEngine; const answers=new Map(); const plain=fake.settings.reply;
fake.settings.reply=(input,...rest)=>{ for(const [part,answer] of answers) if(String(input).includes(part)) return answer; return plain(input,...rest); };
createServer((request,response)=>{ let body=''; request.on('data',part=>body+=part); request.on('end',async()=>{
 try {
  const said=body?JSON.parse(body):{};
  if(request.url==='/answer') { answers.set(said.when,said.say); response.end('ok'); return; }
  if(request.url==='/eval') { const out=await new (Object.getPrototypeOf(async()=>{}).constructor)('fake',said.code)(fake); response.end(JSON.stringify(out??null)); return; }
  response.statusCode=404; response.end();
 } catch(error) { response.statusCode=500; response.end(String(error?.stack??error)); }
}); }).listen(8655,'127.0.0.1',()=>console.log('measuring door on 127.0.0.1:8655'));
