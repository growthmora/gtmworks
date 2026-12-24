import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #4449 (ADR 0080): one sign-in of an App for every Agent an Administrator picked, by the plugin's own code inside the
// Engine. What each profile's folder holds after a step is asserted: a picked Agent's files are links to one set of
// files, an Agent nobody picked has none, and no file is left when nobody has the App. The plugin's Python runs on real
// folders with stand-ins for the Engine's own modules; the probe runs it on the pinned Engine with a vendor that rotates
// its refresh token (docs/engine-probes/shared-app-sign-in.md).
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const prelude=String.raw`
import importlib.util, json, os, pathlib, shutil, sys, tempfile, types
import yaml
base = pathlib.Path(tempfile.mkdtemp())
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
stub('hermes_constants', get_default_hermes_root=lambda: base)
stub('hermes_cli')
stub('hermes_cli.config', read_user_config_raw=lambda path: yaml.safe_load(path.read_text()) if path.exists() else {})
spec = importlib.util.spec_from_file_location('app_sign_ins', pathlib.Path(sys.argv[1]) / 'app_sign_ins.py')
s = importlib.util.module_from_spec(spec); spec.loader.exec_module(s)
A, B, C, D = 'co-' + 'a' * 32, 'ag-' + 'b' * 32, 'ag-' + 'c' * 32, 'ag-' + 'd' * 32
URL = 'https://mcp.vendor.example/mcp'
def on(name, url=URL, enabled=True):
    home = base / 'profiles' / name
    home.mkdir(parents=True, exist_ok=True)
    (home / 'config.yaml').write_text(yaml.safe_dump({'mcp_servers': {'miro': {'url': url, 'auth': 'oauth', 'enabled': enabled}}}))
for name in (A, B, C, D):
    on(name)
def tokens(name):
    return base / 'profiles' / name / 'mcp-tokens'
def signed(name, token, ends=100):
    """A sign-in as the Engine finishes one: the profile's files removed (its lock kept), then files of its own."""
    folder = tokens(name); folder.mkdir(exist_ok=True)
    for ending in ('.json', '.client.json', '.meta.json', '.cimd-off'):
        (folder / f'miro{ending}').unlink(missing_ok=True)
    (folder / 'miro.json').write_text(json.dumps({'access_token': token, 'refresh_token': 'r-' + token, 'expires_at': ends}))
    (folder / 'miro.client.json').write_text(json.dumps({'client_id': 'c-' + token}))
    (folder / 'miro.meta.json').write_text('{}')
def holds(name):
    path = tokens(name) / 'miro.json'
    return json.loads(path.read_text())['access_token'] or None if path.exists() else None
def own(name):
    path = tokens(name) / 'miro.json'
    return path.is_file() and not path.is_symlink()
def empty(path):
    """The empty sign-in an Agent that lost the App has, until the Engine starts again: no token, and a client that is none."""
    return path.is_file() and not path.is_symlink() and path.read_text() in [json.dumps(held) for held in s.EMPTY.values()]
def files():
    return sorted(str(path.relative_to(base)) for path in base.rglob('*') if 'mcp-tokens' in path.parts and not path.is_dir() and not empty(path))
def said(**values):
    print(json.dumps(values))
`;
/** @param {string} script @returns {any} */
const run=script=>{
 const ran=spawnSync('python3',['-c',`${prelude}\n${script}`,plugin],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 return JSON.parse(ran.stdout);
};

test('one sign-in reaches every picked Agent as a link, an Agent nobody picked has none, and a renewal by any is everyone\'s', () => {
 const out=run(String.raw`
waiting = s.join('miro', [A, B, C])
before = [holds(name) for name in (A, B, C, D)]
signed(A, 'first')
shared = s.share('miro', A)
after = [holds(name) for name in (A, B, C, D)]
# The Engine writes a renewed token through the link, to the file it points at.
pathlib.Path(os.path.realpath(tokens(B) / 'miro.json')).write_text(json.dumps({'access_token': 'renewed', 'expires_at': 200}))
real = [str(path.relative_to(base)) for path in base.rglob('miro*') if path.is_file() and not path.is_symlink()]
said(waiting=waiting, before=before, shared=shared, after=after, renewed=[holds(name) for name in (A, B, C, D)], own=[own(name) for name in (A, B, C)],
     locks=len({os.path.realpath(tokens(name) / 'miro.json.refresh.lock') for name in (A, B, C)}), unpicked=tokens(D).exists(), real=sorted(real), again=s.share('miro', A))
`);
 assert.equal(out.waiting.shared,false);
 assert.deepEqual(out.before,[null,null,null,null],'an Agent picked before the sign-in waits for it');
 assert.equal(out.shared.shared,true);
 assert.equal(out.shared.profiles.length,3);
 assert.deepEqual(out.after,['first','first','first',null]);
 assert.deepEqual(out.renewed,['renewed','renewed','renewed',null]);
 assert.deepEqual(out.own,[false,false,false]);
 assert.equal(out.locks,1,'one renewal lock for all of them');
 assert.equal(out.unpicked,false);
 assert.equal(out.real.length,4,'the token, the client, the vendor\'s addresses and the lock are kept once');
 assert.ok(out.real.every((/** @type {string} */ path)=>path.startsWith('mcp-tokens/shared/')));
 assert.deepEqual(out.again,out.shared,'asked again, nothing changes');
});

test('an Agent picked later is given the sign-in there is, one made for a single Agent before this included', () => {
 const out=run(String.raw`
signed(A, 'alone')
(tokens(A) / 'miro.json.refresh.lock').write_text('')
first = own(A)
joined = s.join('miro', [B])
said(first=first, joined=joined, holds=[holds(name) for name in (A, B, C)], own=[own(A), own(B)])
`);
 assert.equal(out.first,true);
 assert.equal(out.joined.shared,true);
 assert.deepEqual(out.holds,['alone','alone',null]);
 assert.deepEqual(out.own,[false,false],'moved, never copied');
});

test('a new sign-in in one Agent is everyone\'s, those signed in on their own before included, and the others keep theirs until it finishes', () => {
 const out=run(String.raw`
signed(D, 'alone')
s.join('miro', [A, B]); signed(A, 'first')
s.share('miro', A)
separate = holds(D)
for ending in ('.json', '.client.json', '.meta.json'):
    (tokens(B) / f'miro{ending}').unlink()
during = [holds(A), holds(B)]
signed(B, 'second')
s.share('miro', B)
said(separate=separate, during=during, after=[holds(name) for name in (A, B, C, D)], own=[own(name) for name in (A, B, D)])
`);
 assert.deepEqual(out.during,['first',null]);
 assert.deepEqual(out.after,['second','second',null,'second']);
 assert.deepEqual(out.own,[false,false,false]);
});

test('a sign-in that did not finish leaves the shared one as it is, and one made in the Agent\'s Conversation is shared', () => {
 const out=run(String.raw`
s.join('miro', [A, B]); signed(A, 'first', 100); s.share('miro', A)
# The Engine puts back what it read before the sign-in, as files; meanwhile the other Agent renewed.
pathlib.Path(os.path.realpath(tokens(B) / 'miro.json')).write_text(json.dumps({'access_token': 'renewed', 'expires_at': 200}))
signed(A, 'first', 100)
s.settle(base / 'profiles' / A)
back = [holds(A), holds(B), own(A)]
signed(B, 'chat', 300)
s.settle(base / 'profiles' / B)
said(back=back, chat=[holds(A), holds(B), own(B)])
`);
 assert.deepEqual(out.back,['renewed','renewed',false]);
 assert.deepEqual(out.chat,['chat','chat',false]);
});

test('one Agent turned off or deleted leaves the others, and the last one leaves no file', () => {
 const out=run(String.raw`
s.join('miro', [A, B, C]); signed(A, 'first'); s.share('miro', A)
(tokens(A) / 'miro.client.json.bak').write_text('{}')
s.leave('miro', [A])
off = [holds(name) for name in (A, B, C)]
gone = [path for path in files() if A in path]
shutil.rmtree(base / 'profiles' / B); s.prune()
deleted = holds(C)
s.leave('miro', [C])
left = files()
s.join('miro', [C, D]); signed(C, 'again'); s.share('miro', C)
shutil.rmtree(base / 'profiles' / C); shutil.rmtree(base / 'profiles' / D); s.prune()
said(off=off, gone=gone, deleted=deleted, left=left, pruned=files())
`);
 assert.deepEqual(out.off,[null,'first','first']);
 assert.deepEqual(out.gone,[]);
 assert.equal(out.deleted,'first');
 assert.deepEqual(out.left,[]);
 assert.deepEqual(out.pruned,[]);
});

// The Engine holds an App in memory for minutes after it was turned off. With no file to read, it renewed what it held: a
// live token came back after Remove, and the Agents that kept the App were left with a refresh token already used
// (docs/engine-probes/app-life.md, L).
test('an Agent that lost an App has an empty sign-in in its place, which is nobody\'s and goes as the Engine starts', () => {
 const out=run(String.raw`
s.join('miro', [A, B]); signed(A, 'first'); s.share('miro', A)
s.leave('miro', [A, D])
empties = [sorted(path.name for path in tokens(A).iterdir()), json.loads((tokens(A) / 'miro.json').read_text()), json.loads((tokens(A) / 'miro.client.json').read_text())['client_id'], tokens(D).exists()]
s.leave('miro', [B])
# Nobody has a sign-in now: the empty ones are not given to an Agent picked next, nor by one that is asked to share.
picked = [s.join('miro', [C])['shared'], s.share('miro', A)['shared'], holds(C)]
signed(C, 'second'); s.share('miro', C)
again = [s.join('miro', [A])['shared'], holds(A), own(A)]
signed(D, 'alone')
spec = importlib.util.spec_from_file_location('apps', pathlib.Path(sys.argv[1]) / 'apps.py')
apps = importlib.util.module_from_spec(spec); spec.loader.exec_module(apps)
waits = [apps.waiting(base / 'profiles' / name) for name in (B, D)]
s.bring_back()
said(waits=waits, empties=empties, picked=picked, again=again, started=[(tokens(B) / 'miro.json').exists(), (tokens(B) / 'miro.client.json').exists(), holds(A), holds(D)])
`);
 assert.deepEqual(out.empties[0],['miro.client.json','miro.json'],'and no link, lock or address');
 assert.equal(out.empties[1].access_token,''); assert.ok(!('refresh_token' in out.empties[1]),'nothing to renew');
 assert.equal(out.empties[2],'signed-out','a client, so none is registered');
 assert.equal(out.empties[3],false,'an Agent that had none is given none');
 assert.deepEqual(out.waits,[['miro'],[]],'given the App again by the main Agent, it waits for a sign-in');
 assert.deepEqual(out.picked,[false,false,null]);
 assert.deepEqual(out.again,[true,'second',false]);
 assert.deepEqual(out.started,[false,false,'second','alone']);
});

// A backup holds no link (ADR 0048), and the links are all that says which Agents have a sign-in, so a restore brought the
// token back and signed every Agent out of the App.
test('after a restore, which brings back no link, every Agent that has the App on has its sign-in again', () => {
 const out=run(String.raw`
s.join('miro', [A, B]); signed(A, 'first'); s.share('miro', A)
on(C, enabled=False); on(D, 'https://other.example/mcp')
def restored():
    for path in list(base.rglob('*')):
        if path.is_symlink():
            path.unlink()
restored()
lost = [holds(A), holds(B)]
s.give_back()
back = [holds(name) for name in (A, B, C, D)]
# The links are the shared sign-in's, so a renewal by one is the other's.
pathlib.Path(os.path.realpath(tokens(B) / 'miro.json')).write_text(json.dumps({'access_token': 'renewed', 'expires_at': 200}))
renewed = [holds(A), own(A)]
# An Agent signed in on its own keeps that, and one that has its links already leaves an Agent nobody picked with none.
restored(); signed(B, 'alone')
s.give_back()
alone = [holds(A), holds(B), own(B)]
on(C); s.give_back()
said(lost=lost, back=back, renewed=renewed, alone=alone, unpicked=holds(C))
`);
 assert.deepEqual(out.lost,[null,null],'a restore brings back no link');
 assert.deepEqual(out.back,['first','first',null,null],'and nobody with the App off, or at another address, is given it');
 assert.deepEqual(out.renewed,['renewed',false]);
 assert.deepEqual(out.alone,['renewed','alone',true]);
 assert.equal(out.unpicked,null);
});

test('two servers under one name are two sign-ins, and an Agent with the App off is given none', () => {
 const out=run(String.raw`
on(B, 'https://other.example/mcp')
on(D, enabled=False)
s.join('miro', [A, B]); signed(A, 'first'); s.share('miro', A)
split = [holds(A), holds(B)]
refused = []
for ask in (lambda: s.join('miro', [D]), lambda: s.join('../miro', [A]), lambda: s.join('miro', ['cs-' + 'a' * 32]), lambda: s.leave('miro', ['../../etc'])):
    try:
        ask(); refused.append(False)
    except ValueError:
        refused.append(True)
said(split=split, refused=refused, off=tokens(D).exists())
`);
 assert.deepEqual(out.split,['first',null]);
 assert.deepEqual(out.refused,[true,true,true,true]);
 assert.equal(out.off,false);
});

test('an App turned off while its vendor window is open leaves no file, though the Engine puts its files back as the sign-in ends', () => {
 const out=run(String.raw`
import threading, time
signed(A, 'first'); s.share('miro', A); s.join('miro', [B])
class Flow:
    # As the Engine's dashboard flow: ended, its worker puts back the files it read before it began.
    def __init__(self, name):
        self.server_name, self.hermes_home, self.worker_done, self.status = 'miro', str(base / 'profiles' / name), False, 'authorization_required'
        self.held = (tokens(name) / 'miro.json').read_text()
        (tokens(name) / 'miro.json').unlink()
    def snapshot(self):
        return {'status': self.status}
    def mark_error(self, message, cancelled=False):
        self.status = 'error'
        threading.Timer(0.5, self.end).start()
    def end(self):
        if any(path.name != 'miro.json.refresh.lock' for path in tokens(A).iterdir() if path.exists()):
            self.worker_done = True; return
        (pathlib.Path(self.hermes_home) / 'mcp-tokens' / 'miro.json').write_text(self.held); self.worker_done = True
flow = Flow(A)
stub('hermes_cli.web_server_mcp', _mcp_oauth_flows={'one': flow})
s.leave('miro', [A])
at_once = [path for path in files() if A in path]
time.sleep(0.55); back = [flow.worker_done]
for _ in range(100):
    left = [path for path in files() if A in path]
    if not left and flow.worker_done: break
    time.sleep(0.05)
# Turned on again while an ended sign-in's worker still runs, it keeps its links.
s.join('miro', [A]); again = Flow(A); _mcp = sys.modules['hermes_cli.web_server_mcp']._mcp_oauth_flows; _mcp['two'] = again
s.leave('miro', [A]); s.join('miro', [A]); time.sleep(1)
said(at_once=at_once, ended=back, left=left, other=holds(B), kept=[holds(A), own(A)])
`);
 assert.deepEqual(out,{at_once:[],ended:[true],left:[],other:'first',kept:['first',false]});
});

// #4551: before it, gtmworks asked an App whether it was there outside its profile, so the renewed token was written in the
// Engine's own home and the profile kept one the vendor no longer takes. `astray` is such a token, at the time it was made.
const astray=String.raw`
def at(path, when):
    os.utime(path, (when, when))
def stood(name, token, made, ends):
    signed(name, token, ends); at(tokens(name) / 'miro.json', made)
def astray(token, when, first=None, refresh=None, issuer=None):
    folder = base / 'mcp-tokens'; folder.mkdir(exist_ok=True)
    (folder / 'miro.json').write_text(json.dumps({'access_token': token, 'refresh_token': refresh or 'r-' + token, 'expires_at': when + 3600, 'hermes_issuer': issuer}))
    (folder / 'miro.meta.json').write_text('{}'); (folder / 'miro.json.refresh.lock').write_text('')
    at(folder / 'miro.json', when); at(folder / 'miro.json.refresh.lock', first or when)
def left():
    return sorted(path.name for path in (base / 'mcp-tokens').glob('miro*'))
`;

test('a token renewed into the Engine\'s own home goes back to the sign-in it renewed, one Agent\'s own or a shared one', () => {
 const out=run(astray+String.raw`
stood(A, 'old', 1000, 4600); stood(B, 'other', 2000, 5600); at(tokens(B) / 'miro.json', 6000)
astray('new', 4767)
s.bring_back()
alone = [holds(A), own(A), holds(B), left()]
for name in (A, B):
    shutil.rmtree(tokens(name))
s.join('miro', [A, B]); signed(A, 'first', 4600); s.share('miro', A)
at(os.path.realpath(tokens(A) / 'miro.json'), 1000)
# Renewed there again an hour later: the lock keeps when it began.
astray('later', 8500, first=4700)
s.bring_back(); s.bring_back()
said(alone=alone, shared=[holds(A), holds(B), own(A), own(B), left()])
`);
 assert.deepEqual(out.alone,['new',true,'other',[]],'the other Agent renewed its own since, so it is not that one\'s');
 assert.deepEqual(out.shared,['later','later',false,false,[]]);
});

test('a token in the Engine\'s own home is left alone when it is not certain whose it is', () => {
 const out=run(astray+String.raw`
kept = {}
def left_alone(case, *names):
    s.bring_back()
    kept[case] = [holds(name) for name in names] + [json.loads((base / 'mcp-tokens' / 'miro.json').read_text())['access_token'], len(left())]
astray('new', 4767)
left_alone('nobody has the App')
stood(A, 'a', 1000, 4600); stood(B, 'b', 1100, 4700)
left_alone('two ended', A, B)
shutil.rmtree(tokens(B)); stood(A, 'a', 5000, 8600)
left_alone('signed in again since', A)
stood(A, 'a', 1000, 4600 - 3000)
left_alone('ended long before', A)
stood(A, 'a', 1000, 9000)
left_alone('not ended', A)
stood(A, 'a', 1000, 4600); on(A, enabled=False)
left_alone('off in the only one', A)
on(A)
path = tokens(A) / 'miro.json'; path.write_text(json.dumps({**json.loads(path.read_text()), 'hermes_issuer': 'https://one.example'})); at(path, 1000)
astray('new', 4767, issuer='https://other.example')
left_alone('another vendor', A)
stood(A, 'a', 1000, 4600)
(base / 'config.yaml').write_text(yaml.safe_dump({'mcp_servers': {'miro': {'url': URL, 'auth': 'oauth'}}}))
left_alone('the Engine has the App itself', A)
said(**kept)
`);
 assert.deepEqual(out,{'nobody has the App':['new',3],'two ended':['a','b','new',3],'signed in again since':['a','new',3],
  'ended long before':['a','new',3],'not ended':['a','new',3],'off in the only one':['a','new',3],'another vendor':['a','new',3],'the Engine has the App itself':['a','new',3]});
});

test('a sign-in that ended long before hides no other, and one App that cannot be read stops no other\'s', () => {
 const out=run(astray+String.raw`
stood(A, 'a', 1000, 4600); stood(B, 'b', 100, 200)
astray('new', 4767)
(base / 'mcp-tokens' / 'aaa.json').write_text('{}')
fence = s._fence
def busy(sign_in):
    if sign_in.name == 'aaa':
        raise TimeoutError('a renewal of the sign-in is still running')
    return fence(sign_in)
s._fence = busy
s.bring_back()
said(holds=[holds(A), holds(B)], left=left())
`);
 assert.deepEqual(out,{holds:['new','b'],left:[]});
});

test('a token whose vendor keeps one refresh token is known by it, and never replaces a later one', () => {
 const out=run(astray+String.raw`
stood(A, 'a', 1000, 4600); stood(B, 'b', 1100, 4700)
astray('new', 4767, refresh='r-b')
s.bring_back()
renewed = [holds(A), holds(B), left()]
stood(B, 'b', 9000, 12600)
astray('new', 4767, refresh='r-b')
s.bring_back()
said(renewed=renewed, later=[holds(A), holds(B), left()])
`);
 assert.deepEqual(out,{renewed:['a','new',[]],later:['a','b',[]]});
});
