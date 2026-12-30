import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { load } from 'js-yaml';

// Every Agent's commands share one ssh connection from the Engine to the work sandbox, and Hermes closes a quiet chat's
// terminal by ending that connection: another Agent's render was cut half way (docs/engine-probes/shared-connection.md).
// The `ssh` the Engine runs turns that one request into ssh's own "take no new command and close with the last one". What
// it does to two real terminals of the pinned Engine is scripts/check-engine-commands.py, run by the install job.
const script=readFileSync('scripts/engine-ssh.sh','utf8');
/** What the image's own ssh is given when the Engine runs `ssh <args>`. @param {import('node:test').TestContext} t @param {string[]} args */
function given(t,args) {
 const folder=mkdtempSync(join(tmpdir(),'engine-ssh-')); t.after(()=>rmSync(folder,{recursive:true,force:true}));
 const real=join(folder,'real-ssh'); const wrapped=join(folder,'ssh');
 writeFileSync(real,'#!/bin/sh\nfor each do printf "%s\\0" "$each"; done\nexit 7\n'); chmodSync(real,0o755);
 assert.ok(script.includes('exec /usr/bin/ssh "$@"'));
 writeFileSync(wrapped,script.replace('/usr/bin/ssh "$@"',`${real} "$@"`)); chmodSync(wrapped,0o755);
 const ran=spawnSync(wrapped,args,{encoding:'utf8'});
 assert.equal(ran.status,7,`the status is ssh's own: ${ran.stderr}`);
 return ran.stdout.split('\0').slice(0,-1);
}

test('closing one chat\'s terminal lets the commands of the others end, and every other call reaches ssh as it was', t => {
 const socket=['-o','ControlPath=/opt/data/cache/scratch/hermes-ssh/3cf3.sock'];
 // tools/environments/ssh.py cleanup() of the pinned Engine.
 assert.deepEqual(given(t,[...socket,'-O','exit','pn@sandbox']),[...socket,'-O','stop','pn@sandbox']);
 assert.deepEqual(given(t,[...socket,'-O','check','pn@sandbox']),[...socket,'-O','check','pn@sandbox']);
 const command=[...socket,'-p','2222','pn@sandbox','bash','-c',"echo 'a  b' \"$HOME\"\nexit 3 # * résumé",'exit',''];
 assert.deepEqual(given(t,command),command);
});

test('the Engine\'s container runs it in place of its own ssh, executable, and a release carries it', () => {
 const engine=load(readFileSync('scripts/engine-template.yml','utf8')).services.engine;
 assert.ok(engine.volumes.includes('./engine-ssh.sh:/usr/local/bin/ssh:ro'),'before /usr/bin on the Engine\'s PATH');
 assert.ok(statSync('scripts/engine-ssh.sh').mode&0o111,'the Engine can run it');
 assert.ok(readFileSync('scripts/release-assets.mjs','utf8').includes("'scripts/engine-ssh.sh'"));
 assert.equal((readFileSync('Dockerfile','utf8').match(/\/app\/scripts\/engine-ssh\.sh /g)??[]).length,2,'the image carries it for the install and the release');
});
