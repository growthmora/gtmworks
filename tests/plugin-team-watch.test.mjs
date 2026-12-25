import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #2081: the plugin's route that watches an Agent's Team chat (ADR 0041 items 4 and 8). The module that decides what it
// attaches to and what it lets a caller ask (team_watch.py) is run alone, with stand-ins for the socket and the Engine's
// own gateway client; the route's own glue (the Engine's key checked before it accepts, the profile's chat named by the
// Engine) is read in plugin_api.py, and its closes are run with stand-ins too (#4502). The real
// route, on the pinned Engine, is the probe's question 5 (docs/engine-probes/team-chat-viewer.md).
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import asyncio, importlib.util, json, pathlib, sys

spec = importlib.util.spec_from_file_location('team_watch', pathlib.Path(sys.argv[1]) / 'team_watch.py')
tw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tw)

CHAT = 'local-chat-of-alpha'
out = {}

class Socket:
    """The caller's end: the frames sent to it, and the frames it sends (receive_text waits for one)."""
    def __init__(self, calls=()):
        self.sent = []
        self.calls = asyncio.Queue()
        for call in calls:
            self.calls.put_nowait(json.dumps(call))
    async def send_text(self, text):
        self.sent.append(json.loads(text))
    async def receive_text(self):
        return await self.calls.get()

class Client:
    def __init__(self, snapshot, since=None, frames=()):
        self.snapshot, self.since, self.events, self.asked = snapshot, since, asyncio.Queue(), []
        for frame in frames:
            self.events.put_nowait(frame)
    async def rpc(self, method, *, _timeout=None, **params):
        self.asked.append([method, params])
        if method == 'command.dispatch':
            # The Engine's own answers (docs/engine-probes/team-chat-viewer.md, question 6): a Skill's message to send, a
            # command's words, and a refusal of what it does not run on a Bot Chat.
            if params['name'] == 'slow':
                await asyncio.sleep(0.15)
            if params['name'] == 'undo':
                error = RuntimeError('unsupported_command')
                error.code = 4001
                raise error
            if params['name'] == 'long':
                return {'type': 'exec', 'output': 'x' * tw.FRAME_LIMIT}
            if params['name'] == 'launch-report':
                return {'type': 'skill', 'name': 'launch-report', 'message': 'التقرير', 'arg': params['arg'], 'timeout': _timeout}
            return {'type': 'exec', 'output': params['name']}
        if method == 'session.resume':
            return self.snapshot
        if method == 'session.events.since':
            if isinstance(self.since, Exception):
                raise self.since
            return self.since
        if method == 'session.interrupt':
            # The Engine's own answer: a turn of the generation named is stopped, any other is stale.
            if params.get('execution_generation') != self.snapshot.get('execution_generation'):
                error = RuntimeError('stale_generation')
                error.code = 4009
                raise error
            return {'execution_state': 'running'}
        if method in ('clarify.respond', 'approval.respond'):
            # The Engine's own answers (docs/engine-probes/bot-mode.md, question 7): the first answer to a waiting prompt
            # resolves it; a generation that is no turn's is stale.
            if params.get('execution_generation') != self.snapshot.get('execution_generation'):
                error = RuntimeError('stale_generation')
                error.code = 4009
                raise error
            return {'status': 'resolved', 'prompt_id': params.get('prompt_id')}
        raise AssertionError('the route asked ' + method)

def gateway(client, log):
    class Connected:
        async def __aenter__(self):
            log.append('connected')
            return client
        async def __aexit__(self, *error):
            log.append('closed')
    return lambda profile: Connected()

def frame(type_, session=CHAT, generation=None, **payload):
    one = {'jsonrpc': '2.0', 'method': 'event', 'params': {'type': type_, 'session_id': session, 'payload': payload, 'seq': 1}}
    if generation is not None:
        one['params']['execution_generation'] = generation
    return one

