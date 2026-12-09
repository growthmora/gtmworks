import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { sandboxServer, sandboxCommandOf, sandboxCommandOk, sandboxKeyRowsOk, sandboxRoute, sandboxSecretName, sandboxSecretOf } from '../lib/sandbox-command.mjs';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// A command MCP server (#459, ADR 0024) is handed to the Engine as ssh into the Company's work sandbox, never as the
// Owner's own command: the prefix is gtmworks's, the Owner's words are quoted after the host, and they read back exactly.
const profile='ag-0123456789abcdef0123456789abcdef';

test('the Engine is handed ssh into the sandbox, and the Owner\'s command runs from the Agent\'s own folder', () => {
 const server=sandboxServer({profile,command:'od',args:['mcp','--daemon-url','http://127.0.0.1:7456']});
 assert.equal(server?.command,'ssh');
 assert.deepEqual(server.args.slice(0,-1),[...sandboxRoute]);
 assert.equal(server.args.at(-1),`builtin cd -- /work/${profile} || exit 126; exec 'od' 'mcp' '--daemon-url' 'http://127.0.0.1:7456'`);
 assert.deepEqual(sandboxCommandOf(server),{command:'od',args:['mcp','--daemon-url','http://127.0.0.1:7456']});
});

test('the route is the terminal backend\'s own: its key, its user, its port and its pinned host key', () => {
 const route=sandboxRoute.join(' ');
 const managed=readFileSync(new URL('../scripts/engine-managed.yml',import.meta.url),'utf8');
 const pinned=name=>managed.match(new RegExp(`^  ${name}: (\\S+)$`,'m'))?.[1];
 assert.ok(route.includes(`-i ${pinned('ssh_key')}`),'the key the terminal backend uses');
 assert.ok(route.includes(`-p ${pinned('ssh_port')} -- ${pinned('ssh_user')}@${pinned('ssh_host')}`),'its port, user and host');
 assert.match(route,/StrictHostKeyChecking=yes/);
 assert.match(route,/UserKnownHostsFile=\/opt\/data\/\.ssh\/known_hosts/);
 assert.match(route,/BatchMode=yes/);
 assert.deepEqual(sandboxRoute.slice(-2),['--','pn@sandbox'],'ssh\'s options end before the host, and the Owner\'s words are the one argument after it');
});

test('any word the Owner types is one word in the sandbox\'s shell, and reads back as typed', () => {
 const args=["it's",'$(id)','`id`','a b','; rm -rf /','"q"','','--x=1','\\n',"exec 'x'",'export A="${B}"'];
 const server=sandboxServer({profile,command:'/work/tools/server.sh',args});
 assert.deepEqual(sandboxCommandOf(server),{command:'/work/tools/server.sh',args});
 // The sandbox's login shell is bash -c with the remote command: printf shows each word arrives alone and unexpanded.
 const remote=server.args.at(-1).replace(/^builtin cd -- \S+ \|\| exit 126; exec '\/work\/tools\/server\.sh'/,"printf '%s\\n'");
 const printed=execFileSync('bash',['-c',remote],{encoding:'utf8'});
 assert.equal(printed,args.map(word=>`${word}\n`).join(''));
});

test('a command that is not one program, a control character or too much is refused', () => {
 for(const command of ['', 'od mcp', 'od\n', 'a'.repeat(501), 7, null]) assert.equal(sandboxServer({profile,command,args:[]}),null,String(command));
 assert.equal(sandboxServer({profile,command:'od',args:['ok\nnext']}),null);
 assert.equal(sandboxServer({profile,command:'od',args:Array(51).fill('x')}),null);
 assert.equal(sandboxServer({profile,command:'od',args:'mcp'}),null);
 assert.equal(sandboxServer({profile:'../etc',command:'od',args:[]}),null);
 assert.equal(sandboxCommandOk('od',['mcp']),true);
});

