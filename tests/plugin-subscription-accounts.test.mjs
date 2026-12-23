import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #4163: the plugin's route answers each listed subscription account's entry id, email and usage ownership, never a
// token, a token preview or any other claim. ChatGPT's email comes from the token's claims; Claude's from Anthropic's
// profile route, asked once per token owner, with refused and slow answers null and asked again on a later visit.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import base64, importlib.util, json, pathlib, sys, time

spec = importlib.util.spec_from_file_location('subscription_accounts', pathlib.Path(sys.argv[1]) / 'subscription_accounts.py')
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

def jwt(claims):
    part = lambda value: base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip('=')
    return part({'alg': 'none'}) + '.' + part(claims) + '.sig'

def cache():
    class Cache:
        def __init__(self): self.emails = {}; self.usage = {}
        def get(self, key): return self.emails.get(key)
        def set(self, key, email): self.emails[key] = email
        def get_usage(self, provider): return self.usage.get(provider)
        def set_usage(self, provider, entry_id, stamp): self.usage[provider] = (entry_id, stamp)
    return Cache()

profile = jwt({'https://' + '.'.join(('api', 'openai', 'com')) + '/profile': {'email': 'profile@example.com'}, 'sub': 'never-return-this'})
only = jwt({'email': 'only@example.com', 'account_id': 'never-return-this-either'})
neither = jwt({'sub': 'no-email-here'})
entries = [
    {'provider': 'openai-codex', 'account': 'codex-profile', 'token': profile, 'identity': None},
    {'provider': 'openai-codex', 'account': 'codex-only', 'token': only, 'identity': None},
    {'provider': 'openai-codex', 'account': 'codex-neither', 'token': neither, 'identity': None},
]
out = {}
out['codex'] = mod.answer(entries, {}, get=lambda token: None)['accounts']
out['codex_keys'] = sorted(out['codex'][0].keys())
out['codex_text'] = json.dumps(out['codex'])
for secret in [profile, only, neither, 'never-return-this', 'never-return-this-either', 'no-email-here']:
    assert secret not in out['codex_text'], secret

# Claude: answered is kept once per token; refused and slow are null, not kept, and asked again on a later visit.
c = cache(); calls = []
def answered(token):
    calls.append(token)
    return {'account': {'email': 'claude@example.com'}, 'other': 'never-return-this'}
claude = [
    {'provider': 'anthropic', 'account': 'claude-1', 'token': 'sk-ant-oat01-first', 'identity': None},
    {'provider': 'anthropic', 'account': 'claude-2', 'token': 'sk-ant-oat01-refused', 'identity': None},
    {'provider': 'anthropic', 'account': 'claude-3', 'token': 'sk-ant-oat01-slow', 'identity': None},
]
def fetch(token):
    if token.endswith('refused'):
        calls.append(token); return None
    if token.endswith('slow'):
        calls.append(token); time.sleep(2); return {'account': {'email': 'late@example.com'}}
    return answered(token)
first = mod.answer(claude, {}, get=fetch, cache=c, timeout=0.05)['accounts']
assert [row['email'] for row in first] == ['claude@example.com', None, None], first
assert sorted(first[0].keys()) == ['account', 'email', 'provider', 'usage'], first[0]
assert 'never-return-this' not in json.dumps(first) and 'sk-ant-oat01' not in json.dumps(first)
assert 'late@example.com' not in json.dumps(first)
count_before = len(calls)
second = mod.answer(claude, {}, get=fetch, cache=c, timeout=0.05)['accounts']
assert second[0]['email'] == 'claude@example.com', 'answered email kept'
assert second[1]['email'] is None and second[2]['email'] is None, 'failed and slow stay null'
assert calls.count('sk-ant-oat01-first') == 1, 'asked once per token owner'
assert calls.count('sk-ant-oat01-refused') == 2, 'refused asked again on a later visit'
assert calls.count('sk-ant-oat01-slow') == 2, 'slow asked again on a later visit'
assert len(calls) > count_before
out['claude'] = second

