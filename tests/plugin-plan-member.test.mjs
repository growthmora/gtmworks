import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { platforms } from '../addons/plan-board/public/platforms.mjs';
import { planBoardTools } from '../lib/engine/plan-board-tools.mjs';

// #3421: an Agent added to a Plan board works it with a board Member's acts as its tools (lib/engine/gtmworks-plugin/
// board.py), on every profile, as itself. The plugin's Python runs with gtmworks's route for member Agents stood in by a
// server of its own, which answers as lib/plan-board-member-agent.mjs and the Add-on do; tests/plan-board-member-agents
// .test.mjs proves that route, and tests/plan-board-member-agents.spec.ts walks the real route and the Add-on.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib, json, os, pathlib, sys, tempfile, threading, types
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

plugin = pathlib.Path(sys.argv[1])
base = pathlib.Path(tempfile.mkdtemp())
work = base / 'work'
(work / 'ag-x').mkdir(parents=True)
(work / 'ag-x' / 'brief.md').write_text('# The brief', encoding='utf-8')
(base / 'secret.txt').write_text('the Engine key', encoding='utf-8')
# #3492: approved Arabic copy with its combining marks (a shadda, a fatha) and a Windows line end, as an Agent rendered it.
APPROVED = 'هيديهاله الشّغل كلّه\r\nمن غير ما يتغيَّر حرف.\n'
(work / 'ag-x' / 'approved.md').write_bytes(APPROVED.encode('utf-8'))
(work / 'ag-x' / 'image.bin').write_bytes(b'\xff\xfe\x00binary')
(work / 'ag-x' / 'long.md').write_text('x' * 16385, encoding='utf-8')
# 18000 characters as written, 12000 once its line ends are the Add-on's \n: within a description.
(work / 'ag-x' / 'lines.md').write_bytes(b'a\r\n' * 6000)
(base / 'outside.md').write_text('not in the work folder', encoding='utf-8')
os.environ['GTMWORKS_WORK_FOLDER'] = str(work)
os.environ['API_SERVER_KEY'] = 'the-company-key'

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
stub('plugins')
stub('plugins.plugin_storage', plugin_db=lambda name: None)
stub('hermes_constants', get_hermes_home=lambda: base / 'profiles' / 'ag-writer')

