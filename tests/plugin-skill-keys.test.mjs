import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Hermes unsets a name one Agent's Skill asks for in the commands of every Agent that has no value for it: a Skill that named
// HTTP_PROXY took the internet from the whole Company (gtmworks-plugin/skill_keys.py).
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=`
import json, sys, types
sys.path.insert(0, sys.argv[1])
import skill_keys
skill_keys.ready()
named = set(json.load(sys.stdin))
sys.modules['terminal_backends'] = types.ModuleType('terminal_backends')
kept = sys.modules['terminal_backends.env_passthrough'] = types.ModuleType('terminal_backends.env_passthrough')
kept._get_allowed = lambda: named
skill_keys.ready()
print(json.dumps(sorted(named)))
`;

test('a Skill that names what the sandbox sets itself takes it from no Agent, and its own keys stay asked for',()=>{
 const set=/^SetEnv (.+)$/m.exec(readFileSync('sandbox/sshd_config','utf8'))?.[1].split(' ').map(one=>one.split('=')[0]);
 assert.ok(set&&set.length>5);
 const shell=/m\{\^\(([A-Z|]+)\)=/.exec(readFileSync('sandbox/work-shell','utf8'))?.[1].split('|');
 assert.deepEqual(shell,['DISPLAY','XAUTHORITY']);
 const ran=spawnSync('python3',['-B','-c',script,plugin],{encoding:'utf8',input:JSON.stringify([...set,...shell??[],'TENOR_API_KEY','USDA_API_KEY'])});
 assert.equal(ran.status,0,ran.stderr);
 assert.deepEqual(JSON.parse(ran.stdout),['TENOR_API_KEY','USDA_API_KEY']);
});