async def run(socket, profile, client, chats=None, beat=0.05, wait=0.3):
    log = []
    asked = []
    async def chat_of(name):
        asked.append(name)
        return (chats if chats is not None else {'alpha': CHAT}).get(name)
    task = asyncio.create_task(tw.watch(socket, profile, chat_of=chat_of, connect=gateway(client, log), beat=beat))
    await asyncio.sleep(wait)
    done = task.done()
    refused = None
    if done:
        try:
            task.result()
        except tw.Refused as error:
            refused = error.reason
    else:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
    return {'log': log, 'asked': asked, 'refused': refused, 'ended': done}

async def main():
    # An idle chat: attached, told its state, and only this chat's events carried; a quiet stretch is a beat.
    client = Client({'running': False, 'execution_generation': 3, 'last_sequence': 9, 'prompts': [], 'messages': ['never sent']},
                    frames=[frame('message.start'), frame('tool.start', name='skills_list'), frame('message.delta', 'other-session', text='not this chat'),
                            {'jsonrpc': '2.0', 'method': 'event', 'params': {'type': 'gateway.ready'}}])
    socket = Socket()
    result = await run(socket, 'alpha', client)
    out['idle'] = {'asked': client.asked, 'types': [one['params']['type'] for one in socket.sent], 'first': socket.sent[0]['params']['payload'], 'log': result['log']}

    # A turn already running: its earlier frames, from the stream's start, are sent after the state and before the live ones.
    earlier = [frame('message.start')['params'], frame('tool.start', name='skills_list')['params']]
    client = Client({'running': True, 'execution_generation': 4, 'last_sequence': 2, 'replay_epoch': 'epoch-a', 'prompts': []}, since={'events': earlier, 'snapshot_required': False},
                    frames=[frame('tool.complete', name='skills_list')])
    socket = Socket()
    await run(socket, 'alpha', client)
    out['joined'] = {'asked': client.asked, 'types': [one['params']['type'] for one in socket.sent][:4], 'replayed': socket.sent[0]['params']['payload']['replayed']}

    # The stream numbers on across turns, so it can hold earlier turns: only the running turn's own frames are replayed.
    stream = [frame('message.start', generation=3)['params'], frame('message.complete', generation=3)['params'],
              frame('message.start', generation=4)['params'], frame('tool.start', generation=4, name='skills_list')['params'],
              frame('session.info')['params']]
    client = Client({'running': True, 'execution_generation': 4, 'last_sequence': 40, 'prompts': []}, since={'events': stream, 'snapshot_required': False})
    socket = Socket()
    await run(socket, 'alpha', client)
    out['earlier_turn'] = [[one['params']['type'], one['params'].get('execution_generation')] for one in socket.sent][:4]

    # A stream that no longer holds the turn's start is not replayed, and the caller is told so.
    client = Client({'running': True, 'execution_generation': 4, 'last_sequence': 900, 'prompts': []}, since={'events': [], 'snapshot_required': True})
    socket = Socket()
    await run(socket, 'alpha', client)
    out['trimmed'] = socket.sent[0]['params']['payload']['replayed']

    # A profile the Engine does not hold, one with no chat, and a name that is no profile id: refused before any attach.
    for name in ['beta', 'alpha', '../alpha', 'ALPHA', '', 'a' * 65, 'alpha;x']:
        client = Client({'running': False})
        result = await run(Socket(), name, client, chats={'alpha': None})
        out['refused:' + name] = {'reason': result['refused'], 'connected': result['log'], 'asked': result['asked']}

    # Any method a caller sends is refused, whatever it is, and nothing reaches the Engine beyond the attach.
    calls = [{'id': i, 'method': method, 'params': params} for i, (method, params) in enumerate([
        ('session.interrupt', {'execution_generation': 4}),
        ('clarify.respond', {'prompt_id': 'p', 'answer': 'x'}),
        ('approval.respond', {'prompt_id': 'p', 'choice': 'once'}),
        ('prompt.submit', {'text': 'hello'}),
        ('session.resume', {'session_id': 'local-another-chat'}),
        ('session.close', {}),
        ('session.events.since', {'session_id': 'local-another-chat', 'last_sequence': 0}),
        ('__proto__', {}), (None, {}), (7, {}),
    ])]
    client = Client({'running': False})
    socket = Socket(calls)
    await run(socket, 'alpha', client)
    answers = [one for one in socket.sent if 'id' in one]
    out['calls'] = {'answers': [[one['id'], one['error']['code'], one['error']['message']] for one in answers], 'results': [one for one in answers if 'result' in one],
                    'asked': client.asked, 'named': sorted(tw.METHODS)}

    # The Stop (#2082): interrupt stops the turn named by its execution generation, on the route's own chat and never one the
    # caller names; a generation that is no turn's is the Engine's own refusal, told by its code; a bad one is refused before it.
    client = Client({'running': True, 'execution_generation': 4, 'last_sequence': 2, 'prompts': []}, since={'events': [], 'snapshot_required': True})
    socket = Socket([{'id': 'a', 'method': 'interrupt', 'params': {'execution_generation': 4, 'session_id': 'local-another-chat'}},
                     {'id': 'b', 'method': 'interrupt', 'params': {'execution_generation': 3}},
                     {'id': 'c', 'method': 'interrupt', 'params': {'execution_generation': '4'}},
                     {'id': 'd', 'method': 'interrupt', 'params': {'execution_generation': True}},
                     {'id': 'e', 'method': 'interrupt', 'params': {}},
                     {'id': 'f', 'method': 'interrupt'}])
    await run(socket, 'alpha', client)
    out['stop'] = {'answers': {one['id']: one.get('result') if 'result' in one else [one['error']['code'], one['error']['message']] for one in socket.sent if 'id' in one},
                   'asked': [one for one in client.asked if one[0] == 'session.interrupt']}

    # The answers (#2083): clarify and approve answer the prompt named by its id and its turn's generation, on the route's own
    # chat and never one the caller names, with the session's own reply methods; a bad id, generation, answer or choice is
    # refused before the Engine is asked.
    client = Client({'running': True, 'execution_generation': 4, 'last_sequence': 2, 'prompts': []}, since={'events': [], 'snapshot_required': True})
    socket = Socket([{'id': 'a', 'method': 'clarify', 'params': {'prompt_id': '6483cea2b7', 'execution_generation': 4, 'answer': 'Team', 'session_id': 'local-another-chat'}},
                     {'id': 'b', 'method': 'approve', 'params': {'prompt_id': 'req-1', 'execution_generation': 4, 'choice': 'once'}},
                     {'id': 'c', 'method': 'approve', 'params': {'prompt_id': 'req-1', 'execution_generation': 3, 'choice': 'deny'}},
                     {'id': 'd', 'method': 'clarify', 'params': {'prompt_id': 'not an id', 'execution_generation': 4, 'answer': 'x'}},
                     {'id': 'e', 'method': 'clarify', 'params': {'prompt_id': 'p1', 'execution_generation': '4', 'answer': 'x'}},
                     {'id': 'f', 'method': 'clarify', 'params': {'prompt_id': 'p1', 'execution_generation': 4, 'answer': 7}},
                     {'id': 'g', 'method': 'clarify', 'params': {'prompt_id': 'p1', 'execution_generation': 4, 'answer': 'x' * 120009}},
                     {'id': 'j', 'method': 'approve', 'params': {'prompt_id': 'p1', 'execution_generation': 4, 'choice': 'always'}},
                     {'id': 'k', 'method': 'clarify', 'params': {'prompt_id': 'p2', 'execution_generation': 4, 'answer': 'x' * 120008}},
                     {'id': 'h', 'method': 'approve', 'params': {'prompt_id': 'p1', 'execution_generation': 4, 'choice': 'yolo'}},
                     {'id': 'i', 'method': 'approve', 'params': {'prompt_id': 'p1', 'execution_generation': True, 'choice': 'once'}}])
    await run(socket, 'alpha', client)
    out['answers'] = {'answers': {one['id']: one.get('result') if 'result' in one else [one['error']['code'], one['error']['message']] for one in socket.sent if 'id' in one},
                      'asked': [one for one in client.asked if one[0] in ('clarify.respond', 'approval.respond')]}

    # A command or a Skill (#4476): the route's command runs it on the route's own chat, on a connection of its own, so a slow one holds
    # up neither the chat's frames nor a Stop. A session, a method, a name that is none or words past the limit are refused
    # before the Engine is asked.
    client = Client({'running': True, 'execution_generation': 4, 'last_sequence': 2, 'prompts': []}, since={'events': [], 'snapshot_required': True})
    socket = Socket([{'id': 'slow', 'method': 'command', 'params': {'name': 'slow'}},
                     {'id': 'stop', 'method': 'interrupt', 'params': {'execution_generation': 4}},
                     {'id': 'skill', 'method': 'command', 'params': {'name': 'launch-report', 'arg': 'for week 2\nin Arabic'}},
                     {'id': 'undo', 'method': 'command', 'params': {'name': 'undo', 'arg': ''}},
                     {'id': 'long', 'method': 'command', 'params': {'name': 'long', 'arg': ''}},
                     {'id': 'session', 'method': 'command', 'params': {'name': 'help', 'arg': '', 'session_id': 'local-another-chat'}},
                     {'id': 'method', 'method': 'command', 'params': {'name': 'help', 'method': 'session.close'}},
                     *[{'id': 'name%d' % at, 'method': 'command', 'params': {'name': name, 'arg': ''}} for at, name in enumerate(
                         [None, 7, '', '/help', 'help me', 'help\n', '../help', '.help', 'a' * 129])],
                     {'id': 'arg', 'method': 'command', 'params': {'name': 'help', 'arg': 7}},
                     {'id': 'words', 'method': 'command', 'params': {'name': 'help', 'arg': 'x' * (tw.ARG_LIMIT + 1)}},
                     {'id': 'none', 'method': 'command'}])
    result = await run(socket, 'alpha', client, wait=0.6)
    out['command'] = {'answers': {one['id']: one.get('result') if 'result' in one else [one['error']['code'], one['error']['message']] for one in socket.sent if 'id' in one},
                      'order': [one['id'] for one in socket.sent if one.get('id') in ('slow', 'stop')],
                      'asked': [one for one in client.asked if one[0] == 'command.dispatch'], 'log': result['log'], 'ended': result['ended']}

    # A command whose own connection cannot be had is told as failed, and the watch goes on; one still running when the watch
    # ends does not outlive it.
    client = Client({'running': False})
    socket = Socket([{'id': 'a', 'method': 'command', 'params': {'name': 'slow'}}])
    result = await run(socket, 'alpha', client, wait=0.05)
    out['command_left'] = {'log': result['log'], 'answers': [one for one in socket.sent if 'id' in one]}

    # A caller that sends what is no call at all is not answered and does not end the watch.
    client = Client({'running': False})
    socket = Socket()
    socket.calls.put_nowait('not json'); socket.calls.put_nowait('[1]')
    result = await run(socket, 'alpha', client)
    out['noise'] = {'ended': result['ended'], 'answers': [one for one in socket.sent if 'id' in one]}

    # A gateway that drops ends the watch.
    client = Client({'running': False}, frames=[ConnectionError('Gateway disconnected')])
    result = await run(Socket(), 'alpha', client, wait=0.3)
    out['dropped'] = {'ended': result['ended'], 'log': result['log']}