LIST = '70000000-0000-4000-8000-000000000001'
CARD = '71000000-0000-4000-8000-000000000001'
OTHER = '71000000-0000-4000-8000-000000000002'
CHECKLIST = '72000000-0000-4000-8000-000000000001'
ITEM = '73000000-0000-4000-8000-000000000001'
asked = []
made = {}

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
        raw = self.rfile.read(length) if length else b''
        body = json.loads(raw) if self.headers.get('Content-Type') == 'application/json' and raw else None
        path = self.path.removeprefix('/api/plan-board/member/')
        asked.append({'method': self.command, 'path': self.path, 'auth': self.headers.get('Authorization'),
                      'profile': self.headers.get('X-Gtmworks-Profile'), 'session': self.headers.get('X-Gtmworks-Session'),
                      'key': self.headers.get('X-Plan-Board-Key'), 'upload': self.headers.get('X-Plan-Board-Upload'),
                      'body': body, 'bytes': raw.decode('utf-8', 'replace') if body is None and raw else None})
        if path == 'down':
            return self.answer(502, {'error': 'planBoardUnavailable'})
        if path == 'boards':
            return self.answer(200, [{'id': LIST, 'name': 'Launch', 'role': 'member'}])
        if path == f'cards/{OTHER}':
            return self.answer(404, {'error': 'notFound'})
        if path == f'cards/{CARD}' and self.command == 'GET':
            return self.answer(200, {'card': {'id': CARD, 'description': 'Old', 'start': '2027-01-01T09:00:00.000Z',
                                              'due': '2027-01-05T09:00:00.000Z', 'repeat': 'weekly', 'reminder': 60}})
        if path == f'lists/{LIST}/cards':
            key = body['key']
            if key in made:
                return self.answer(200, {'id': made[key], 'repeated': True})
            made[key] = '74000000-0000-4000-8000-%012d' % len(made)
            return self.answer(201, {'id': made[key]})
        if path == f'cards/{CARD}' and self.command == 'PATCH':
            if 'description' in body and body.get('opened') != 'Old':
                return self.answer(409, {'error': 'descriptionChanged', 'description': 'Newer'})
            return self.answer(200, {'id': CARD})
        if path == f'cards/{CARD}/labels':
            return self.answer(403, {'error': 'viewerOnly'})
        if path == f'cards/{CARD}/move':
            return self.answer(200, {'id': CARD})
        if path == f'cards/{CARD}/checklists':
            return self.answer(201, {'made': {'id': CHECKLIST}})
        if path == f'checklists/{CHECKLIST}/items':
            return self.answer(201, {'made': {'id': ITEM}})
        if path == f'cards/{CARD}/attachments':
            return self.answer(201, {'attachment': '75000000-0000-4000-8000-000000000001'})
        if path == f'cards/{CARD}/comments':
            return self.answer(201, {'id': '76000000-0000-4000-8000-000000000001'})
        if path == f'cards/{CARD}/content':
            if body['channels'][0].get('platform') == 'myspace':
                return self.answer(400, {'error': 'contentPlatformUnknown', 'channel': body['channels'][0]['name'], 'platforms': []})
            if not body['channels'][0].get('text'):
                return self.answer(400, {'error': 'contentNoText', 'channel': body['channels'][0]['name']})
            return self.answer(201, {'reviewer': {'id': OTHER, 'name': 'Rana'}, 'repeated': False,
                                     'submissions': [{'id': ITEM, 'version': 2, 'state': 'waiting'}]})
        # #5556: a card's content put on hold and taken off it, and a card said to be another channel of one piece.
        if path == f'cards/{CARD}/content/hold':
            return self.answer(200, {'submissions': [{'id': ITEM, 'version': 1, 'state': 'waiting' if self.command == 'DELETE' else 'onHold'}]})
        if path == f'cards/{CARD}/piece':
            return self.answer(400, {'error': 'pieceCardInvalid'}) if body and body['of'] == CARD else self.answer(200, {'id': CARD, 'piece': None if self.command == 'DELETE' else ITEM})
        # #5563: a board the Agent manages (LIST), and one it does not (OTHER).
        if path == f'boards/{OTHER}/lists':
            return self.answer(403, {'error': 'agentNotManager'})
        if path == f'boards/{LIST}/lists':
            return self.answer(201, {'id': ITEM, 'name': body['name']})
        if path == f'lists/{ITEM}':
            return self.answer(200, {'id': ITEM, **body})
        if path == f'boards/{LIST}/rules' and self.command == 'GET':
            return self.answer(200, {'rules': [], 'agents': [{'id': OTHER, 'name': 'Sami'}]})
        if path == f'boards/{LIST}/rules/log':
            return self.answer(200, [{'id': 1, 'outcome': 'done'}])
        if path == f'boards/{LIST}/rules':
            return self.answer(201, {'id': CHECKLIST, **body})
        if path == f'rules/{CHECKLIST}':
            return self.answer(200, {'deleted': CHECKLIST} if self.command == 'DELETE' else {'id': CHECKLIST, **body})
        if path == f'rules/{OTHER}':
            return self.answer(403, {'error': 'ruleNotYours'})
        if path == f'boards/{LIST}':
            return self.answer(403, {'error': 'notManaged'}) if 'visibility' in body else self.answer(200, {'id': LIST, **body})
        return self.answer(404, {'error': 'notFound'})
    do_GET = do_POST = do_PATCH = do_PUT = do_DELETE = handle_one

server = ThreadingHTTPServer(('127.0.0.1', 0), Route)
threading.Thread(target=server.serve_forever, daemon=True).start()
os.environ['GTMWORKS_APP_ADDRESS'] = 'http://127.0.0.1:%d' % server.server_address[1]

# The plugin's package, its modules read without its __init__ (which loads every other part of the plugin).
package = types.ModuleType('gp')
package.__path__ = [str(plugin)]
sys.modules['gp'] = package
board = importlib.import_module('gp.board')

