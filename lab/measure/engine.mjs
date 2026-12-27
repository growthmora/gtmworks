// The local app's fake Engine (scripts/cloud-hermes.mjs, unchanged) with a small door for the measuring walk: it can
// hold an answer, let it go, and give a question a worded answer. Run it from the repository instead of cloud-hermes:
//   node <this file> <repository>
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { registerHooks } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root=resolve(process.argv[2]??process.cwd());
const source=readFileSync(join(root,'scripts/cloud-hermes.mjs'),'utf8')
 .replaceAll("'../tests/",`'${pathToFileURL(join(root,'tests')).href}/`).replaceAll("from './",`from '${pathToFileURL(join(root,'scripts')).href}/`)
 +'\nglobalThis.measuredEngine=globalThis.withTaskWindow(fake);\n';
// The routes of a Task's window, a worker's log among them, stand in a file of their own that wraps the server before it starts.
const taskWindow=await import(pathToFileURL(join(root,'tests/task-window-fake.mjs')).href); taskWindow.installTaskWindowFake(); globalThis.withTaskWindow=taskWindow.withTaskWindow;
// A real model writes an answer over many seconds; the fake writes it in one burst. With `globalThis.pace=40` (through /eval) a
// piece of an answer is written every 40 ms, the turn running all the while.
globalThis.pace=0; const burst="const write=()=>{ for(const word of reply.match(/\\S+\\s*/g)??[reply]) emit(chat,'message.delta',{text:word}); };";
registerHooks({load(url,context,next) {
 const read=next(url,context); if(!url.endsWith('/tests/fake-hermes-socket/turns.mjs')) return read;
 const words=String(read.source); if(!words.includes(burst)||!words.includes('if(!written) write();')) throw new Error('the fake Engine writes its answers another way: put the pace right in lab/measure/engine.mjs');
 return {...read,source:words.replace(burst,"const write=async()=>{ for(const word of reply.match(/\\S+\\s*/g)??[reply]) { if(globalThis.pace) await new Promise(done=>setTimeout(done,globalThis.pace)); emit(chat,'message.delta',{text:word}); } };").replace('if(!written) write();','if(!written) await write();').replace('if(written) { write();','if(written) { await write();')};
}});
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