test('a command server\'s keys are carried base64 by name, decoded to the names the server reads, and read back as names only', () => {
 const values={ODOO_API_KEY:'odoo-secret-value',GA4_TOKEN:'سطر\nثاني'};
 const keys=Object.entries(values).map(([name,value])=>({name,value}));
 const token='0123abcd';
 const server=sandboxServer({profile,key:'odoo',command:'node',args:['-e','process.stdout.write(JSON.stringify([process.env.ODOO_API_KEY,process.env.GA4_TOKEN,process.env.GTMW_KEY_ODOO__ODOO_API_KEY??"unset"]))'],keys:keys.map(key=>key.name),token});
 assert.equal(server?.command,'ssh');
 // ssh is told each name before the host, and its own environment holds the base64 value.
 const hostAt=server.args.indexOf('--');
 assert.deepEqual(server.args.slice(hostAt-4,hostAt),['-o',`SendEnv=GTMW_KEY_ODOO__${token}__ODOO_API_KEY`,'-o',`SendEnv=GTMW_KEY_ODOO__${token}__GA4_TOKEN`]);
 const remote=server.args.at(-1);
 assert.match(remote,new RegExp(`exec python3 -c '[^']*' ODOO_API_KEY GTMW_KEY_ODOO__${token}__ODOO_API_KEY GA4_TOKEN GTMW_KEY_ODOO__${token}__GA4_TOKEN -- 'node' '-e' `));
 assert.equal(remote.includes('odoo-secret-value')||remote.includes('ثاني')||remote.includes(Buffer.from(values.GA4_TOKEN).toString('base64')),false,'no value, raw or encoded, is in the remote command');
 assert.deepEqual(server.env,{[`GTMW_KEY_ODOO__${token}__ODOO_API_KEY`]:`${'${'}GTMW_KEY_ODOO__${token}__ODOO_API_KEY}`,[`GTMW_KEY_ODOO__${token}__GA4_TOKEN`]:`${'${'}GTMW_KEY_ODOO__${token}__GA4_TOKEN}`},'the entry holds only the references');
 assert.deepEqual(sandboxCommandOf(server),{command:'node',args:['-e','process.stdout.write(JSON.stringify([process.env.ODOO_API_KEY,process.env.GA4_TOKEN,process.env.GTMW_KEY_ODOO__ODOO_API_KEY??"unset"]))'],keys:['ODOO_API_KEY','GA4_TOKEN']});
 // The value never travels in the entry either: only the name it is saved under and its reference.
 assert.equal(JSON.stringify(server).includes('secret-value'),false);
 assert.equal(sandboxSecretName('odoo','ODOO_API_KEY'),'GTMW_KEY_ODOO__ODOO_API_KEY');
 // A server's hyphen and a probe's underscore never share a namespace: `odoo-probe` and `odoo_probe` are two servers.
 assert.equal(sandboxSecretName('odoo_probe','ODOO_API_KEY'),'GTMW_KEY_ODOO_UPROBE__ODOO_API_KEY');
 assert.equal(sandboxSecretName('odoo-probe','ODOO_API_KEY'),'GTMW_KEY_ODOO_HPROBE__ODOO_API_KEY');
 // A generation token also keeps a real key named like a probe prefix apart from the probe's own key.
 assert.notEqual(sandboxSecretName('odoo','PROBE__TOKEN','aaaaaaaa'),sandboxSecretName('odoo_probe','TOKEN','bbbbbbbb'));
 // The sandbox's helper decodes each base64 value into the name the server reads, whatever its bytes, and leaves no
 // prefixed name behind.
 const runnable=remote.replace(/^builtin cd -- \S+ \|\| exit 126; /,'');
 const env={...process.env}; env[sandboxSecretName('odoo','ODOO_API_KEY',token)]=Buffer.from(values.ODOO_API_KEY).toString('base64'); env[sandboxSecretName('odoo','GA4_TOKEN',token)]=Buffer.from(values.GA4_TOKEN).toString('base64');
 const printed=execFileSync('bash',['-c',runnable],{encoding:'utf8',env});
 assert.deepEqual(JSON.parse(printed),[values.ODOO_API_KEY,values.GA4_TOKEN,'unset']);
});