# Usage belongs to the account it was read for.
refreshed = []
codex_one = [{'provider': 'openai-codex', 'account': 'c1', 'token': profile, 'identity': 'codex:acct:sub'}]
out['own'] = mod.answer(codex_one, {'openai-codex': {'identity': 'codex:acct:sub', 'fetched_at': 't1'}}, refresh=refreshed.append)['accounts'][0]['usage']
out['other'] = mod.answer(codex_one, {'openai-codex': {'identity': 'codex:other:sub', 'fetched_at': 't1'}}, refresh=refreshed.append)['accounts'][0]['usage']
out['none'] = mod.answer(codex_one, {'openai-codex': None}, refresh=refreshed.append)['accounts'][0]['usage']
out['refreshed'] = len(refreshed)

# Claude's snapshot carries no identity: the entry id it was seen with is the change that hides it until a fresh read lands.
cc = cache()
claude_one = [{'provider': 'anthropic', 'account': 'a1', 'token': 'sk-ant-oat01-account', 'identity': None}]
snap = {'anthropic': {'identity': None, 'fetched_at': 't1'}}
out['claude_own'] = mod.answer(claude_one, snap, cache=cc, refresh=refreshed.append)['accounts'][0]['usage']
claude_two = [{'provider': 'anthropic', 'account': 'a2', 'token': 'sk-ant-oat01-other', 'identity': None}]
out['claude_other'] = mod.answer(claude_two, snap, cache=cc, refresh=refreshed.append)['accounts'][0]['usage']
out['claude_new'] = mod.answer(claude_two, {'anthropic': {'identity': None, 'fetched_at': 't2'}}, cache=cc)['accounts'][0]['usage']
out['claude_record'] = list(cc.get_usage('anthropic'))
out['claude_refreshed'] = len(refreshed)

# A provider with several accounts carries per-account usage in the model list; its one slot belongs to none of them.
many = [
    {'provider': 'openai-codex', 'account': 'm1', 'token': profile, 'identity': 'codex:a:1'},
    {'provider': 'openai-codex', 'account': 'm2', 'token': only, 'identity': 'codex:b:2'},
]
out['many'] = [row['usage'] for row in mod.answer(many, {'openai-codex': {'identity': 'codex:a:1', 'fetched_at': 't1'}}, refresh=refreshed.append)['accounts']]
out['refreshed_after_many'] = len(refreshed)

# The route wrapper itself: root pool entries read under the root scope, snapshots and usage records in the current
# profile's scope, and the email cache in the root's own plugin data.
import contextlib, sqlite3, tempfile, types, datetime
root_dir = tempfile.mkdtemp()
db_path = root_dir + '/data.db'
scopes = []
@contextlib.contextmanager
def scope(name):
    scopes.append(name)
    yield
profiles_mod = types.ModuleType('hermes_cli.web_server_profiles')
profiles_mod._config_profile_scope = scope
hermes_cli = types.ModuleType('hermes_cli'); hermes_cli.__path__ = []
hermes_cli.web_server_profiles = profiles_mod
plugins_mod = types.ModuleType('plugins'); plugins_mod.__path__ = []
storage_mod = types.ModuleType('plugins.plugin_storage')
storage_mod.plugin_db = lambda name: sqlite3.connect(db_path)
plugins_mod.plugin_storage = storage_mod
agent_mod = types.ModuleType('agent'); agent_mod.__path__ = []
pool_mod = types.ModuleType('agent.credential_pool')
cache_mod = types.ModuleType('agent.account_usage_cache')
usage_mod = types.ModuleType('agent.account_usage')
class Entry:
    def __init__(self, id, token):
        self.id = id; self.access_token = token; self.auth_type = 'oauth'; self.source = 'device_code'
        self.runtime_api_key = token; self.runtime_base_url = None
class Pool:
    def __init__(self, rows): self._rows = rows
    def entries(self): return self._rows
entries_by_provider = {
    'openai-codex': [Entry('c1', profile)],
    'anthropic': [Entry('a1', 'sk-ant-oat01-wrapper')],
}
pool_mod.load_pool = lambda provider: Pool(entries_by_provider.get(provider, []))
class Snapshot:
    def __init__(self, identity, stamp):
        self.identity = identity; self.fetched_at = datetime.datetime.fromisoformat(stamp)
