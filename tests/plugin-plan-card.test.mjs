import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #1384: an Agent mentioned on a Plan card has three tools in its Run (lib/engine/gtmworks-plugin/plan.py): read this
// card, read this board, comment on this card. The plugin's Python runs with the Engine's plugin storage stood in by a
// SQLite file and gtmworks's route for the tools stood in by a server of its own, which answers as
// lib/plan-board-agent.mjs does: by the grant, and only while its Run goes on. tests/plan-board-agent-mentions.spec.ts
// walks the real route and the Add-on.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, os, pathlib, sqlite3, sys, tempfile, threading, time, types
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

plugin = pathlib.Path(sys.argv[1])
base = pathlib.Path(tempfile.mkdtemp())
work = base / 'work'
(work / 'ag-x').mkdir(parents=True)
(work / 'ag-x' / 'plan.md').write_text('# The plan', encoding='utf-8')
(work / 'ag-x' / 'big.bin').write_bytes(b'0' * (10 * 1024 * 1024 + 1))
(base / 'secret.txt').write_text('the Engine key', encoding='utf-8')
os.symlink(base / 'secret.txt', work / 'ag-x' / 'out.txt')
os.symlink(work / 'ag-x', work / 'via')
os.symlink(base, work / 'ag-x' / 'up')
os.environ['GTMWORKS_WORK_FOLDER'] = str(work)

store = sqlite3.connect(str(base / 'data.db'), check_same_thread=False)
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
stub('plugins')
stub('plugins.plugin_storage', plugin_db=lambda name: store)
# The Engine's data: the profile the Run is on, and another Company's profile beside it.
profiles = base / 'data' / 'profiles'
(profiles / 'co-own' / 'images').mkdir(parents=True)
(profiles / 'co-other' / 'images').mkdir(parents=True)
stub('hermes_constants', get_hermes_home=lambda: profiles / 'co-own')

GRANT = 'G' * 43
BOARD = '70000000-0000-4000-8000-000000000001'
CARD = '71000000-0000-4000-8000-000000000001'
MENTION = '72000000-0000-4000-8000-000000000001'
COMMENT = '73000000-0000-4000-8000-000000000001'
ACT_GRANT = 'H' * 43
PNG = bytes.fromhex('89504e470d0a1a0a') + b'the image'
(work / 'ag-x' / 'cover.png').write_bytes(PNG)
(work / 'ag-x' / 'not-an-image.png').write_text('the Engine key', encoding='utf-8')
asked = []
ended = {'now': False}
# Set to a file's path: while gtmworks writes the comment, that file is put back as a link out of the work folder.
swap = {'path': None}