// #1037: no server's stored names begin with another server's, so a removal or a later save of one never takes another's.
test('a server\'s stored key names are its own, whatever another server is called', () => {
 const long='a'.repeat(63);
 const servers=['odoo','odoo-','odoo_','odoo-probe','odoo_probe','odoo__probe','odoo-1','odoo_0123abcd',long,`${long}-`,`${long}_`];
 const names=servers.flatMap(server=>['TOKEN','PROBE__TOKEN','_X'].map(name=>[server,sandboxSecretName(server,name,'0123abcd')]));
 for(const server of servers) for(const [owner,stored] of names) assert.equal(sandboxSecretOf(server,stored),owner===server,`${server} reads ${stored}`);
 assert.equal(sandboxSecretOf('odoo','GTMW_KEY_ODOO__ODOO_API_KEY'),false,'a name with no generation is no stored key');
});

test('a key that did not reach the sandbox stops the helper before the server starts', () => {
 const token='0123abcd';
 const server=sandboxServer({profile,key:'odoo',command:'node',args:['-e','process.stdout.write("started")'],keys:['ODOO_API_KEY','GA4_TOKEN'],token});
 const env={...process.env,[sandboxSecretName('odoo','ODOO_API_KEY',token)]:Buffer.from('odoo-secret-value').toString('base64')};
 const ran=spawnSync('bash',['-c',server.args.at(-1).replace(/^builtin cd -- \S+ \|\| exit 126; /,'')],{encoding:'utf8',env});
 assert.notEqual(ran.status,0);
 assert.equal(ran.stdout,'','the server never started');
 assert.match(ran.stderr,/GA4_TOKEN/);
 assert.equal(ran.stderr.includes('odoo-secret-value')||ran.stderr.includes(Buffer.from('odoo-secret-value').toString('base64')),false,'the refusal names the key, never a value');
 const bad=spawnSync('bash',['-c',server.args.at(-1).replace(/^builtin cd -- \S+ \|\| exit 126; /,'')],{encoding:'utf8',env:{...env,[sandboxSecretName('odoo','GA4_TOKEN',token)]:'not base64!'}});
 assert.notEqual(bad.status,0);
 assert.equal(bad.stdout,'','a value that is no base64 starts no server');
});

test('a key named UID, or one named like a prefixed name, reaches the server whole', () => {
 const values={UID:'the-user-id',TOKEN:'the-token','GTMW_KEY_DEMO__TOKEN':'the-prefixed-token'};
 const names=Object.keys(values);
 const token='0123abcd';
 const server=sandboxServer({profile,key:'demo',command:'node',args:['-e','process.stdout.write(JSON.stringify([process.env.UID,process.env.TOKEN,process.env.GTMW_KEY_DEMO__TOKEN]))'],keys:names,token});
 const env={...process.env};
 for(const name of names) env[sandboxSecretName('demo',name,token)]=Buffer.from(values[name]).toString('base64');
 const printed=execFileSync('bash',['-c',server.args.at(-1).replace(/^builtin cd -- \S+ \|\| exit 126; /,'')],{encoding:'utf8',env});
 assert.deepEqual(JSON.parse(printed),[values.UID,values.TOKEN,values['GTMW_KEY_DEMO__TOKEN']],'a readonly shell name and a prefixed destination both arrive');
});

