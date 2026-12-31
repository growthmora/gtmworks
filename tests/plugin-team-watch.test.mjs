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
        # The chat's goal and loop as the Engine holds them (#5069), and the methods it does not answer.
        self.held, self.fails = {'goal': None, 'loop': None}, ()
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
            if params['name'] == 'goal':
                self.held['goal'] = {'status': 'active'}
                return {'type': 'send', 'message': 'go on with it', 'display': '/goal resume', 'goal_resume': 'token-2', 'notice': 'Goal resumed: the launch copy'}
            if params['name'] == 'launch-report':
                return {'type': 'skill', 'name': 'launch-report', 'message': 'Dvořák', 'arg': params['arg'], 'timeout': _timeout}
            return {'type': 'exec', 'output': params['name']}
        if method == 'session.resume':
            # A failure asked for is the command's own attach, never the watch's.
            if method in self.fails and any(one[0] == 'command.dispatch' for one in self.asked):
                raise RuntimeError('the Engine did not take it')
            return self.snapshot
        if method == 'session.events.since':
            if isinstance(self.since, Exception):
                raise self.since
            return self.since
        if method in self.fails:
            raise RuntimeError('the Engine did not take it')
        if method == 'session.control.read':
            return {'control': dict(self.held)}
        if method == 'session.control':
            kind, act = params['action'].split('.')
            self.held[kind] = {'status': 'paused' if act == 'pause' else 'active'} if act in ('pause', 'resume') else None
            answer = {'control': dict(self.held), 'dispatch': {'type': 'exec', 'output': 'done'}}
            if params['action'] == 'goal.resume':
                answer.update(dispatch={'type': 'send', 'message': 'go on with it'}, goal_resume='token-1')
            return answer
        if method == 'prompt.submit':
            return {'status': 'queued'}
        if method == 'subagent.list':
            # The Engine's own rows (docs/engine-probes/conversation-socket.md, 26.2).
            return {'subagents': [{'subagent_id': 'sa-0-ab', 'child_session_id': 'c1', 'delegation_id': 'd1', 'goal': 'count the posts', 'model': 'm', 'started_at': 1700000000.5,
                                   'status': 'running', 'tool_count': 1, 'last_tool': 'skills_list', 'accepting_steer': True}], 'delegations': []}
        if method == 'subagent.interrupt':
            return {'found': params['subagent_id'] == 'sa-0-ab', 'subagent_id': params['subagent_id']}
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

async def held(calls, goal=None, loop=None, fails=(), generation=4, at=None):
    # What a chat with this goal and loop is asked, and answers, for these calls (#5069).
    client = Client({'running': True, 'execution_generation': generation, 'last_sequence': 0, 'prompts': []}, since={'events': [], 'snapshot_required': False})
    client.held, client.fails = {'goal': goal and {'status': goal, **({'created_at': at} if at else {})}, 'loop': loop and {'status': loop}}, fails
    socket = Socket(calls)
    await run(socket, 'alpha', client)
    asked = [one for one in client.asked if one[0] not in ('session.resume', 'session.events.since')]
    return {'asked': asked, 'held': client.held, 'answers': {one['id']: one.get('result', one.get('error')) for one in socket.sent if 'id' in one}}