class Route(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def answer(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def handle_one(self):
        length = int(self.headers.get('Content-Length') or 0)
        body = self.rfile.read(length) if length else b''
        asked.append({'method': self.command, 'path': self.path, 'auth': self.headers.get('Authorization'),
                      'type': self.headers.get('Content-Type'), 'name': self.headers.get('X-Plan-Board-Upload'),
                      'body': body.decode('utf-8', 'replace') if self.command == 'POST' else None})
        if self.headers.get('Authorization') not in ('Bearer ' + GRANT, 'Bearer ' + ACT_GRANT) or ended['now']:
            return self.answer(403, {'error': 'runEnded'})
        # An AI act's Run (#1385): a card made from an image reads its list and the image, and hands its suggestion.
        if self.headers.get('Authorization') == 'Bearer ' + ACT_GRANT:
            if self.path == '/api/plan-board/agent/card?board=' + BOARD:
                return self.answer(200, {'act': 'card', 'list': {'id': CARD, 'name': 'Ideas'}, 'image': {'type': 'image/png'}})
            if self.path == '/api/plan-board/agent/image':
                self.send_response(200)
                self.send_header('Content-Type', 'image/png')
                self.send_header('Content-Length', str(len(PNG)))
                self.end_headers()
                self.wfile.write(PNG)
                return
            if self.path in ('/api/plan-board/agent/suggestion', '/api/plan-board/agent/suggestion/image'):
                return self.answer(201, {'act': MENTION})
        if self.path == '/api/plan-board/agent/card?board=' + BOARD:
            return self.answer(200, {'card': {'id': CARD, 'name': 'Launch post'}, 'mentionedIn': COMMENT})
        if self.path == '/api/plan-board/agent/board?board=' + BOARD:
            return self.answer(200, {'id': BOARD, 'lists': []})
        if self.path == '/api/plan-board/agent/comments':
            if swap['path']:
                os.replace(swap['path'], swap['path'] + '.kept')
                os.symlink(base / 'secret.txt', swap['path'])
            return self.answer(201, {'id': COMMENT})
        if self.path == '/api/plan-board/agent/comments/' + COMMENT + '/files':
            return self.answer(201, {'id': COMMENT})
        return self.answer(404, {'error': 'notFound'})
    do_GET = handle_one
    do_POST = handle_one

server = ThreadingHTTPServer(('127.0.0.1', 0), Route)
threading.Thread(target=server.serve_forever, daemon=True).start()
os.environ['GTMWORKS_APP_ADDRESS'] = 'http://127.0.0.1:%d' % server.server_address[1]

package = types.ModuleType('gtmworks_plugin'); package.__path__ = [str(plugin)]; sys.modules['gtmworks_plugin'] = package
plan = importlib.import_module('gtmworks_plugin.plan')

said = {}
call = lambda handler, args, session: json.loads(handler(args, session_id=session))
said['none'] = [call(handler, {'text': 'x'}, 'plan-mention-1') for handler in (plan.read_card, plan.read_board, plan.comment)]
try:
    plan.give('plan-mention-1', 'short', BOARD, CARD, MENTION)
    said['bad'] = 'given'
except ValueError:
    said['bad'] = 'refused'
plan.give('plan-mention-1', GRANT, BOARD, CARD, MENTION)
said['other_session'] = call(plan.read_card, {}, 'another-session')
said['card'] = call(plan.read_card, {}, 'plan-mention-1')
said['board'] = call(plan.read_board, {}, 'plan-mention-1')
said['outside'] = call(plan.comment, {'text': 'Done', 'files': ['/etc/passwd']}, 'plan-mention-1')
said['escape'] = call(plan.comment, {'text': 'Done', 'files': ['/work/../secret.txt']}, 'plan-mention-1')
said['link'] = call(plan.comment, {'text': 'Done', 'files': ['/work/ag-x/out.txt']}, 'plan-mention-1')
said['big'] = call(plan.comment, {'text': 'Done', 'files': ['/work/ag-x/big.bin']}, 'plan-mention-1')
said['folder_link'] = call(plan.comment, {'text': 'Done', 'files': ['/work/via/plan.md']}, 'plan-mention-1')
said['folder_up'] = call(plan.comment, {'text': 'Done', 'files': ['/work/ag-x/up/secret.txt']}, 'plan-mention-1')
said['folder'] = call(plan.comment, {'text': 'Done', 'files': ['/work/ag-x']}, 'plan-mention-1')
# A grant a Run keeps using stays: each use keeps it a day more; one unused for a day is gone.
store.execute("UPDATE plan_grants SET given=given-? WHERE session_id='plan-mention-1'", (plan.LONGEST_SECONDS - 60,))
said['kept_by_use'] = call(plan.read_card, {}, 'plan-mention-1')['success']
said['kept_since'] = store.execute("SELECT given FROM plan_grants WHERE session_id='plan-mention-1'").fetchone()[0] > __import__('time').time() - 60
store.execute("UPDATE plan_grants SET given=given-? WHERE session_id='plan-mention-1'", (plan.LONGEST_SECONDS + 1,))
said['unused_for_a_day'] = call(plan.read_card, {}, 'plan-mention-1')['success']
store.execute("UPDATE plan_grants SET given=? WHERE session_id='plan-mention-1'", (__import__('time').time(),))
store.commit()
said['empty'] = call(plan.comment, {'text': '  '}, 'plan-mention-1')
before = len(asked)
said['comment'] = call(plan.comment, {'text': 'Here is **the plan**.', 'files': ['/work/ag-x/plan.md']}, 'plan-mention-1')
said['comment_asked'] = asked[before:]
# The file swapped for a link out of the work folder while the comment is written: its own bytes are sent, never the link's.
(work / 'ag-x' / 'swapped.md').write_text('# Before the swap', encoding='utf-8')
swap['path'] = str(work / 'ag-x' / 'swapped.md')
before = len(asked)
said['swapped'] = call(plan.comment, {'text': 'Swapped', 'files': ['/work/ag-x/swapped.md']}, 'plan-mention-1')
said['swapped_sent'] = [one['body'] for one in asked[before:] if one['path'].endswith('/files')]
swap['path'] = None
ended['now'] = True
said['after_end_on_route'] = call(plan.read_card, {}, 'plan-mention-1')
ended['now'] = False
said['ended'] = plan.end('plan-mention-1')
said['after_end'] = call(plan.read_card, {}, 'plan-mention-1')
said['asked'] = list(asked)
# An AI act (#1385): its card read saves the image a card is made from for the vision tool, and its suggestion is handed
# as words or as an image file the Agent made; anything that is not an image is never sent.
plan.give('plan-act-1', ACT_GRANT, BOARD, CARD, MENTION)
before = len(asked)
read = call(plan.read_card, {}, 'plan-act-1')
said['act_read'] = {'act': read.get('act'), 'path': read['image'].get('path'), 'saved': pathlib.Path(read['image']['path']).read_bytes() == PNG}
said['act_summary'] = call(plan.suggest, {'summary': 'Where it stands.'}, 'plan-act-1')
# A proposed board (#2451) is handed whole, with the grant's board, as a summary is.
said['act_plan'] = call(plan.suggest, {'plan': {'name': 'December', 'lists': [{'name': 'Ideas', 'cards': [{'name': 'Post', 'description': 'Picks'}]}]}}, 'plan-act-1')
said['act_two'] = call(plan.suggest, {'summary': 'x', 'checklist': {'name': 'y', 'items': ['z']}}, 'plan-act-1')
said['act_cover'] = call(plan.suggest, {'image': '/work/ag-x/cover.png'}, 'plan-act-1')
(profiles / 'co-own' / 'images' / 'made.png').write_bytes(PNG)
(profiles / 'co-other' / 'images' / 'theirs.png').write_bytes(PNG)
(pathlib.Path(tempfile.gettempdir()) / 'shared-scratch.png').write_bytes(PNG)
said['act_own_profile'] = call(plan.suggest, {'image': str(profiles / 'co-own' / 'images' / 'made.png')}, 'plan-act-1')
said['act_other_profile'] = call(plan.suggest, {'image': str(profiles / 'co-other' / 'images' / 'theirs.png')}, 'plan-act-1')
said['act_scratch'] = call(plan.suggest, {'image': str(pathlib.Path(tempfile.gettempdir()) / 'shared-scratch.png')}, 'plan-act-1')
said['act_not_image'] = call(plan.suggest, {'image': '/work/ag-x/not-an-image.png'}, 'plan-act-1')
said['act_outside'] = call(plan.suggest, {'image': str(base / 'secret.txt')}, 'plan-act-1')
said['act_no_grant'] = call(plan.suggest, {'summary': 'x'}, 'plan-mention-2')
# The image saved for the vision tool goes with the Run: when it ends, or, for a Run that never ended, once a grant
# would have lasted; another Run's image stays.
other = pathlib.Path(read['image']['path']).with_name('73000000-0000-4000-8000-000000000001.png')
other.write_bytes(PNG)
# A Run that keeps its grant by using it keeps its image, however old the file: a later grant's sweep leaves it.
os.utime(read['image']['path'], (time.time() - plan.LONGEST_SECONDS - 1,) * 2)
plan.give('plan-act-3', ACT_GRANT, BOARD, CARD, '74000000-0000-4000-8000-000000000001')
said['held_image_kept'] = pathlib.Path(read['image']['path']).exists()
plan.end('plan-act-3')
said['act_ended'] = plan.end('plan-act-1')
said['act_image_gone'] = not pathlib.Path(read['image']['path']).exists()
said['other_image_kept'] = other.exists()
os.utime(other, (time.time() - plan.LONGEST_SECONDS - 1,) * 2)
plan.give('plan-act-2', ACT_GRANT, BOARD, CARD, MENTION)
said['left_image_gone'] = not other.exists()
plan.end('plan-act-2')
said['act_asked'] = [{'path': one['path'], 'type': one['type'], 'name': one['name'], 'body': one['body']} for one in asked[before:]]

class Ctx:
    def __init__(self):
        self.tools = []
    def register_tool(self, name, toolset, schema, handler, description):
        self.tools.append([name, toolset, sorted(schema['parameters']['properties'])])
ctx = Ctx()
plan.register(ctx)
said['tools'] = ctx.tools
server.shutdown()
print(json.dumps(said))
`;
const run=()=>{
 const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8',timeout:60000});
 assert.equal(ran.status,0,ran.stderr);
 return JSON.parse(ran.stdout);
};

test('the three Plan card tools refuse in a session that holds no grant, and once its grant is taken back (#1384)',()=>{
 const said=run();
 for(const answer of said.none) assert.deepEqual([answer.success,/only in the Run a Member started by mentioning you/.test(answer.error)],[false,true]);
 assert.equal(said.bad,'refused','a grant that is not one is never kept');
 assert.equal(said.other_session.success,false,'a grant is its own session\'s alone');
 assert.equal(said.ended,1);
 assert.equal(said.after_end.success,false);
 assert.match(said.after_end.error,/only in the Run/);
 // gtmworks refusing the grant (the Run ended there first) is said plainly too.
 assert.deepEqual([said.after_end_on_route.success,said.after_end_on_route.error],[false,'This Run has ended, so the Plan card can no longer be read or commented on.']);
});

test('the tools read the granted card and board, and comment on the card with files from the work folder, carrying the grant alone (#1384)',()=>{
 const said=run();
 assert.deepEqual([said.card.success,said.card.card.name,said.card.mentionedIn],[true,'Launch post','73000000-0000-4000-8000-000000000001']);
 assert.deepEqual([said.board.success,said.board.board.id],[true,'70000000-0000-4000-8000-000000000001']);
 assert.deepEqual([said.comment.success,said.comment.comment,said.comment.attached],[true,'73000000-0000-4000-8000-000000000001',['plan.md']]);
 const [made,file]=said.comment_asked;
 assert.deepEqual(JSON.parse(made.body),{body:'Here is **the plan**.',board:'70000000-0000-4000-8000-000000000001',card:'71000000-0000-4000-8000-000000000001'});
 assert.deepEqual([file.method,file.path,file.name,file.body],['POST','/api/plan-board/agent/comments/73000000-0000-4000-8000-000000000001/files','plan.md','# The plan']);
 // Every call names the granted board alone, and carries the grant and nothing else of the Engine's.
 for(const one of said.asked) {
  assert.ok(['Bearer '+'G'.repeat(43),'Bearer '+'G'.repeat(43)].includes(one.auth),one.path);
  assert.match(one.path,/^\/api\/plan-board\/agent\/(card|board)\?board=70000000-0000-4000-8000-000000000001$|^\/api\/plan-board\/agent\/comments(\/[0-9a-f-]{36}\/files)?$/);
 }
});

test('a file put back as a link out of the work folder while the comment is written sends its own bytes, never the link\'s (#1384)',()=>{
 const said=run();
 assert.deepEqual([said.swapped.success,said.swapped.attached],[true,['swapped.md']]);
 assert.deepEqual(said.swapped_sent,['# Before the swap']);
});

test('a grant a Run goes on using is kept while it lasts; one no tool used for a day is gone (#1384)',()=>{
 const said=run();
 assert.deepEqual([said.kept_by_use,said.kept_since,said.unused_for_a_day],[true,true,false]);
});

test('a file outside the work folder, behind a link anywhere on its way, a folder, or too large is never sent (#1384)',()=>{
 const said=run();
 for(const [how,answer] of Object.entries({outside:said.outside,escape:said.escape,link:said.link,big:said.big,folder_link:said.folder_link,folder_up:said.folder_up,folder:said.folder})) {
  assert.equal(answer.success,false,how);
  assert.match(answer.error,/is not a file of the work folder/,how);
 }
 assert.deepEqual([said.empty.success,said.empty.error],[false,'Write the comment\'s text.']);
 assert.ok(!said.asked.some(one=>one.body?.includes('the Engine key')),'nothing of a file outside the work folder left the Engine');
 // Refused files leave no comment behind: none of the comments they were asked with was written.
 assert.equal(said.asked.filter(one=>one.path==='/api/plan-board/agent/comments'&&JSON.parse(one.body).body==='Done').length,0);
});

test('an AI act\'s Run reads the image a card is made from and hands its suggestion as words or as an image it made, never another file (#1385)',()=>{
 const said=run();
 assert.equal(said.act_read.act,'card');
 assert.match(said.act_read.path,/gtmworks-plan-images\/72000000-0000-4000-8000-000000000001\.png$/);
 assert.equal(said.act_read.saved,true,'the image is saved for the Agent\'s vision tool');
 assert.deepEqual(said.act_summary,{success:true,suggested:'summary'});
 assert.deepEqual(said.act_plan,{success:true,suggested:'plan'});
 assert.deepEqual([said.act_two.success,said.act_two.error],[false,'Give exactly one of summary, checklist, card, plan or image: the one the act asks for.']);
 assert.deepEqual(said.act_cover,{success:true,suggested:'image'});
 assert.deepEqual(said.act_own_profile,{success:true,suggested:'image'},'an image the image tool made in the Run\'s own profile is handed');
 for(const refused of [said.act_not_image,said.act_outside,said.act_other_profile,said.act_scratch]) assert.match(refused.error,/is not a PNG, JPEG, GIF or WebP image of at most 10 MB you made/);
 assert.match(said.act_no_grant.error,/only in the Run/);
 const sent=said.act_asked.filter(one=>one.path.startsWith('/api/plan-board/agent/suggestion'));
 assert.deepEqual(sent.map(one=>[one.path,one.type,one.name]),[['/api/plan-board/agent/suggestion','application/json',null],['/api/plan-board/agent/suggestion','application/json',null],['/api/plan-board/agent/suggestion/image','image/png','cover.png'],['/api/plan-board/agent/suggestion/image','image/png','made.png']]);
 assert.deepEqual(JSON.parse(sent[0].body),{summary:'Where it stands.',board:'70000000-0000-4000-8000-000000000001'});
 assert.deepEqual(JSON.parse(sent[1].body),{plan:{name:'December',lists:[{name:'Ideas',cards:[{name:'Post',description:'Picks'}]}]},board:'70000000-0000-4000-8000-000000000001'});
 assert.ok(!said.act_asked.some(one=>one.body?.includes('the Engine key')),'nothing that is not an image left the Engine');
 assert.deepEqual([said.act_ended,said.act_image_gone,said.other_image_kept],[1,true,true],'the image of a Run that ended is gone, another Run\'s stays');
 assert.equal(said.held_image_kept,true,'an old image whose Run still holds its grant is kept');
 assert.equal(said.left_image_gone,true,'an image a Run left behind is gone once a grant would have lasted');
});

test('the plugin offers every Agent the four tools alone, none that moves, changes, archives or joins a card (#1384, #1385)',()=>{
 const said=run();
 assert.deepEqual(said.tools,[['gtmworks_plan_card','gtmworks',[]],['gtmworks_plan_board','gtmworks',[]],['gtmworks_plan_comment','gtmworks',['files','text']],['gtmworks_plan_suggest','gtmworks',['card','checklist','image','plan','summary']]]);
 const init=readFileSync(join(plugin,'__init__.py'),'utf8');
 // Registered before the main Agent's own tools, so every profile has them.
 assert.ok(init.indexOf('plan.register(ctx)')<init.indexOf('if MAIN_PROFILE.match(_profile()):'));
 const api=readFileSync(join(plugin,'dashboard/plugin_api.py'),'utf8');
 assert.match(api,/@router\.post\("\/plan-grants"\)/);
 assert.match(api,/@router\.delete\("\/plan-grants"\)/);
 const yaml=readFileSync(join(plugin,'plugin.yaml'),'utf8');
 for(const tool of ['gtmworks_plan_card','gtmworks_plan_board','gtmworks_plan_comment','gtmworks_plan_suggest']) assert.match(yaml,new RegExp(`- ${tool}$`,'m'));
});