test('a key name outside the rule, a NUL in a value, an empty value or two keys of one name are refused', () => {
 for(const name of ['odoo_api_key','1ODOO','ODOO-KEY','ODOO KEY','',`K${'E'.repeat(64)}`,null,7,['TOKEN']]) {
  assert.equal(sandboxKeyRowsOk([{name,value:'x'}]),false,String(name));
 }
 for(const value of ['',null,7,'a\u0000b']) assert.equal(sandboxKeyRowsOk([{name:'ODOO_API_KEY',value}]),false,String(value));
 assert.equal(sandboxKeyRowsOk([{name:'ODOO_API_KEY',value:'x'},{name:'ODOO_API_KEY',value:'y'}]),false,'two keys of one name');
 assert.equal(sandboxKeyRowsOk(Array.from({length:21},(_,at)=>({name:`KEY_${at}`,value:'x'}))),false,'too many keys');
 assert.equal(sandboxKeyRowsOk([{name:'_KEY',value:'x'},{name:'A',value:'y'}]),true);
 assert.equal(sandboxKeyRowsOk([{name:'A',value:'x',file:true},{name:'B',value:'y',file:false}]),true,'a key is given as a file or as a value');
 assert.equal(sandboxKeyRowsOk([{name:'A',value:'x',file:'yes'}]),false,'"as a file" is true or false');
 assert.equal(sandboxServer({profile,key:'odoo',command:'uvx',args:[],keys:['odoo_api_key']}),null,'a key name is refused with the command');
 assert.equal(sandboxServer({profile,key:'odoo',command:'uvx',args:[],keys:['A','A']}),null,'a duplicate name is refused');
});

test('only an entry gtmworks wrote reads back as a sandbox command', () => {
 const server=sandboxServer({profile,command:'od',args:['mcp']});
 assert.equal(sandboxCommandOf({url:'https://mcp.example/mcp'}),null);
 assert.equal(sandboxCommandOf({command:'npx',args:['-y','server']}),null,'a command in the Engine\'s own container is not one');
 assert.equal(sandboxCommandOf({...server,args:server.args.map(word=>word==='pn@sandbox'?'root@elsewhere':word)}),null);
 assert.equal(sandboxCommandOf({...server,args:[...server.args.slice(0,-1),'od mcp']}),null);
 // A shell step before exec is no command gtmworks wrote: reading it back would drop the step (#1037).
 const remoteOf=server.args.at(-1);
 assert.equal(sandboxCommandOf({...server,args:[...server.args.slice(0,-1),remoteOf.replace('exec ','export X=1; exec ')]}),null,'a setup step before exec');
 assert.equal(sandboxCommandOf(null),null);
 // A keyed entry: its env must hold exactly the references its command maps, each under its own key's name.
 const keyed=sandboxServer({profile,key:'odoo',command:'uvx',args:['odoo-mcp'],keys:['ODOO_API_KEY'],token:'0123abcd'});
 assert.equal(sandboxCommandOf({...keyed,env:{}}),null,'a keyed command without its reference is not one');
 const storedName=Object.keys(keyed.env)[0];
 assert.equal(sandboxCommandOf({...keyed,env:{[storedName]:'${GTMW_KEY_OTHER__ODOO_API_KEY}'}}),null,'a reference of another name');
 assert.equal(sandboxCommandOf({...keyed,env:{...keyed.env,OTHER:'${OTHER}'}}),null,'an env gtmworks did not write');
 const remote=keyed.args.at(-1);
 assert.equal(sandboxCommandOf({...keyed,args:[...keyed.args.slice(0,-1),remote.replace("exec python3 -c '","exec python3 -c 'x")]}),null,'the helper is gtmworks\'s own');
 assert.equal(sandboxCommandOf({...keyed,args:keyed.args.map(word=>word.startsWith('SendEnv=')?'SendEnv=GTMW_OTHER':word)}),null,'ssh is told the stored name');
});

