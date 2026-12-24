import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { teamChatAuthor } from '../lib/team-chat-writer.mjs';

// #4607 (ADR 0085): in the main Agent's Team chat, one session for everyone, the right to the team tools is the message's.
// The plugin's own Python, with its marks, turns and removal kept in a file of the test's, and the author of the work running
// now as Hermes holds it (gateway.session_ingress.admission_author). What Hermes itself does with the author is proved on the
// pinned image: docs/engine-probes/team-chat-writer.md.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const script=String.raw`
import contextvars, importlib.util, json, pathlib, sqlite3, sys, time, types
plugin = pathlib.Path(sys.argv[1]); store = pathlib.Path(sys.argv[2]) / 'data.db'
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module
stub('plugins', plugin_storage=stub('plugins.plugin_storage', plugin_db=lambda name: sqlite3.connect(str(store))))
author = contextvars.ContextVar('admission_author', default=None)
stub('gateway', session_ingress=stub('gateway.session_ingress', admission_author=author))
class Profile:
    def __init__(self, name, display):
        self.name, self.display_name, self.description = name, display, ''
held = {name: Profile(name, display) for name, display in (('ag-' + 'a' * 32, 'Writer'), ('co-' + 'c' * 32, 'Lead'))}
stub('hermes_cli', profiles=stub('hermes_cli.profiles', list_profiles=lambda: list(held.values()), delete_profile=lambda name, yes=False: held.pop(name)))
stub('hermes_constants', get_hermes_home=lambda: pathlib.Path('/x/co-' + 'c' * 32))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec); sys.modules['gtmworks'] = module; spec.loader.exec_module(module)
module.routines.listed = lambda name: []
module.app_sign_ins.prune = lambda: None

ADMIN, OTHER_ADMIN, MEMBER = ('20000000-0000-0000-0000-00000000000' + n for n in '123')
count = iter(range(1, 1000))
def message(person, admin=True):
    """A person's message as gtmworks sends it: marked first when its writer is an Administrator."""
    key = f"30000000-0000-0000-0000-{next(count):012d}"
    if admin:
        module.marks.mark(f'team-chat:{key}', person, 3600, ['make'], members=[])
        time.sleep(0.002)
    return {'id': f'gtmworks:{person}:{key}', 'name': None, 'is_bot': False}
def turn(who, session='chat', platform='cli', hook=True, words='Message from Omar: read the team.'):
    author.set(who)
    module.presses.began(session_id=session, user_message=words)
    if hook:
        module._removal_turn(session_id=session, turn_id=f'{session}:{next(count)}', platform=platform)
def may(session='chat'):
    return json.loads(module.read_team({}, session_id=session))['success']
def remove():
    time.sleep(0.002)
    return json.loads(module.remove_agent({'agent': 'Writer'}, session_id='chat')).get('removed', 'refused')
out = {}
turn(message(ADMIN)); out['administrator'] = may()
turn(message(MEMBER, admin=False)); out['then_member'] = may()
turn(message(ADMIN)); out['then_administrator'] = may()
# What starts a turn by itself, a Routine's result, and another Agent's message.
turn(None); out['by_itself'] = may()
turn({'id': 'bot:ag-' + 'a' * 32, 'name': 'Writer', 'is_bot': True}); out['agent'] = may()
bot = message(ADMIN); turn({**bot, 'is_bot': True}); out['agent_named_as_person'] = may()
# A Member's message carrying their own name over an Administrator's key, and text that only says who wrote it.
marked = message(ADMIN); turn({'id': 'gtmworks:' + MEMBER + ':' + marked['id'].rsplit(':', 1)[1]}); out['another_persons_key'] = may()
turn({'id': 'Message from Omar', 'name': 'Omar'}); out['words'] = may()
# A turn whose start the plugin did not see is not read as the one before it, and a mark waiting for its turn helps nobody.
turn(message(ADMIN)); out['before'] = may(); turn(message(MEMBER, admin=False), hook=False); out['unseen_turn'] = may()
turn(message(MEMBER, admin=False)); message(ADMIN); out['administrator_waiting_behind'] = may()
# A sub-agent of an Administrator's turn runs in a session of its own.
turn(message(ADMIN)); out['sub_agent'] = may('child')
# The Role taken away while the turn runs, and a mark past its life.
module.marks.forget(ADMIN); out['role_lost'] = may()
old = message(ADMIN)
db = module.marks._db()
with db: db.execute('UPDATE owner_sessions SET until = 1')
turn(old); out['past_its_life'] = may()
# Only a Team chat's turn has a writer.
turn(message(ADMIN), session='routine', platform='cron'); out['another_platform'] = may('routine')

