import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { sandboxServer, sandboxCommandOf, sandboxCommandOk, sandboxKeyRowsOk, sandboxRoute, sandboxSecretName } from '../lib/sandbox-command.mjs';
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

test('a command server\'s keys are passed by name, never on a command line, and read back as names only', () => {
 const keys=[{name:'ODOO_API_KEY',value:'odoo-secret-value'},{name:'GA4_TOKEN',value:'ga-secret-value'}];
 const server=sandboxServer({profile,key:'odoo',command:'uvx',args:['odoo-mcp'],keys:keys.map(key=>key.name)});
 assert.equal(server?.command,'ssh');
 // ssh is told each name before the host, and its own environment holds the value.
 const hostAt=server.args.indexOf('--');
 assert.deepEqual(server.args.slice(hostAt-4,hostAt),['-o','SendEnv=GTMW_KEY_ODOO__ODOO_API_KEY','-o','SendEnv=GTMW_KEY_ODOO__GA4_TOKEN']);
 const remote=server.args.at(-1);
 assert.equal(remote,`builtin cd -- /work/${profile} || exit 126; export ODOO_API_KEY="\${GTMW_KEY_ODOO__ODOO_API_KEY}" GA4_TOKEN="\${GTMW_KEY_ODOO__GA4_TOKEN}"; unset GTMW_KEY_ODOO__ODOO_API_KEY GTMW_KEY_ODOO__GA4_TOKEN; exec 'uvx' 'odoo-mcp'`);
 assert.equal(remote.includes('odoo-secret-value')||remote.includes('ga-secret-value'),false,'no value is in the remote command');
 assert.deepEqual(server.env,{GTMW_KEY_ODOO__ODOO_API_KEY:'${GTMW_KEY_ODOO__ODOO_API_KEY}',GTMW_KEY_ODOO__GA4_TOKEN:'${GTMW_KEY_ODOO__GA4_TOKEN}'},'the entry holds only the references');
 assert.deepEqual(sandboxCommandOf(server),{command:'uvx',args:['odoo-mcp'],keys:['ODOO_API_KEY','GA4_TOKEN']});
 // The value never travels in the entry either: only the name it is saved under and its reference.
 assert.equal(JSON.stringify(server).includes('secret-value'),false);
 assert.equal(sandboxSecretName('odoo','ODOO_API_KEY'),'GTMW_KEY_ODOO__ODOO_API_KEY');
 // A server's hyphen and a probe's underscore never share a namespace: `odoo-probe` and `odoo_probe` are two servers.
 assert.equal(sandboxSecretName('odoo_probe','ODOO_API_KEY'),'GTMW_KEY_ODOO__PROBE__ODOO_API_KEY');
 assert.notEqual(sandboxSecretName('odoo-probe','ODOO_API_KEY'),sandboxSecretName('odoo_probe','ODOO_API_KEY'));
 // In the sandbox's shell the values arrive in the client's environment: each is read under its own name and the
 // prefixed one is gone before the server starts.
 const runnable=server.args.at(-1).replace(/^builtin cd -- \S+ \|\| exit 126; /,'').replace(/exec 'uvx' 'odoo-mcp'$/,"printf '%s\\n' \"$ODOO_API_KEY\" \"$GA4_TOKEN\" \"${GTMW_KEY_ODOO__ODOO_API_KEY-unset}\"");
 const printed=execFileSync('bash',['-c',runnable],{encoding:'utf8',env:{...process.env,GTMW_KEY_ODOO__ODOO_API_KEY:'odoo-secret-value',GTMW_KEY_ODOO__GA4_TOKEN:'ga-secret-value'}});
 assert.equal(printed,'odoo-secret-value\nga-secret-value\nunset\n');
});

test('a key name outside the rule, a NUL in a value, an empty value or two keys of one name are refused', () => {
 for(const name of ['odoo_api_key','1ODOO','ODOO-KEY','ODOO KEY','',`K${'E'.repeat(64)}`,null,7]) {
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
 assert.equal(sandboxCommandOf(null),null);
 // A keyed entry: its env must hold exactly the references its command maps, each under its own key's name.
 const keyed=sandboxServer({profile,key:'odoo',command:'uvx',args:['odoo-mcp'],keys:['ODOO_API_KEY']});
 assert.equal(sandboxCommandOf({...keyed,env:{}}),null,'a keyed command without its reference is not one');
 assert.equal(sandboxCommandOf({...keyed,env:{GTMW_KEY_ODOO__ODOO_API_KEY:'${GTMW_KEY_OTHER__ODOO_API_KEY}'}}),null,'a reference of another name');
 assert.equal(sandboxCommandOf({...keyed,env:{...keyed.env,OTHER:'${OTHER}'}}),null,'an env gtmworks did not write');
 const remote=keyed.args.at(-1);
 assert.equal(sandboxCommandOf({...keyed,args:[...keyed.args.slice(0,-1),remote.replace('unset GTMW_KEY_ODOO__ODOO_API_KEY','unset GTMW_OTHER')]}),null,'the prefixed name is unset');
 assert.equal(sandboxCommandOf({...keyed,args:keyed.args.map(word=>word==='SendEnv=GTMW_KEY_ODOO__ODOO_API_KEY'?'SendEnv=GTMW_OTHER':word)}),null,'ssh is told the stored name');
});