async def main():
    stop = [{'id': 's', 'method': 'interrupt', 'params': {'execution_generation': 4}}]
    out['stop_goal'] = await held(stop, goal='active')
    out['stop_loop'] = await held(stop, loop='active')
    out['stop_neither'] = await held(stop, goal='paused', loop='done')
    out['stop_ended'] = await held([{'id': 's', 'method': 'interrupt', 'params': {'execution_generation': 3}}], goal='active', loop='active')
    out['stop_unread'] = await held(stop, goal='active', fails=('session.control.read',))
    out['control'] = await held([{'id': 'read', 'method': 'control', 'params': {}}, *[{'id': action, 'method': 'control', 'params': {'action': action}} for action in
        ('goal.pause', 'goal.resume', 'goal.clear', 'loop.pause', 'loop.resume', 'loop.stop')]], goal='active', loop='active')
    client_goal = {'id': 'mine', 'method': 'control', 'params': {'action': 'goal.clear', 'created_at': 1798303769.8276308}}
    for name, at in (('control_seen', 1798303769.8276308), ('control_replaced', 1798303799.5)):
        out[name] = await held([client_goal], goal='active', at=at)
    out['control_gone'] = await held([client_goal])
    out['control_refused'] = await held([{'id': f'x{at}', 'method': 'control', 'params': params} for at, params in enumerate(
        [{'action': 'goal.edit'}, {'action': 'heartbeat.stop'}, {'action': 'goal.pause', 'created_at': '1'}, {'action': 'goal.pause', 'created_at': True}, {'created_at': 1.0}, {'action': None}, {'action': ['goal.pause']}, {'action': 'goal.pause', 'session_id': 'local-other'},
         {'session_id': 'local-other'}, {'method': 'session.control'}, {'action': 'goal.pause', 'args': {}}])], goal='active')
    out['resume_typed'] = await held([{'id': 'r', 'method': 'command', 'params': {'name': 'goal', 'arg': 'resume'}}], goal='paused')
    out['resume_typed_unsent'] = await held([{'id': 'r', 'method': 'command', 'params': {'name': 'goal', 'arg': 'resume'}}], goal='paused', fails=('session.resume',))
    out['resume_unsent'] = await held([{'id': 'r', 'method': 'control', 'params': {'action': 'goal.resume'}}], goal='paused', fails=('prompt.submit',))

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
    out['joined'] = {'asked': client.asked, 'epoch': socket.sent[0]['params']['payload']['replay_epoch'], 'types': [one['params']['type'] for one in socket.sent][:4], 'replayed': socket.sent[0]['params']['payload']['replayed']}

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

    # The sub-agents working on the chat, and one stopped (#5412), each on the route's own chat.
    client = Client({'running': False})
    socket = Socket([{'id': 'list', 'method': 'subagents', 'params': {}},
                     {'id': 'one', 'method': 'stop_subagent', 'params': {'subagent_id': 'sa-0-ab'}},
                     {'id': 'gone', 'method': 'stop_subagent', 'params': {'subagent_id': 'sa-9-zz'}},
                     {'id': 'session', 'method': 'subagents', 'params': {'session_id': 'local-another-chat'}},
                     {'id': 'other', 'method': 'stop_subagent', 'params': {'subagent_id': 'sa-0-ab', 'session_id': 'local-another-chat'}},
                     {'id': 'bad', 'method': 'stop_subagent', 'params': {'subagent_id': 'a b'}},
                     {'id': 'none', 'method': 'stop_subagent'}])
    await run(socket, 'alpha', client)
    out['subagents'] = {'answers': {one['id']: one.get('result') if 'result' in one else [one['error']['code'], one['error']['message']] for one in socket.sent if 'id' in one},
                        'asked': [one for one in client.asked if one[0].startswith('subagent.')]}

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