said = {}
call = lambda handler, args, session='run-1': json.loads(handler(args, session_id=session))
said['boards'] = call(board.list_boards, {})
said['first_ask'] = asked[0]
said['missing'] = call(board.get_card, {'cardId': OTHER})
said['card'] = call(board.get_card, {'cardId': CARD})
said['made'] = call(board.add_card_to_list, {'listId': LIST, 'name': 'Draft the post'})
said['made_again'] = call(board.add_card_to_list, {'listId': LIST, 'name': 'Draft the post'})
said['made_elsewhere'] = call(board.add_card_to_list, {'listId': LIST, 'name': 'Draft the post'}, 'run-2')
said['made_keyed'] = call(board.add_card_to_list, {'listId': LIST, 'name': 'Keyed', 'key': 'my-key-0001'})
said['bad_key'] = call(board.add_card_to_list, {'listId': LIST, 'name': 'Keyed', 'key': 'no'})
before = len(asked)
said['unread'] = call(board.update_card_details, {'cardId': CARD, 'description': 'Mine'})
said['unread_asked'] = len(asked) - before
said['stale'] = call(board.update_card_details, {'cardId': CARD, 'description': 'Mine', 'opened': 'Older'})
said['fresh'] = call(board.update_card_details, {'cardId': CARD, 'description': 'Mine', 'opened': 'Old', 'name': 'Renamed'})
said['observer'] = call(board.update_card_details, {'cardId': CARD, 'addLabels': ['77000000-0000-4000-8000-000000000001']})
said['due_only'] = call(board.update_card_details, {'cardId': CARD, 'due': '2027-01-09T09:00:00.000Z'})
said['due_only_body'] = asked[-1]['body']
said['due_cleared'] = call(board.update_card_details, {'cardId': CARD, 'due': None})
said['due_cleared_body'] = asked[-1]['body']
said['done'] = call(board.update_card_details, {'cardId': CARD, 'dueComplete': True})
said['done_body'] = asked[-1]['body']
said['moved'] = call(board.move_card, {'cardId': CARD, 'listId': LIST, 'position': 'top'})
said['moved_body'] = asked[-1]['body']
said['item'] = call(board.add_checklist_item, {'cardId': CARD, 'text': 'Check the links'})
said['item_asked'] = [one['path'].removeprefix('/api/plan-board/member/') for one in asked[-2:]]
said['attached'] = call(board.attach_file_to_card, {'cardId': CARD, 'path': '/work/ag-x/brief.md'})
said['attached_asked'] = {key: asked[-1][key] for key in ('key', 'upload', 'bytes')}
said['outside'] = call(board.attach_file_to_card, {'cardId': CARD, 'path': '/work/../secret.txt'})
said['comment'] = call(board.add_comment, {'cardId': CARD, 'text': 'Done.'})
said['comment_body'] = asked[-1]['body']
# #5555: a card's content submitted for its board's reviewer.
said['submitted'] = call(board.submit_content, {'cardId': CARD, 'checkedBy': 'Sami', 'channels': [
    {'name': 'Instagram', 'text': 'Cześć\nSee you', 'attachments': [ITEM]}, {'name': 'X', 'text': 'Short'}]})
said['submitted_ask'] = {key: asked[-1][key] for key in ('method', 'path', 'body')}
said['no_text'] = call(board.submit_content, {'cardId': CARD, 'checkedBy': 'Sami', 'channels': [{'name': 'X', 'text': ''}]})
# #5837: a channel's platform is sent when the Agent names one; one gtmworks does not know is refused with the list.
said['platform'] = call(board.submit_content, {'cardId': CARD, 'checkedBy': 'Sami', 'channels': [
    {'name': 'Our page', 'platform': 'facebook', 'text': 'One'}, {'name': 'Two', 'platform': '', 'text': 'Two'}]})