# A press on an Agent's page (ADR 0086): no right, though its message were marked and named an Administrator; the next one has its own.
turn(message(ADMIN), words='Message from Omar: [pressed on Plan]\nMake an Agent'); out['press'] = may()
turn(message(ADMIN)); out['after_the_press'] = may()

# The models offered reach the message's mark after it went (#4510): the settings tool waits for them, under that mark alone.
module.marks.PENDING_SECONDS = 0.2
who = message(ADMIN); key = module.writers.key(who['id'].rsplit(':', 1)[1])
at = module.marks.mark(key, ADMIN, 3600, ['make'], unread=True, pending=True)[1]
turn(who); out['models_waited_for'] = bool(module.marks.settled('chat', module.writers.mark).get('unread'))
out['settled'] = module.marks.settle(key, at, [{'provider': 'nous', 'models': None}])
found = module.marks.settled('chat', module.writers.mark); out['models'] = [found['pending'], found['unread'], found['access']]

# Removing waits for the same Administrator's next message.
turn(message(ADMIN)); out['asked'] = remove(); out['same_turn'] = remove()
early = message(ADMIN)
out['asked_again'] = remove()
module.removals.ask('chat', ADMIN, 'ag-' + 'a' * 32, module.removals.turn('chat'))
turn(message(MEMBER, admin=False)); out['member_yes'] = remove()
turn(None); out['yes_by_itself'] = remove()
turn(early); out['sent_before_the_ask'] = remove()
turn(message(OTHER_ADMIN)); out['other_administrator'] = remove(); out['still_there'] = 'ag-' + 'a' * 32 in held
turn(message(ADMIN)); out['asks_anew'] = remove()
turn(message(ADMIN)); out['yes'] = remove(); out['gone'] = 'ag-' + 'a' * 32 not in held
out['act'] = [(act['person'], act['session']) for act in module.acts.listed()]
print(json.dumps(out))
`;

test('in a Team chat only the turn an Administrator\'s own message started may use the team tools, and a removal waits for that same person', () => {
 const folder=mkdtempSync(join(tmpdir(),'plugin-writers-'));
 try {
  const run=spawnSync('python3',['-c',script,join(root,'lib/engine/gtmworks-plugin'),folder],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr||run.stdout);
  const out=JSON.parse(run.stdout);
  assert.deepEqual(out,{
   administrator:true,then_member:false,then_administrator:true,by_itself:false,agent:false,agent_named_as_person:false,another_persons_key:false,words:false,
   before:true,unseen_turn:false,administrator_waiting_behind:false,sub_agent:false,role_lost:false,past_its_life:false,another_platform:false,press:false,after_the_press:true,
   models_waited_for:true,settled:true,models:[false,false,[{provider:'nous',models:null}]],
   asked:false,same_turn:false,asked_again:false,member_yes:'refused',yes_by_itself:'refused',sent_before_the_ask:false,other_administrator:false,still_there:true,asks_anew:false,yes:true,gone:true,
   act:[['20000000-0000-0000-0000-000000000001','chat']],
  });
 } finally { rmSync(folder,{recursive:true,force:true}); }
});

test('a message names its writer to the Engine only in the main Agent\'s chat, the same on every try, and never one too long for it', () => {
 const main=`co-${'c'.repeat(32)}`, message={profile:main,person:'2000000A-0000-0000-0000-000000000001',sendKey:'30000000-0000-0000-0000-00000000000B',input:'Message from Omar: hello'};
 assert.deepEqual(teamChatAuthor(message),{id:'gtmworks:2000000a-0000-0000-0000-000000000001:30000000-0000-0000-0000-00000000000b'});
 assert.equal(teamChatAuthor({...message,profile:`ag-${'a'.repeat(32)}`}),undefined);
 assert.equal(teamChatAuthor({...message,input:'x'.repeat(16001)}),undefined);
});