async def signing():
    # The box for a sign-in (#5402): the Engine's own request frames, and what a person gave as the frame that answers one.
    ask = lambda id, method='vault.save_login', session=CHAT, **params: {'jsonrpc': '2.0', 'id': id, 'method': method, 'params': {'session_id': session, **params}}
    client = Client({'running': True, 'execution_generation': 4, 'last_sequence': 9, 'open_requests': [ask('srq-00000000000a', origin='https://shop.test', site='shop.test'), ask('srq-00000000000b', 'sudo', reason='x')]},
                    since={'events': []}, frames=[ask('srq-00000000000c', 'vault.code', site='shop.test', hint=''), ask('srq-00000000000d', 'secret'), ask('srq-00000000000e', session='another', site='x', origin='x'),
                                                  frame('request.cancel', id='srq-00000000000c', method='vault.code', reason='resolved')])
    wire = []
    class Wire:
        async def send(self, text):
            wire.append(json.loads(text))
    client.websocket = Wire()
    given = lambda id, **params: {'id': id, 'method': 'sign_in', 'params': params}
    socket = Socket([given('a', request_id='srq-00000000000a', value='typed words', session_id='another'), given('b', request_id='srq-00000000000a', value=''),
                     given('c', request_id='p1', value='typed words'), given('d', request_id='srq-00000000000a'), given('e', request_id='srq-00000000000a', value='x' * 20001)])
    await run(socket, 'alpha', client)
    out['signing'] = {'prompts': socket.sent[0]['params']['payload']['prompts'], 'events': [[one['params']['type'], one['params']['payload']] for one in socket.sent[1:] if one.get('method') == 'event' and one['params']['type'] != 'watch.beat'],
                      'answers': {one['id']: one.get('result') or one['error']['message'] for one in socket.sent if 'id' in one}, 'wire': wire}