said['platform_ask'] = asked[-1]['body']
said['no_platform'] = call(board.submit_content, {'cardId': CARD, 'checkedBy': 'Sami', 'channels': [{'name': 'Old', 'platform': 'myspace', 'text': 'x'}]})
said['platforms'] = [list(board.PLATFORMS), board.SCHEMAS['plan_submit_content'][1]['channels']['items']['properties']['platform']['enum']]
# #5840: with no channels, what the card's Content section holds is submitted; a channel of the section is added, changed naming it as it was read, and removed.
call(board.submit_content, {'cardId': CARD, 'checkedBy': 'Sami'})
said['no_channels_ask'] = asked[-1]['body']
before = len(asked)
said['bad_channels'] = call(board.submit_content, {'cardId': CARD, 'checkedBy': 'Sami', 'channels': 'Instagram'})
said['unread_channel'] = call(board.write_channel, {'cardId': CARD, 'channelId': ITEM, 'text': 'Newer'})
said['refused_asked'] = len(asked) - before
call(board.write_channel, {'cardId': CARD, 'name': 'Letters', 'text': 'Hello', 'attachments': [ITEM]})
call(board.write_channel, {'cardId': CARD, 'channelId': ITEM, 'opened': {'name': 'Letters', 'text': 'Hello', 'attachments': [ITEM]}, 'text': 'Newer'})
call(board.write_channel, {'cardId': CARD, 'channelId': ITEM, 'opened': {'name': 'Letters', 'text': 'Newer', 'attachments': [ITEM]}, 'remove': True})
said['channel_asks'] = [[one['method'], one['path'].split('/member/')[1], one['body']] for one in asked[-3:]]
# #3492: a description taken from a file of the work folder, on a new card and over a card's description.
said['approved_bytes'] = APPROVED.replace('\r\n', '\n')
said['from_file'] = call(board.add_card_to_list, {'listId': LIST, 'name': 'Approved', 'descriptionFile': '/work/ag-x/approved.md'})
said['from_file_body'] = asked[-1]['body']
before = len(asked)
said['file_outside'] = call(board.add_card_to_list, {'listId': LIST, 'name': 'Out', 'descriptionFile': '/work/../outside.md'})
said['file_both'] = call(board.add_card_to_list, {'listId': LIST, 'name': 'Both', 'description': 'typed', 'descriptionFile': 'ag-x/approved.md'})
said['file_binary'] = call(board.update_card_details, {'cardId': CARD, 'descriptionFile': 'ag-x/image.bin', 'opened': 'Old'})
said['file_long'] = call(board.update_card_details, {'cardId': CARD, 'descriptionFile': 'ag-x/long.md', 'opened': 'Old'})
said['file_both_update'] = call(board.update_card_details, {'cardId': CARD, 'description': '', 'descriptionFile': 'ag-x/approved.md', 'opened': 'Old'})
said['file_unread'] = call(board.update_card_details, {'cardId': CARD, 'descriptionFile': 'ag-x/approved.md'})
said['file_refused_asked'] = len(asked) - before
said['file_stale'] = call(board.update_card_details, {'cardId': CARD, 'descriptionFile': 'ag-x/approved.md', 'opened': 'Older'})
said['file_update'] = call(board.update_card_details, {'cardId': CARD, 'descriptionFile': 'ag-x/approved.md', 'opened': 'Old'})
said['file_update_body'] = asked[-1]['body']
said['file_lines'] = call(board.add_card_to_list, {'listId': LIST, 'name': 'Lines', 'descriptionFile': 'ag-x/lines.md'})
said['file_lines_length'] = len(asked[-1]['body']['description'])
# The same call retried after its file was changed answers the card the first made (its key names the path).
said['edited_first'] = call(board.add_card_to_list, {'listId': LIST, 'name': 'Edited', 'descriptionFile': 'ag-x/approved.md'}, 'run-2')
(work / 'ag-x' / 'approved.md').write_text('changed since', encoding='utf-8')
said['edited_again'] = call(board.add_card_to_list, {'listId': LIST, 'name': 'Edited', 'descriptionFile': 'ag-x/approved.md'}, 'run-2')
# #5556: a card's content held with its reason and released, and a card joined to another channel of its piece and taken out.
def sent(handler, args):
    before = len(asked)
    read = call(handler, args)
    return {'read': read, 'asks': [[one['method'], one['path'].removeprefix('/api/plan-board/member/'), one['body']] for one in asked[before:]]}