asyncio.run(main())
print(json.dumps(out))
`;
const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8',timeout:60000});
assert.equal(ran.status,0,ran.stderr);
const out=JSON.parse(ran.stdout);

test('an idle chat is attached, its state told first, and only this chat\'s events carried, a quiet stretch as a beat',()=>{
 assert.deepEqual(out.idle.asked,[['session.resume',{session_id:'local-chat-of-alpha',omit_messages:true}]],'one attach, no history read, no events read for an idle chat');
 assert.deepEqual(out.idle.first,{running:false,execution_generation:3,last_sequence:9,prompts:[],replayed:false,session:'local-chat-of-alpha'},'the state and the chat\'s session (#3122), and none of the history');
 assert.equal(out.idle.types[0],'watch.attached');
 assert.deepEqual(out.idle.types.filter(type=>type!=='watch.beat'),['watch.attached','message.start','tool.start'],'another session\'s frame and the gateway\'s own are not carried');
 assert.ok(out.idle.types.includes('watch.beat'),'a quiet stretch is a beat');
 assert.deepEqual(out.idle.log,['connected','closed'],'the connection ends with the watch');
});

test('a turn already running sends its earlier frames from the stream\'s start before the live ones',()=>{
 assert.deepEqual(out.joined.asked,[['session.resume',{session_id:'local-chat-of-alpha',omit_messages:true}],['session.events.since',{session_id:'local-chat-of-alpha',last_sequence:0,replay_epoch:'epoch-a'}]]);
 assert.deepEqual(out.joined.types,['watch.attached','message.start','tool.start','tool.complete']);
 assert.equal(out.joined.replayed,true);
 assert.equal(out.trimmed,false,'a stream that no longer holds the turn\'s start says it was not replayed');
});

test('a stream that holds earlier turns replays only the running turn\'s own frames',()=>{
 assert.deepEqual(out.earlier_turn,[['watch.attached',null],['message.start',4],['tool.start',4],['session.info',null]]);
});

test('a profile the Engine does not hold, one with no chat and a name that is no profile id are refused before any attach',()=>{
 for(const name of ['beta','alpha']) assert.deepEqual(out[`refused:${name}`],{reason:'no_chat',connected:[],asked:[name]},name);
 for(const name of ['../alpha','ALPHA','','a'.repeat(65),'alpha;x']) assert.deepEqual(out[`refused:${name}`],{reason:'profile',connected:[],asked:[]},`${JSON.stringify(name)} is never looked up`);
});

test('any method a caller does not name is refused and nothing reaches the Engine beyond the attach',()=>{
 assert.deepEqual(out.calls.named,['approve','clarify','command','connection','interrupt'],'the Stop (#2082), the two answers (#2083), a box left for later (#4561) and a command (#4476), each by the route\'s own name, never the Engine\'s');
 assert.equal(out.calls.answers.length,10);
 for(const [,code,message] of out.calls.answers) assert.deepEqual([code,message],[4004,'method_not_named']);
 assert.deepEqual(out.calls.results,[]);
 assert.deepEqual(out.calls.asked,[['session.resume',{session_id:'local-chat-of-alpha',omit_messages:true}]],'a session id the caller names is never used');
});

test('the Stop stops the turn named by its execution generation on the route\'s own chat, and refuses a generation that is no number',()=>{
 assert.deepEqual(out.stop.asked,[['session.interrupt',{session_id:'local-chat-of-alpha',execution_generation:4}],['session.interrupt',{session_id:'local-chat-of-alpha',execution_generation:3}]],'the chat is the route\'s own, a session the caller names is dropped, and a generation that is no number never reaches the Engine');
 assert.deepEqual(out.stop.answers.a,{execution_state:'running'});
 assert.deepEqual(out.stop.answers.b,[4009,'stale_generation'],'the Engine\'s own refusal of a turn that is not running, by its code');
 for(const id of ['c','d','e','f']) assert.deepEqual(out.stop.answers[id],[4004,'generation'],id);
});

test('a question and a Permission request are answered by the prompt\'s id and generation on the route\'s own chat, and a bad one is refused before the Engine',()=>{
 assert.deepEqual(out.answers.asked.filter(([,params])=>params.prompt_id!=='p2'),[
  ['clarify.respond',{session_id:'local-chat-of-alpha',prompt_id:'6483cea2b7',execution_generation:4,answer:'Team'}],
  ['approval.respond',{session_id:'local-chat-of-alpha',prompt_id:'req-1',execution_generation:4,choice:'once'}],
  ['approval.respond',{session_id:'local-chat-of-alpha',prompt_id:'req-1',execution_generation:3,choice:'deny'}]],'the chat is the route\'s own, and a session the caller names is dropped');
 assert.deepEqual(out.answers.answers.a,{status:'resolved',prompt_id:'6483cea2b7'});
 assert.deepEqual(out.answers.answers.b,{status:'resolved',prompt_id:'req-1'});
 assert.deepEqual(out.answers.answers.c,[4009,'stale_generation'],'the Engine\'s own refusal, by its code');
 assert.deepEqual(out.answers.answers.d,[4004,'prompt']);
 for(const id of ['e','i']) assert.deepEqual(out.answers.answers[id],[4004,'generation'],id);
 for(const id of ['f','g']) assert.deepEqual(out.answers.answers[id],[4004,'answer'],id);
 // Always allow is no choice a Team chat sends (#2083): refused before the Engine, whoever calls the route.
 for(const id of ['h','j']) assert.deepEqual(out.answers.answers[id],[4004,'choice'],id);
 // The longest answer a card sends, as one JSON list with every character escaped, reaches the Engine.
 assert.equal(out.answers.asked.filter(([,params])=>params.prompt_id==='p2').length,1);
});

test('a command runs on the route\'s own chat, on a connection of its own that holds up no Stop, and answers what the Engine answered',()=>{
 const {answers,asked,order,log,ended}=out.command;
 const chat={session_id:'local-chat-of-alpha'};
 assert.deepEqual(asked,[['command.dispatch',{...chat,name:'slow',arg:''}],['command.dispatch',{...chat,name:'launch-report',arg:'for week 2\nin Arabic'}],
  ['command.dispatch',{...chat,name:'undo',arg:''}],['command.dispatch',{...chat,name:'long',arg:''}]],'the chat is the route\'s own, and nothing refused reaches the Engine');
 assert.deepEqual(answers.slow,{type:'exec',output:'slow'});
 assert.deepEqual(order,['stop','slow'],'a slow command does not hold up a Stop');
 assert.equal(answers.skill.message,'التقرير'); assert.ok(answers.skill.timeout>10,'the Engine is given longer than a plain call');
 assert.deepEqual(answers.undo,[4001,'unsupported_command'],'the Engine\'s own refusal, by its code');
 assert.deepEqual(answers.long,[4004,'too_long'],'an answer no frame carries is told, never dropped');
 assert.equal(log.filter(each=>each==='connected').length,5,'the watch\'s connection, and one for each command run');
 assert.equal(log.filter(each=>each==='closed').length,5); assert.equal(ended,false);
});

test('a command that names a session or a method, a malformed name, or words past the limit is refused before the Engine',()=>{
 const {answers}=out.command;
 for(const id of ['session','method']) assert.deepEqual(answers[id],[4004,'params'],id);
 for(const id of [...Array.from({length:9},(_,at)=>`name${at}`),'none']) assert.deepEqual(answers[id],[4004,'name'],id);
 for(const id of ['arg','words']) assert.deepEqual(answers[id],[4004,'arg'],id);
 assert.deepEqual(out.command_left,{log:['connected','connected','closed','closed'],answers:[]},'a command still running ends with its watch');
});

test('what is no call is let go, and a gateway that drops ends the watch',()=>{
 assert.deepEqual(out.noise,{ended:false,answers:[]});
 assert.deepEqual(out.dropped,{ended:true,log:['connected','closed']});
});

// #4502: the route itself (plugin_api.py) run with stand-ins for the web framework, its watch ended each way it can end,
// over a socket whose page is there, is gone (Starlette raises WebSocketDisconnect from close) or was closed already
// (Starlette's RuntimeError).
const closing=String.raw`
import asyncio, importlib.util, json, os, pathlib, sys, types

