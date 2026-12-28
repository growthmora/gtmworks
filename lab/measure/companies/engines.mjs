// A fake Engine for each of the three small Companies, as an install has one Engine per Company (ADR 0018), beside the measured
// one of up.sh: rs-learning on 127.0.0.121, rs-consultations on .122, aleem on .123, the ports the same. prepare.sh starts it:
//   node lab/measure/companies/engines.mjs <repository>
// Its door, 127.0.0.1:8656, takes /eval as engine.mjs's does, with the Engines by slug in `engines`.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root=resolve(process.argv[2]??process.cwd()); process.chdir(root);
const from=file=>import(pathToFileURL(join(root,file)).href);
const taskWindow=await from('tests/task-window-fake.mjs'); taskWindow.installTaskWindowFake();
const { fakeHermes }=await from('tests/fake-hermes.mjs');
const idOf=slug=>execFileSync('docker',['exec','-i','supabase_db_repo','psql','-U','supabase_admin','-d','postgres','-At'],{input:`select replace(id::text,'-','') from public.companies where slug='${slug}'`,encoding:'utf8'}).trim();
const measured=async code=>{ const answer=await fetch('http://127.0.0.1:8655/eval',{method:'POST',body:JSON.stringify({code})}); if(!answer.ok) throw new Error(await answer.text()); return answer.json(); };
const engines={};
for(const [slug,host] of [['rs-learning','127.0.0.121'],['rs-consultations','127.0.0.122'],['aleem','127.0.0.123']]) {
 const fake=taskWindow.withTaskWindow(await fakeHermes({host,port:8642,managementPort:9119,webhookPort:8644}));
 fake.settings.bundledPlugin=true; engines[slug]=fake;
 // The Company's own profiles (its main Agent's and its space's), as the measured Engine holds them.
 for(const name of [`co-${idOf(slug)}`,`cs-${idOf(slug)}`]) {
  const held=await measured(`return fake.settings.profiles.get(${JSON.stringify(name)})??null`);
  fake.settings.profiles.set(name,held??{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:null,description:'',description_auto:true,bot_title:null});
 }
}
createServer((request,response)=>{ let body=''; request.on('data',part=>body+=part); request.on('end',async()=>{
 try {
  if(request.url==='/eval') { const out=await new (Object.getPrototypeOf(async()=>{}).constructor)('engines',JSON.parse(body).code)(engines); response.end(JSON.stringify(out??null)); return; }
  response.statusCode=404; response.end();
 } catch(error) { response.statusCode=500; response.end(String(error?.stack??error)); }
}); }).listen(8656,'127.0.0.1',()=>console.log('ready, door on 127.0.0.1:8656'));
