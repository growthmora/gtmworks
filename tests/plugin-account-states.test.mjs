import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #4438: gtmworks's plugin says what each AI account of a profile's pool can do now: a used-up quota apart from a refused
// sign-in, a mark whose reset passed as working, and a sign-in the Engine took out of the pool as signed out. The entries
// are stand-ins of the shape the pinned Engine keeps (agent/credential_pool.py PooledCredential).
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sys
from types import SimpleNamespace

spec = importlib.util.spec_from_file_location('account_states', pathlib.Path(sys.argv[1]) / 'account_states.py')
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
now = 1_000_000.0
def entry(id, kind='oauth', **held):
    return SimpleNamespace(id=id, auth_type=kind, access_token='never-return-this', label='someone@example.com',
                           last_error_message='raw provider words', **{'last_status': None, 'model_cooldowns': {}, **held})
pools = {
    'openai-codex': [entry('ok'), entry('used', last_status='exhausted', last_error_code=429, last_error_reset_at=now + 60),
                     entry('back', last_status='exhausted', last_error_code=429, last_error_reset_at=now - 60),
                     entry('throttled', last_status='exhausted', last_error_code=429, last_status_at=now - 30), entry('tried', last_status='exhausted', last_error_code=503, last_status_at=now - 90),
                     entry('spent', last_status='exhausted', last_error_code=403, failure_reason='billing', last_status_at=now - 9999),
                     entry('refused', last_status='exhausted', last_error_code=401), entry('dead', last_status='dead')],
    'openrouter': [entry('key', 'api_key', last_status='exhausted', last_error_code=402), entry('badkey', 'api_key', last_status='exhausted', last_error_code=401),
                   entry('cooled', 'api_key', model_cooldowns={'one': now + 60, 'past': now - 1, 'not-in-plan': now + mod.ENTITLEMENT * 2})],
    'anthropic': None,
}
# The Engine's own reading (_exhausted_until): the named reset, else a bench from the mark, here a minute.
def until(entry, *, sole_credential=False):
    return getattr(entry, 'last_error_reset_at', None) or (entry.last_status_at + 60 if getattr(entry, 'last_status_at', None) else None)
print(json.dumps({'answer': mod.answer(pools, ['anthropic'], until, now),
    'lost': [mod.lost_sign_in(state) for state in (
        {'tokens': {}, 'last_auth_error': {'relogin_required': True}},
        {'tokens': {'access_token': 'x'}, 'last_auth_error': {'relogin_required': True}},
        {'tokens': {}, 'last_auth_error': {'relogin_required': False}}, {'tokens': {}}, None)]}))
`;

test('each account is named by its id with what it can do now, and nothing secret', () => {
 const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 const {answer,lost}=JSON.parse(ran.stdout);
 assert.deepEqual(answer.accounts.map(row=>[row.provider,row.account,row.kind,row.state,...row.cooled]),[
  ['openai-codex','ok','subscription','working'],['openai-codex','used','subscription','quota'],['openai-codex','back','subscription','working'],
  ['openai-codex','throttled','subscription','quota'],['openai-codex','tried','subscription','working'],['openai-codex','spent','subscription','quota'],
  ['openai-codex','refused','subscription','signed_out'],['openai-codex','dead','subscription','signed_out'],
  ['openrouter','key','key','quota'],['openrouter','badkey','key','key_refused'],['openrouter','cooled','key','working','one'],
  ['anthropic',null,'subscription','signed_out'],['anthropic',null,'subscription','unknown']]);
 assert.doesNotMatch(ran.stdout,/never-return-this|someone@example\.com|raw provider words/);
 assert.deepEqual(lost,[true,false,false,false,false],'only a sign-in refused for good, with no token left, is lost');
});