def stub(name, **members):
    module = types.ModuleType(name)
    module.__dict__.update(members)
    sys.modules[name] = module

class Router:
    def __getattr__(self, method):
        return lambda *a, **k: lambda route: route
class HTTPException(Exception):
    pass
class WebSocketDisconnect(Exception):
    def __init__(self, code=1000, reason=None):
        self.code = code
given = lambda *a, **k: None
stub('fastapi', APIRouter=Router, HTTPException=HTTPException, Query=given, Request=object, WebSocket=object, WebSocketDisconnect=WebSocketDisconnect)
stub('pydantic', BaseModel=object, Field=given)
stub('starlette')
stub('starlette.concurrency', run_in_threadpool=given)
stub('starlette.responses', StreamingResponse=object)

spec = importlib.util.spec_from_file_location('plugin_api', pathlib.Path(sys.argv[1]) / 'dashboard/plugin_api.py')
api = importlib.util.module_from_spec(spec)
spec.loader.exec_module(api)
os.environ['HERMES_DASHBOARD_SESSION_TOKEN'] = 'key'

class Socket:
    def __init__(self, fails):
        self.fails, self.closes = fails, []
    async def accept(self):
        pass
    async def close(self, code=1000, reason=None):
        self.closes.append([code, reason])
        if self.fails is not None:
            raise self.fails

