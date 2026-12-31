import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { load } from 'js-yaml';
import { speechEnvs } from '../lib/engine/speech.mjs';
import { sandboxSecretName, sandboxServer } from '../lib/sandbox-command.mjs';

// Every Agent's commands share one ssh connection from the Engine to the work sandbox, and Hermes closes a quiet chat's
// terminal by ending that connection: another Agent's render was cut half way (docs/engine-probes/shared-connection.md).
// The `ssh` the Engine runs turns that one request into ssh's own "take no new command and close with the last one". What
// it does to two real terminals of the pinned Engine is scripts/check-engine-commands.py, run by the install job.
const script=readFileSync('scripts/engine-ssh.sh','utf8');
/** What the image's own ssh is given when the Engine runs `ssh <args>`, its Agents' settings as `settings` has them.
 *  @param {import('node:test').TestContext} t @param {string[]} args @param {{main?:string,agent?:string}} [settings] */
function given(t,args,settings={}) {
 const folder=mkdtempSync(join(tmpdir(),'engine-ssh-')); t.after(()=>rmSync(folder,{recursive:true,force:true}));
 const real=join(folder,'real-ssh'); const wrapped=join(folder,'ssh');
 writeFileSync(real,'#!/bin/sh\nfor each do printf "%s\\0" "$each"; done\nexit 7\n'); chmodSync(real,0o755);
 assert.ok(script.includes('exec /usr/bin/ssh "$@"'));
 mkdirSync(join(folder,'profiles','ag-1'),{recursive:true});
 if(settings.main) writeFileSync(join(folder,'config.yaml'),settings.main);
 if(settings.agent) writeFileSync(join(folder,'profiles','ag-1','config.yaml'),settings.agent);
 writeFileSync(wrapped,script.replace('/usr/bin/ssh "$@"',`${real} "$@"`).replaceAll('/opt/data/config',`${folder}/config`).replaceAll('/opt/data/profiles',`${folder}/profiles`)); chmodSync(wrapped,0o755);
 const ran=spawnSync(wrapped,args,{encoding:'utf8'});
 assert.equal(ran.status,7,`the status is ssh's own: ${ran.stderr}`);
 return ran.stdout.split('\0').slice(0,-1);
}

test('closing one chat\'s terminal lets the commands of the others end, and every other call reaches ssh as it was', t => {
 const socket=['-o','ControlPath=/opt/data/cache/scratch/hermes-ssh/3cf3.sock'];
 // tools/environments/ssh.py cleanup() of the pinned Engine.
 assert.deepEqual(given(t,[...socket,'-O','exit','pn@sandbox']),[...socket,'-O','stop','pn@sandbox']);
 assert.deepEqual(given(t,[...socket,'-O','check','pn@sandbox']),[...socket,'-O','check','pn@sandbox']);
 const command=[...socket,'-p','2222','pn@sandbox','bash','-c',"echo 'a  b' \"$HOME\"\nexit 3 # * dvořák",'exit',''];
 assert.deepEqual(given(t,command),command);
});

test('a Skill gets its own key, and nothing else its Agent\'s profile keeps', t => {
 // terminal_backends/ssh.py _build_ssh_command() of the pinned Engine.
 const command=(/** @type {string[]} */...names)=>['-o','ControlPath=/opt/data/cache/scratch/hermes-ssh/3cf3.sock','-o','ControlMaster=auto',...names.flatMap(name=>['-o',`SendEnv=${name}`]),'-p','2222','--','pn@sandbox','bash','-c','echo -o SendEnv=MCP_IN_THE_COMMAND'];
 const sent=(/** @type {string[]} */args)=>args.slice(0,args.indexOf('--')).filter(one=>one.startsWith('SendEnv=')).map(one=>one.slice(8));
 const settings={main:'mcp_servers:\n  asana:\n    oauth: {client_secret: "${ASANA_CLIENT_SECRET}"}\n',agent:'a: ${WITH_A_DEFAULT:-x}\nabout: TENOR_API_KEY finds gifs, ${TENOR_API_KEY_OLD}\n'};
 assert.deepEqual(given(t,command('TENOR_API_KEY','USDA_API_KEY'),settings),command('TENOR_API_KEY','USDA_API_KEY'),'a Skill\'s own keys go, the command untouched');
 const kept=[sandboxSecretName('odoo','ODOO_API_KEY','0a1b2c3d'),'MCP_NOTION_API_KEY',speechEnvs.deepgram,'CLAUDE_CODE_OAUTH_TOKEN','ASANA_CLIENT_SECRET','WITH_A_DEFAULT','*'];
 const whole=given(t,command('TENOR_API_KEY',...kept),settings);
 assert.deepEqual(sent(whole),['TENOR_API_KEY']);
 assert.deepEqual(whole.slice(whole.indexOf('--')),command().slice(command().indexOf('--')));
 assert.deepEqual(sent(given(t,command('TENOR_API_KEY','ASANA_CLIENT_SECRET'))),['TENOR_API_KEY','ASANA_CLIENT_SECRET'],'an Engine whose Agents have no settings yet');
 // A command server's own start keeps its keys (ADR 0061).
 const server=sandboxServer({profile:'ag-1',key:'odoo',command:'uvx',args:['odoo-mcp'],keys:['ODOO_API_KEY'],token:'0a1b2c3d'});
 assert.ok(server?.args.includes(`SendEnv=${kept[0]}`));
 assert.deepEqual(given(t,server.args,settings),server.args);
 // And the sandbox takes what the Engine sends.
 assert.equal(load(readFileSync('scripts/engine-managed.yml','utf8')).terminal.ssh_passthrough_env,true);
 assert.match(readFileSync('sandbox/sshd_config','utf8'),/^AcceptEnv \*$/m);
});

test('the Engine\'s container runs it in place of its own ssh, executable, and a release carries it', () => {
 const engine=load(readFileSync('scripts/engine-template.yml','utf8')).services.engine;
 assert.ok(engine.volumes.includes('./engine-ssh.sh:/usr/local/bin/ssh:ro'),'before /usr/bin on the Engine\'s PATH');
 assert.ok(statSync('scripts/engine-ssh.sh').mode&0o111,'the Engine can run it');
 assert.ok(readFileSync('scripts/release-assets.mjs','utf8').includes("'scripts/engine-ssh.sh'"));
 assert.equal((readFileSync('Dockerfile','utf8').match(/\/app\/scripts\/engine-ssh\.sh /g)??[]).length,2,'the image carries it for the install and the release');
});
