import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { sandboxServer, sandboxCommandOf, sandboxCommandOk, sandboxKeyRowsOk, sandboxRoute, sandboxSecretName, sandboxSecretOf } from '../lib/sandbox-command.mjs';
import { readFileSync } from 'node:fs';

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
 assert.match(remote,new RegExp(`exec python3 -c '.*' ODOO_API_KEY GTMW_KEY_ODOO__${token}__ODOO_API_KEY GA4_TOKEN GTMW_KEY_ODOO__${token}__GA4_TOKEN -- 'node' '-e' `));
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