said['held'] = sent(board.hold_content, {'cardId': CARD, 'reason': 'Waits for the price'})
said['released'] = sent(board.hold_content, {'cardId': CARD, 'reason': None})
said['joined'] = sent(board.join_channel, {'cardId': CARD, 'ofCardId': OTHER})
said['left'] = sent(board.join_channel, {'cardId': CARD, 'ofCardId': None})
said['joined_itself'] = sent(board.join_channel, {'cardId': CARD, 'ofCardId': CARD})
# #5563: what an Agent that manages a board does beside a Member's acts.
manage = importlib.import_module('gp.board_manage')
BUTTON = {'kind': 'button', 'on': 'card', 'icon': 'check'}
ACTS = [{'do': 'mention', 'agent': OTHER, 'text': 'take this'}]
said['manage'] = {
    'list': sent(manage.add_list, {'boardId': LIST, 'name': ' Review '}),
    'list_changed': sent(manage.update_list, {'listId': ITEM, 'name': 'Done', 'afterListId': OTHER}),
    'list_first': sent(manage.update_list, {'listId': ITEM, 'afterListId': None}),
    'rules': sent(manage.get_rules, {'boardId': LIST}),
    'log': sent(manage.get_rule_log, {'boardId': LIST}),
    'rule': sent(manage.add_rule, {'boardId': LIST, 'name': 'Hand over', 'trigger': BUTTON, 'actions': ACTS}),
    'rule_off': sent(manage.update_rule, {'ruleId': CHECKLIST, 'enabled': False}),
    'rule_gone': sent(manage.delete_rule, {'ruleId': CHECKLIST}),
    'board': sent(manage.update_board, {'boardId': LIST, 'name': 'Launch', 'covers': False, 'visibility': 'public'}),
    'not_manager': sent(manage.add_list, {'boardId': OTHER, 'name': 'Review'}),
    'not_its_rule': sent(manage.update_rule, {'ruleId': OTHER, 'enabled': False}),
    'nothing': [sent(manage.update_list, {'listId': ITEM}), sent(manage.update_rule, {'ruleId': CHECKLIST}), sent(manage.update_board, {'boardId': LIST}), sent(manage.add_rule, {'name': 'No board'})],
}
said['schemas'] = {name: sorted(board.SCHEMAS[name][1]) for name in ('plan_add_card_to_list', 'plan_update_card_details')}
said['every_ask'] = sorted({(one['auth'], one['profile'], one['session'] in ('run-1', 'run-2')) for one in asked})
saved = board._ask
board._ask = lambda *a, **k: (None, None)
said['unreachable'] = call(board.list_boards, {})
board._ask = saved

class Ctx:
    def __init__(self):
        self.tools = []
    def register_tool(self, name, toolset, schema, handler, description):
        self.tools.append([name, toolset, schema['parameters']['required']])