// #1022: a key given as a file. The helper writes the value into a new file of mode 600 in a fresh directory under
// /dev/shm (the sandbox's memory, never /work), sets the key's name to that file's path, and removes the directory when
// the server ends.
const fileServer=(script,{keys=['GOOGLE_APPLICATION_CREDENTIALS','TOKEN'],files=['GOOGLE_APPLICATION_CREDENTIALS']}={})=>sandboxServer({profile,key:'ga4',command:'node',args:['-e',script],keys,files,token:'0123abcd'});
const fileEnv=values=>{ const env={...process.env}; for(const [name,value] of Object.entries(values)) env[sandboxSecretName('ga4',name,'0123abcd')]=Buffer.from(value).toString('base64'); return env; };
const runnableOf=server=>server.args.at(-1).replace(/^builtin cd -- \S+ \|\| exit 126; /,'');
const report='const fs=require("fs");const p=process.env.GOOGLE_APPLICATION_CREDENTIALS;const s=fs.statSync(p);const d=fs.statSync(require("path").dirname(p));process.stdout.write(JSON.stringify({p,content:fs.readFileSync(p,"utf8"),mode:(s.mode&0o777).toString(8),dir:(d.mode&0o777).toString(8),uid:s.uid,token:process.env.TOKEN,left:Object.keys(process.env).filter(n=>n.startsWith("GTMW_KEY_"))}))';

test('a key as a file is named on the route like any key, marked in the remote command, and read back as a file', () => {
 const server=fileServer(report);
 const remote=server.args.at(-1);
 assert.match(remote,/ @GOOGLE_APPLICATION_CREDENTIALS GTMW_KEY_GA4__0123abcd__GOOGLE_APPLICATION_CREDENTIALS TOKEN GTMW_KEY_GA4__0123abcd__TOKEN -- 'node' /);
 assert.ok(server.args.includes('SendEnv=GTMW_KEY_GA4__0123abcd__GOOGLE_APPLICATION_CREDENTIALS'));
 assert.deepEqual(sandboxCommandOf(server),{command:'node',args:['-e',report],keys:['GOOGLE_APPLICATION_CREDENTIALS','TOKEN'],files:['GOOGLE_APPLICATION_CREDENTIALS']});
 assert.deepEqual(sandboxCommandOf(fileServer(report,{files:[]})),{command:'node',args:['-e',report],keys:['GOOGLE_APPLICATION_CREDENTIALS','TOKEN']},'a card with no file key names none');
 assert.equal(fileServer(report,{files:['OTHER']}),null,'a file key is one of the server\'s keys');
 assert.equal(fileServer(report,{files:['TOKEN','TOKEN']}),null,'a file key is named once');
});

test('the server reads its file key at the path its name holds: the exact value, mode 600, in a fresh /dev/shm folder that goes when it ends', () => {
 const value='{"type":"service_account","private_key":"-----BEGIN PRIVATE KEY-----\\nسطر\\n-----END PRIVATE KEY-----\\n"}\n';
 const ran=spawnSync('bash',['-c',runnableOf(fileServer(report))],{encoding:'utf8',env:fileEnv({GOOGLE_APPLICATION_CREDENTIALS:value,TOKEN:'the-token'})});
 assert.equal(ran.status,0,ran.stderr);
 const seen=JSON.parse(ran.stdout);
 assert.match(seen.p,/^\/dev\/shm\/gtmw-key-[^/]+\/GOOGLE_APPLICATION_CREDENTIALS$/);
 assert.equal(seen.content,value,'the file holds the exact value');
 assert.equal(seen.mode,'600');
 assert.equal(seen.dir,'700','the folder is the work user\'s alone');
 assert.equal(seen.uid,process.getuid(),'the file is the user\'s the server runs as');
 assert.equal(seen.token,'the-token','a key given as a value still arrives as a value');
 assert.deepEqual(seen.left,[],'no prefixed name is left');
 assert.equal(existsSync(dirname(seen.p)),false,'the folder is gone once the server ends');
 // A second start makes a folder of its own.
 const again=JSON.parse(spawnSync('bash',['-c',runnableOf(fileServer(report))],{encoding:'utf8',env:fileEnv({GOOGLE_APPLICATION_CREDENTIALS:value,TOKEN:'t'})}).stdout);
 assert.notEqual(again.p,seen.p);
});