async def main():
    out = {}
    for ending, ended in {'end': None, 'refused': api.team_watch.Refused('no_chat'), 'dropped': ConnectionError('Gateway disconnected')}.items():
        async def watch(*a, **k):
            if ended is not None:
                raise ended
        api.team_watch.watch = watch
        for page, fails in {'there': None, 'gone': WebSocketDisconnect(1006), 'closed': RuntimeError('Cannot call "send" once a close message has been sent.'),
                            'fault': ValueError('a fault of our own')}.items():
            socket = Socket(fails)
            try:
                await api.team_chat_watch(socket, 'alpha', 'key')
                raised = None
            except Exception as error:
                raised = type(error).__name__
            out[ending + ':' + page] = {'closes': socket.closes, 'raised': raised}
    print(json.dumps(out))

asyncio.run(main())
`;

test('a page already gone when its watch ends raises nothing from the route, and one still there is told why (#4502)',()=>{
 const ended=spawnSync('python3',['-c',closing,plugin],{encoding:'utf8',timeout:60000});
 assert.equal(ended.status,0,ended.stderr);
 const route=JSON.parse(ended.stdout);
 for(const [ending,close] of Object.entries({end:[1000,null],refused:[4004,'no_chat'],dropped:[1011,'gateway']})) {
  for(const page of ['there','gone','closed']) assert.deepEqual(route[`${ending}:${page}`],{closes:[close],raised:null},`${ending}, the page ${page}`);
  assert.equal(route[`${ending}:fault`].raised,'ValueError',`${ending}: any other error is still told`);
 }
});

test('the route checks the Engine\'s key before it accepts, and names the chat from the Engine, never from the caller',()=>{
 const api=readFileSync(join(plugin,'dashboard/plugin_api.py'),'utf8');
 const route=api.slice(api.indexOf('@router.websocket("/team-chat-watch")'));
 assert.ok(route.indexOf('hmac.compare_digest')>-1&&route.indexOf('hmac.compare_digest')<route.indexOf('await websocket.accept()'),'the key is compared before the socket is accepted');
 assert.match(route,/HERMES_DASHBOARD_SESSION_TOKEN/);
 assert.match(route,/chat_of=chat_of/);
 assert.match(route,/teamchat\._canonical/);
 assert.doesNotMatch(route,/session_id|session:/i,'the route takes no session from the caller');
 assert.match(api,/discover_gateway_endpoint/,'the gateway is discovered, never started');
 assert.doesNotMatch(api,/ensure_gateway_runtime/);
});