snapshots = {
    'openai-codex': Snapshot('codex:acct:sub', '2026-12-23T00:00:00+00:00'),
    'anthropic': Snapshot(None, '2026-12-23T00:00:00+00:00'),
}
cache_mod._identity_id_for = lambda provider, entry: 'codex:acct:sub' if provider == 'openai-codex' else 'fp:claude'
cache_mod.cached_account_usage = lambda provider: snapshots.get(provider)
cache_mod._key = lambda provider, identity=None, base_url=None: (provider, identity, base_url)
cache_mod._claim_refresh = lambda key, now: True
cache_mod._release_refresh = lambda key: None
usage_mod.fetch_account_usage = lambda *args, **kwargs: None
agent_mod.credential_pool = pool_mod; agent_mod.account_usage_cache = cache_mod; agent_mod.account_usage = usage_mod
for name, module in {
    'hermes_cli': hermes_cli, 'hermes_cli.web_server_profiles': profiles_mod,
    'plugins': plugins_mod, 'plugins.plugin_storage': storage_mod,
    'agent': agent_mod, 'agent.credential_pool': pool_mod,
    'agent.account_usage_cache': cache_mod, 'agent.account_usage': usage_mod,
}.items():
    sys.modules[name] = module
mod._claude_profile_get = lambda token: {'account': {'email': 'claude@example.com'}}
wrapper = mod.accounts()
out['wrapper'] = wrapper
out['wrapper_scopes'] = scopes
out['wrapper_text'] = json.dumps(wrapper)
for secret in [profile, 'sk-ant-oat01-wrapper', 'device_code']:
    assert secret not in out['wrapper_text'], secret
wrapper_second = mod.accounts()
assert wrapper_second == wrapper, 'the email cache and usage record are reused'
assert not any('sk-ant-oat01' in str(row) for row in wrapper['accounts'])

print(json.dumps(out))
`;
const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
assert.equal(ran.status,0,ran.stderr);
const out=JSON.parse(ran.stdout);

test('a ChatGPT token answers its profile email or its email claim, and null when neither, with no token or other claim', () => {
 assert.deepEqual(out.codex.map(row=>row.email),['profile@example.com','only@example.com',null]);
 assert.deepEqual(out.codex_keys,['account','email','provider','usage']);
 assert.equal(out.codex_text.includes('never-return-this'),false,'no other token claim leaves the route');
 assert.equal(out.codex_text.includes('"sub"'),false);
});

test('Claude answers its profile email once per token, and refused or slow answers are null and asked again later', () => {
 assert.deepEqual(out.claude.map(row=>row.email),['claude@example.com',null,null]);
});

test('the one provider slot is shown only for the account it was read with; a changed account is refreshed', () => {
 assert.equal(out.own,true);
 assert.equal(out.other,false);
 assert.equal(out.none,null);
 assert.equal(out.refreshed,2,'a slot read for another account or missing asks for the current account\'s own read');
 assert.equal(out.claude_own,true);
 assert.equal(out.claude_other,false,'Claude hides a slot seen with another entry id');
 assert.equal(out.claude_new,true,'a fresh snapshot belongs to the current account');
 assert.deepEqual(out.claude_record,['a2','t2']);
 assert.equal(out.claude_refreshed,3);
 assert.deepEqual(out.many,[null,null]);
 assert.equal(out.refreshed_after_many,3);
});

test('the plugin route reads the root pool and keeps Claude\'s email in the root\'s own data, never returning a token', () => {
 assert.deepEqual(out.wrapper,{accounts:[
  {provider:'openai-codex',account:'c1',email:'profile@example.com',usage:true},
  {provider:'anthropic',account:'a1',email:'claude@example.com',usage:true}]});
 assert.ok(out.wrapper_scopes.includes('default'),'the root pool and email cache are read under the root profile');
 assert.equal(out.wrapper_text.includes('sk-ant-oat01'),false);
});