asyncio.run(main())
asyncio.run(signing())
print(json.dumps(out))
`;
const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8',timeout:60000});
assert.equal(ran.status,0,ran.stderr);
const out=JSON.parse(ran.stdout);

test('an idle chat is attached, its state told first, and only this chat\'s events carried, a quiet stretch as a beat',()=>{
 assert.deepEqual(out.idle.asked,[['session.resume',{session_id:'local-chat-of-alpha',omit_messages:true}]],'one attach, no history read, no events read for an idle chat');
 assert.deepEqual(out.idle.first,{running:false,execution_generation:3,last_sequence:9,replay_epoch:null,prompts:[],replayed:false,session:'local-chat-of-alpha'},'the state and the chat\'s session (#3122), and none of the history');
 assert.equal(out.idle.types[0],'watch.attached');
 assert.deepEqual(out.idle.types.filter(type=>type!=='watch.beat'),['watch.attached','message.start','tool.start'],'another session\'s frame and the gateway\'s own are not carried');
 assert.ok(out.idle.types.includes('watch.beat'),'a quiet stretch is a beat');
 assert.deepEqual(out.idle.log,['connected','closed'],'the connection ends with the watch');
});

test('a turn already running sends its earlier frames from the stream\'s start before the live ones',()=>{
 assert.deepEqual(out.joined.asked,[['session.resume',{session_id:'local-chat-of-alpha',omit_messages:true}],['session.events.since',{session_id:'local-chat-of-alpha',last_sequence:0,replay_epoch:'epoch-a'}]]);
 assert.equal(out.joined.epoch,'epoch-a','the stream\'s epoch, which tells a caller an Engine that restarted (#5807)');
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
 assert.deepEqual(out.calls.named,['approve','clarify','command','connection','control','interrupt','sign_in','stop_subagent','subagents'],'the Stop (#2082), the two answers (#2083), a box left for later (#4561), a sign-in (#5402), a command (#4476), the goal and the loop (#5069) and the sub-agents (#5412), each by the route\'s own name, never the Engine\'s');
 assert.equal(out.calls.answers.length,10);
 for(const [,code,message] of out.calls.answers) assert.deepEqual([code,message],[4004,'method_not_named']);
 assert.deepEqual(out.calls.results,[]);
 assert.deepEqual(out.calls.asked,[['session.resume',{session_id:'local-chat-of-alpha',omit_messages:true}]],'a session id the caller names is never used');
});

test('the working sub-agents are listed and one is stopped, on the route\'s own chat alone (#5412)',()=>{
 assert.deepEqual(out.subagents.answers.list,{subagents:[{subagent_id:'sa-0-ab',goal:'count the posts',started_at:1700000000.5,tool_count:1,last_tool:'skills_list'}]},'the rest of the Engine\'s row stays in the Engine');
 assert.deepEqual([out.subagents.answers.one,out.subagents.answers.gone],[{found:true},{found:false}]);
 assert.deepEqual(out.subagents.answers.session,[4004,'params']);
 for(const id of ['other','bad','none']) assert.deepEqual(out.subagents.answers[id],[4004,'subagent'],id);
 assert.deepEqual(out.subagents.asked,[['subagent.list',{session_id:'local-chat-of-alpha'}],...['sa-0-ab','sa-9-zz'].map(subagent_id=>['subagent.interrupt',{session_id:'local-chat-of-alpha',subagent_id}])]);
});

test('the Stop stops the turn named by its execution generation on the route\'s own chat, and refuses a generation that is no number',()=>{
 assert.deepEqual(out.stop.asked,[4,3].map(generation=>['session.interrupt',{session_id:'local-chat-of-alpha',execution_generation:generation,hold_queue:false}]),'the chat is the route\'s own, a session the caller names is dropped, and a generation that is no number never reaches the Engine');
 assert.deepEqual(out.stop.answers.a,{execution_state:'running'});
 assert.deepEqual(out.stop.answers.b,[4009,'stale_generation'],'the Engine\'s own refusal of a turn that is not running, by its code');
 for(const id of ['c','d','e','f']) assert.deepEqual(out.stop.answers[id],[4004,'generation'],id);
});

const chat={session_id:'local-chat-of-alpha'};
const acts=({asked})=>asked.filter(([method])=>method!=='session.control.read').map(([method,params])=>method==='session.control'?params.action:method);

test('a Stop leaves no goal and no loop to begin a turn behind it (#5069)',()=>{
 // The loop before the turn is stopped, as its next run may wait behind that turn; the goal by the Engine, told `hold_queue`,
 // and after it here where the Engine left it running.
 assert.deepEqual(acts(out.stop_goal),['session.interrupt','goal.pause']);
 assert.deepEqual(acts(out.stop_loop),['loop.pause','session.interrupt']);
 assert.deepEqual(acts(out.stop_neither),['session.interrupt'],'one that is paused or done is left as it is');
 assert.deepEqual(acts(out.stop_ended),['loop.pause','session.interrupt','goal.pause'],'a turn that ended on its way: nothing goes on either');
 assert.deepEqual(out.stop_ended.answers.s,{code:4009,message:'stale_generation'});
 assert.deepEqual(acts(out.stop_unread),['session.interrupt'],'an Engine that cannot say what stands still stops the turn');
 assert.deepEqual(out.stop_unread.answers.s,{execution_state:'running'});
});

test('the goal and the loop are read, and acted on with six actions alone, on the route\'s own chat (#5069)',()=>{
 assert.deepEqual(out.control.asked[0],['session.control.read',chat]);
 assert.deepEqual(out.control.answers.read,{control:{goal:{status:'active'},loop:{status:'active'}}});
 assert.deepEqual(acts(out.control),['goal.pause','goal.resume','prompt.submit','goal.clear','loop.pause','loop.resume','loop.stop']);
 for(const [method,params] of out.control.asked) assert.equal(params.session_id,chat.session_id,method);
 assert.deepEqual(out.control.answers['loop.stop'],{control:{goal:null,loop:null}},'each answers what is there after it, and nothing else of the Engine\'s');
 // The Engine leaves the resumed goal's next message to the client that asked: hidden, so no client draws it as a person's, and
 // with the Engine's own token, so one paused meanwhile is dropped.
 const [,sent]=out.control.asked.find(([method])=>method==='prompt.submit');
 assert.match(sent.input_id,/^gtmworks-goal-[0-9a-f]{32}$/);
 assert.deepEqual({...sent,input_id:''},{...chat,text:'go on with it',input_id:'',display_kind:'hidden',goal_resume:'token-1'});
});

test('an action for a goal or a loop that another took the place of, or that is gone, is refused and does nothing (#5069)',()=>{
 assert.deepEqual(acts(out.control_seen),['goal.clear']); assert.equal(out.control_seen.held.goal,null);
 for(const [name,goal] of [['control_replaced',{status:'active',created_at:1798303799.5}],['control_gone',null]]) {
  assert.deepEqual(acts(out[name]),[],name); assert.deepEqual(out[name].answers.mine,{code:4004,message:'replaced'}); assert.deepEqual(out[name].held.goal,goal);
 }
});

test('an action not named, a session or a method is refused before the Engine is asked (#5069)',()=>{
 assert.deepEqual(out.control_refused.asked,[]);
 assert.deepEqual(Object.values(out.control_refused.answers).map(({code,message})=>`${code} ${message}`),['action','action','params','params','params','action','action','params','params','params','params'].map(why=>`4004 ${why}`));
});

test('a goal resumed by its command goes on the same way, and its message is never handed out as a person\'s (#5069)',()=>{
 assert.deepEqual(out.resume_typed.asked.map(([method])=>method),['command.dispatch','prompt.submit']);
 const [,sent]=out.resume_typed.asked[1];
 assert.deepEqual({...sent,input_id:''},{...chat,text:'go on with it',input_id:'',display_kind:'hidden',goal_resume:'token-2'});
 assert.deepEqual(out.resume_typed.answers.r,{type:'exec',output:'Goal resumed: the launch copy'});
});

test('a goal whose next message could not be sent is not left running with nothing to run it (#5069)',()=>{
 assert.deepEqual(acts(out.resume_unsent),['goal.resume','prompt.submit','goal.pause']);
 assert.equal(out.resume_unsent.answers.r.code,5000);
 assert.deepEqual(out.resume_unsent.held.goal,{status:'paused'});
 // Resumed by its command, on a connection that then could not attach to the chat.
 assert.deepEqual(acts(out.resume_typed_unsent),['command.dispatch','goal.pause']);
 assert.deepEqual(out.resume_typed_unsent.held.goal,{status:'paused'}); assert.deepEqual(out.resume_typed.held.goal,{status:'active'});
 assert.equal(out.resume_typed_unsent.answers.r.code,5000);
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

test('the box for a sign-in: the Engine\'s two requests of this chat are told, and what a person gives is their answer alone (#5402)',()=>{
 const login={kind:'sign_in',prompt_id:'srq-00000000000a',method:'vault.save_login',params:{origin:'https://shop.test',site:'shop.test'}};
 assert.deepEqual(out.signing.prompts,[login],'one that waited before the watch came is told with its state; a sudo is not');
 assert.deepEqual(out.signing.events,[['sign_in.request',{kind:'sign_in',prompt_id:'srq-00000000000c',method:'vault.code',params:{site:'shop.test'}}],
  ['request.cancel',{id:'srq-00000000000c',method:'vault.code',reason:'resolved'}]],'an API key and another chat\'s request are not told');
 assert.deepEqual(out.signing.wire,['typed words',''].map(value=>({jsonrpc:'2.0',id:'srq-00000000000a',result:{value}})));
 assert.deepEqual(out.signing.answers,{a:{sent:true},b:{sent:true},c:'prompt',d:'answer',e:'answer'},'and no answer says what was given');
});

test('a command runs on the route\'s own chat, on a connection of its own that holds up no Stop, and answers what the Engine answered',()=>{
 const {answers,asked,order,log,ended}=out.command;
 const chat={session_id:'local-chat-of-alpha'};
 assert.deepEqual(asked,[['command.dispatch',{...chat,name:'slow',arg:''}],['command.dispatch',{...chat,name:'launch-report',arg:'for week 2\nin Arabic'}],
  ['command.dispatch',{...chat,name:'undo',arg:''}],['command.dispatch',{...chat,name:'long',arg:''}]],'the chat is the route\'s own, and nothing refused reaches the Engine');
 assert.deepEqual(answers.slow,{type:'exec',output:'slow'});
 assert.deepEqual(order,['stop','slow'],'a slow command does not hold up a Stop');
 assert.equal(answers.skill.message,'Dvořák'); assert.ok(answers.skill.timeout>10,'the Engine is given longer than a plain call');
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