ctx = Ctx()
board.register(ctx)
importlib.import_module('gp.board_manage').register(ctx)
said['tools'] = ctx.tools
server.shutdown()
print(json.dumps(said))
`;
let said;
const run=()=>{
 if(said) return said;
 const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8',timeout:60000});
 assert.equal(ran.status,0,ran.stderr);
 return said=JSON.parse(ran.stdout);
};

test('a date the Agent changes leaves the card\'s other dates as they are; a due date taken off takes its repeat and reminder (#3421)',()=>{
 const said=run();
 assert.equal(said.due_only.success,true);
 assert.deepEqual(said.due_only_body,{dates:{start:'2027-01-01T09:00:00.000Z',due:'2027-01-09T09:00:00.000Z',repeat:'weekly',reminder:60}});
 assert.equal(said.due_cleared.success,true);
 assert.deepEqual(said.due_cleared_body,{dates:{start:'2027-01-01T09:00:00.000Z',due:null,repeat:null,reminder:null}});
});

test('a due date marked done names the due date the card has, as the Add-on asks of a card with one (#3421)',()=>{
 const said=run();
 assert.equal(said.done.success,true);
 assert.deepEqual(said.done_body,{complete:true,due:'2027-01-05T09:00:00.000Z'});
});

test('every member tool asks gtmworks with the Company key and its own profile, never a key of the Agent (#3421)',()=>{
 const said=run();
 assert.deepEqual(said.every_ask,[['Bearer the-company-key','ag-writer',true]]);
 assert.equal(said.first_ask.path,'/api/plan-board/member/boards');
 assert.deepEqual(said.boards,{success:true,boards:[{id:'70000000-0000-4000-8000-000000000001',name:'Launch',role:'member'}]});
 // The member tools the plugin's manifest names (lib/engine/plan-board-tools.mjs, #3539), each in the plugin's toolset.
 assert.deepEqual(said.tools.map(([name,toolset])=>[name,toolset]).sort(),
  planBoardTools.filter(name=>name.startsWith('plan_')).map(name=>[name,'gtmworks']).sort());
});

test('a board the Agent is not on reads as not there, and an Observer is told it changes nothing (#3421)',()=>{
 const said=run();
 assert.equal(said.missing.success,false);
 assert.match(said.missing.error,/not a member of that Plan board/);
 assert.equal(said.observer.success,false);
 assert.match(said.observer.refused[0].error,/Observer/);
 assert.deepEqual(said.unreachable,{success:false,error:'gtmworks did not answer just now. Try again in a moment.'});
});

test('a card made twice in one Run is made once, and a key that is not one is refused before any call (#3421)',()=>{
 const said=run();
 assert.equal(said.made.success,true);
 assert.equal(said.made.repeated,false);
 assert.deepEqual([said.made_again.card,said.made_again.repeated,said.made_again.key],[said.made.card,true,said.made.key]);
 assert.notEqual(said.made_elsewhere.card,said.made.card,'another Run asking the same makes its own card');
 assert.equal(said.made_keyed.key,'my-key-0001');
 assert.equal(said.bad_key.success,false);
});

test('a description is saved only over the text the Agent read, and a newer one comes back to it (#3421)',()=>{
 const said=run();
 assert.equal(said.unread.success,false);
 assert.equal(said.unread_asked,0,'no call is made without the text it read');
 assert.deepEqual([said.stale.success,said.stale.refused[0].reason,said.stale.refused[0].description],[false,'descriptionChanged','Newer']);
 assert.deepEqual(said.fresh,{success:true,changed:['name','description']});
});

test('a move, a checklist item, a file of the work folder and a comment go through the Add-on\'s own routes (#3421)',()=>{
 const said=run();
 assert.deepEqual(said.moved_body,{list:'70000000-0000-4000-8000-000000000001',at:'top'});
 assert.deepEqual(said.item_asked,['cards/71000000-0000-4000-8000-000000000001/checklists','checklists/72000000-0000-4000-8000-000000000001/items']);
 assert.equal(said.item.item,'73000000-0000-4000-8000-000000000001');
 assert.equal(said.attached.success,true);
 assert.deepEqual([said.attached_asked.upload,said.attached_asked.bytes],['brief.md','# The brief']);
 assert.match(said.attached_asked.key,/^auto:[0-9a-f]{48}$/);
 assert.equal(said.outside.success,false,'a file out of the work folder is never read');
 assert.deepEqual(said.comment_body,{body:'Done.'});
});

test('the plugin loads the member tools on every profile, after the mention tools (#3421)',()=>{
 const init=readFileSync(join(plugin,'__init__.py'),'utf8');
 assert.ok(init.indexOf('plan.register(ctx)')<init.indexOf('board.register(ctx)'));
 assert.ok(init.indexOf('board.register(ctx)')<init.indexOf('if MAIN_PROFILE.match(_profile()):')||!init.includes('if MAIN_PROFILE.match(_profile()):'));
});

test('a card\'s description is taken from a file of the work folder exactly, its combining marks kept and its line ends as the Add-on keeps them, on a new card and over one read (#3492)',()=>{
 const said=run();
 assert.equal(said.from_file.success,true);
 assert.equal(said.from_file_body.description,said.approved_bytes,'the card holds the file\'s text exactly');
 assert.equal(Buffer.from(said.from_file_body.description,'utf8').compare(Buffer.from(said.approved_bytes,'utf8')),0);
 assert.ok(said.from_file_body.description.includes('\u0651'),'the shadda is kept');
 assert.ok(!said.from_file_body.description.includes('\r'),'its line ends are sent as the Add-on keeps them');
 assert.deepEqual([said.file_lines.success,said.file_lines_length],[true,12000],'a description is measured as the Add-on measures it');
 assert.deepEqual([said.edited_again.card,said.edited_again.repeated],[said.edited_first.card,true],'a retry after the file changed makes no second card');
 assert.deepEqual(said.file_update,{success:true,changed:['description']});
 assert.deepEqual(said.file_update_body,{description:said.approved_bytes,opened:'Old'});
 assert.deepEqual([said.file_stale.success,said.file_stale.refused[0].reason,said.file_stale.refused[0].description],[false,'descriptionChanged','Newer'],
  'a description changed since it was read is not saved over from a file either');
 for(const name of ['plan_add_card_to_list','plan_update_card_details']) assert.ok(said.schemas[name].includes('descriptionFile'),name);
});

test('a description file out of the work folder, not UTF-8 text, too long, sent with a description or without the text read is refused before any call (#3492)',()=>{
 const said=run();
 assert.equal(said.file_refused_asked,0,'no refused description file reaches gtmworks');
 assert.deepEqual([said.file_outside.success,said.file_outside.error],[false,'/work/../outside.md is not a file of the work folder of at most 10 MB.']);
 assert.deepEqual([said.file_both.success,said.file_both.error],[false,'Give the description as text or as descriptionFile, not both.']);
 assert.deepEqual([said.file_both_update.success,said.file_both_update.error],[false,'Give the description as text or as descriptionFile, not both.']);
 assert.deepEqual([said.file_binary.success,said.file_binary.error],[false,'ag-x/image.bin is not UTF-8 text.']);
 assert.deepEqual([said.file_long.success,said.file_long.error],[false,'ag-x/long.md is longer than a description\'s 16384 characters.']);
 assert.equal(said.file_unread.success,false);
 assert.match(said.file_unread.error,/Name the description you read/);
});

test('a card\'s content is submitted with each channel\'s text and attachments as the Agent gave them, and a refusal says why and of which channel (#5555)',()=>{
 const said=run(), item='73000000-0000-4000-8000-000000000001';
 assert.deepEqual(said.submitted_ask,{method:'POST',path:'/api/plan-board/member/cards/71000000-0000-4000-8000-000000000001/content',
  body:{channels:[{name:'Instagram',text:'Cześć\nSee you',attachments:[item]},{name:'X',text:'Short',attachments:[]}],checkedBy:'Sami'}});
 assert.deepEqual(said.submitted,{success:true,submission:item,version:2,state:'waiting',reviewer:'Rana',repeated:false});
 assert.deepEqual(said.no_text,{success:false,error:'This channel has no text.',reason:'contentNoText',channel:'X'});
 assert.equal(said.bad_channels.success,false);
});

test('an Agent submits what a card\'s Content section holds, and adds, changes and removes one channel of it, naming it as it read it (#5840)',()=>{
 const said=run(), card='71000000-0000-4000-8000-000000000001', item='73000000-0000-4000-8000-000000000001';
 assert.deepEqual(said.no_channels_ask,{checkedBy:'Sami'});
 assert.deepEqual([said.unread_channel.success,said.refused_asked],[false,0]);
 assert.deepEqual(said.channel_asks,[['POST',`cards/${card}/content/channels`,{name:'Letters',text:'Hello',attachments:[item]}],
  ['PATCH',`cards/${card}/content/channels/${item}`,{text:'Newer',opened:{name:'Letters',text:'Hello',attachments:[item]},remove:false}],
  ['PATCH',`cards/${card}/content/channels/${item}`,{opened:{name:'Letters',text:'Newer',attachments:[item]},remove:true}]]);
});

test('a channel\'s platform is sent when the Agent names one and left out when it does not, and the tool names the platforms the Plan board has (#5837)',()=>{
 const said=run(), known=Object.keys(platforms);
 assert.deepEqual(said.platforms,[known,known]);
 assert.equal(said.platform.success,true);
 assert.deepEqual(said.platform_ask.channels,[{name:'Our page',text:'One',attachments:[],platform:'facebook'},{name:'Two',text:'Two',attachments:[]}]);
 assert.deepEqual([said.no_platform.success,said.no_platform.reason,said.no_platform.channel],[false,'contentPlatformUnknown','Old']);
 for(const one of known) assert.ok(said.no_platform.error.includes(one),one);
});

test('content is put on hold with its reason and taken off it, and a card is said to be another channel of one piece and taken out of it (#5556)',()=>{
 const said=run(), card='71000000-0000-4000-8000-000000000001', other='71000000-0000-4000-8000-000000000002';
 assert.deepEqual(said.held.asks,[['PUT',`cards/${card}/content/hold`,{reason:'Waits for the price'}]]);
 assert.deepEqual(said.released.asks,[['DELETE',`cards/${card}/content/hold`,null]]);
 assert.deepEqual([said.held.read.success,said.held.read.state,said.released.read.state],[true,'onHold','waiting']);
 assert.deepEqual(said.joined.asks,[['PUT',`cards/${card}/piece`,{of:other}]]);
 assert.deepEqual(said.left.asks,[['DELETE',`cards/${card}/piece`,null]]);
 assert.deepEqual([said.joined.read.success,said.left.read.success],[true,true]);
 assert.deepEqual([said.joined_itself.read.success,said.joined_itself.read.reason],[false,'pieceCardInvalid']);
});

test('an Agent that manages a board makes, renames and moves its lists, makes and changes its rules and buttons and sets how the board shows, a change at a time (#5563)',()=>{
 const said=run().manage, board='70000000-0000-4000-8000-000000000001', list='73000000-0000-4000-8000-000000000001', rule='72000000-0000-4000-8000-000000000001', other='71000000-0000-4000-8000-000000000002';
 assert.deepEqual(said.list.asks,[['POST',`boards/${board}/lists`,{name:'Review'}]]);
 assert.deepEqual(said.list_changed.asks,[['PATCH',`lists/${list}`,{name:'Done'}],['PATCH',`lists/${list}`,{after:other}]]);
 assert.deepEqual(said.list_first.asks,[['PATCH',`lists/${list}`,{after:null}]]);
 assert.deepEqual(said.rules,{read:{success:true,rules:[],agents:[{id:other,name:'Sami'}]},asks:[['GET',`boards/${board}/rules`,null]]});
 assert.deepEqual(said.log.read,{success:true,runs:[{id:1,outcome:'done'}]});
 assert.deepEqual(said.rule.asks,[['POST',`boards/${board}/rules`,{name:'Hand over',trigger:{kind:'button',on:'card',icon:'check'},actions:[{do:'mention',agent:other,text:'take this'}]}]]);
 assert.deepEqual(said.rule_off.asks,[['PATCH',`rules/${rule}`,{enabled:false}]]);
 assert.deepEqual(said.rule_gone.asks,[['DELETE',`rules/${rule}`,null]]);
 // What was done and what was refused of one call, each on its own.
 assert.deepEqual([said.board.read.success,said.board.read.changed,said.board.read.refused.map(one=>[one.change,one.reason])],[false,['name','covers'],[['visibility','notManaged']]]);
 for(const one of said.nothing) assert.deepEqual([one.read.success,one.asks],[false,[]]);
});

test('without the permission an Agent is told which one is missing and that an Admin of the board gives it, and a rule it did not make is not its to change (#5563)',()=>{
 const said=run().manage;
 assert.deepEqual([said.not_manager.read.success,said.not_manager.read.reason],[false,'agentNotManager']);
 assert.match(said.not_manager.read.error,/"Manage this board".*An Admin of the board gives it/);
 assert.deepEqual([said.not_its_rule.read.success,said.not_its_rule.read.reason],[false,'ruleNotYours']);
});