test('a server with a file key keeps its stdio and exit status, and a stop signal reaches it and still removes the file', async () => {
 const echo='let all="";process.stdin.on("data",d=>all+=d);process.stdin.on("end",()=>{process.stdout.write(all.toUpperCase());process.exit(3)})';
 const piped=spawnSync('bash',['-c',runnableOf(fileServer(echo))],{encoding:'utf8',input:'hello',env:fileEnv({GOOGLE_APPLICATION_CREDENTIALS:'v',TOKEN:'t'})});
 assert.equal(piped.stdout,'HELLO');
 assert.equal(piped.status,3,'the server\'s own exit status');
 const waiting='require("fs").writeFileSync(process.argv[1],process.env.GOOGLE_APPLICATION_CREDENTIALS);process.on("SIGTERM",()=>process.exit(0));setInterval(()=>{},1000)';
 const scratch=mkdtempSync(join(tmpdir(),'gtmw-')); const at=join(scratch,'path');
 const server=sandboxServer({profile,key:'ga4',command:'node',args:['-e',waiting,at],keys:['GOOGLE_APPLICATION_CREDENTIALS'],files:['GOOGLE_APPLICATION_CREDENTIALS'],token:'0123abcd'});
 assert.ok(server);
 // The helper and the server run in a process group of their own, so a failure here still ends both.
 const child=spawn('bash',['-c',runnableOf(server)],{env:fileEnv({GOOGLE_APPLICATION_CREDENTIALS:'v'}),stdio:['pipe','pipe','inherit'],detached:true});
 const ended=new Promise(done=>child.on('exit',(code,signal)=>done({code,signal})));
 const within=(promise,ms)=>Promise.race([promise,new Promise((_,fail)=>setTimeout(()=>fail(new Error(`no answer within ${ms} ms`)),ms).unref())]);
 try {
  // writeFileSync creates its file before it writes it, so wait for the path it holds, not for an empty file (#2313).
  const keyPath=/^\/dev\/shm\/gtmw-key-[^/]+\/GOOGLE_APPLICATION_CREDENTIALS$/;
  let path='';
  for(let waited=0;waited<100&&!keyPath.test(path);waited++){
   try { path=readFileSync(at,'utf8'); } catch {}
   if(!keyPath.test(path)) await new Promise(done=>setTimeout(done,50));
  }
  assert.match(path,keyPath,'the server wrote the path of its file key');
  assert.equal(readFileSync(path,'utf8'),'v');
  child.kill('SIGTERM');
  assert.deepEqual(await within(ended,10000),{code:0,signal:null},'the server got the signal and ended on its own');
  assert.equal(existsSync(dirname(path)),false,'the file is gone with its server');
 } finally {
  try { process.kill(-child.pid,'SIGKILL'); } catch {}
  rmSync(scratch,{recursive:true,force:true});
 }
});

test('a file key that did not arrive starts no server and leaves no folder', () => {
 const before=readdirSync('/dev/shm').filter(name=>name.startsWith('gtmw-key-')).length;
 const ran=spawnSync('bash',['-c',runnableOf(fileServer('process.stdout.write("started")'))],{encoding:'utf8',env:fileEnv({TOKEN:'t'})});
 assert.notEqual(ran.status,0);
 assert.equal(ran.stdout,'');
 assert.match(ran.stderr,/GOOGLE_APPLICATION_CREDENTIALS/);
 const bad=spawnSync('bash',['-c',runnableOf(fileServer('process.stdout.write("started")'))],{encoding:'utf8',env:{...fileEnv({TOKEN:'t'}),[sandboxSecretName('ga4','GOOGLE_APPLICATION_CREDENTIALS','0123abcd')]:'not base64!'}});
 assert.notEqual(bad.status,0);
 assert.equal(bad.stdout,'');
 assert.equal(readdirSync('/dev/shm').filter(name=>name.startsWith('gtmw-key-')).length,before,'no folder is left behind');
});
