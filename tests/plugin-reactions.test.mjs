import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { reactions } from '../lib/message-reactions.mjs';
import { isSilence } from '../lib/silent-reply.mjs';

// An Agent's own reaction (#4567, reactions.py), over the plugin's own Python with the Engine's session and its reaction
// tool played by the test. docs/engine-probes/voice-and-reactions/ asks the same of the pinned Engine.
const out=(()=>{
 const ran=spawnSync('python3',['-c',String.raw`
import importlib.machinery, importlib.util, json, sys, types
package = importlib.machinery.ModuleSpec('gtmworks_plugin', None, is_package=True)
package.submodule_search_locations = ['lib/engine/gtmworks-plugin']
sys.modules['gtmworks_plugin'] = importlib.util.module_from_spec(package)
reactions = importlib.import_module('gtmworks_plugin.reactions')
class Store:
    def __init__(self, sessions): self.sessions, self.held, self.writes = sessions, {}, []
    def messages(self, session, limit=None, ancestors=True):
        return [{**row, 'display_metadata': {'reactions': [{'emoji': '👀', 'author': 'user'}, {'emoji': self.held[row['id']], 'author': 'agent'}]} if row['id'] in self.held else None} for row in self.sessions.get(session, [])[-limit:]]
def engine(db, fails=False):
    def react(emoji, message_row_id=None):
        db.writes.append([message_row_id, emoji])
        if fails: return json.dumps({'error': 'locked /opt/data'})
        # Hermes's own takes the same one off again.
        if not emoji or db.held.get(message_row_id) == emoji: db.held.pop(message_row_id, None)
        else: db.held[message_row_id] = emoji
        return json.dumps({'success': True})
    return types.SimpleNamespace(acquire=lambda: db, release=lambda db: None, react=react)
def user(row, content, kind=None): return {'id': row, 'role': 'user', 'content': content, 'display_kind': kind}
def agent(row, content): return {'id': row, 'role': 'assistant', 'content': content, 'display_kind': None}
own = [user(1, 'Write the plan'), agent(2, 'Done'), user(3, [{'type': 'text', 'text': 'Thanks'}]), user(4, 'The active model changed', 'model_switch'), user(5, '[kanban] Task t_1 done'), user(7, '✔ [default] @ag-1 Kanban t_1 done — Logo'), user(6, '[CONTEXT COMPACTION] x')]
team = [user(11, 'Message from Mona: hi', 'internal_notification'), user(12, '@file:x.pdf\n\nMessage from Nour: read this', 'internal_notification'),
        user(13, 'Message from 🤖 Reach (@ag-1): leads', 'internal_notification'), user(14, '[Cronjob "Weekly" output — x] y', 'internal_notification'), user(15, 'Message from Mona: hidden', 'hidden')]
end = reactions.SUMMARY_END
folded = {'folded': [user(31, 'Older'), user(32, '[CONTEXT COMPACTION] so far\n' + end + '\n\nThanks')],
          'folded team': [user(41, 'Message from Mona: older'), user(42, '[CONTEXT COMPACTION] so far\n' + end + '\n\nMessage from Mona: thanks')],
          'restated': [user(51, 'The request'), user(52, '[CONTEXT COMPACTION] so far\n' + end + '\n\n' + reactions.RESTATED + '\nThe request'), user(53, reactions.RESTATED + '\nThe request')]}
def play(platform, asks, session='s', fails=False):
    db = Store({'s': own if platform != 'cli' else team, 'routine': [user(21, '[Cronjob "Weekly" output — x] y')], **folded})
    answers = [json.loads(reactions.react(one, session_id=session, platform=platform, engine=engine(db, fails))) for one in asks]
    return {'answers': answers, 'held': db.held, 'writes': db.writes}
print(json.dumps({
 'emojis': reactions.EMOJIS, 'told': reactions.SCHEMA['description'],
 'own': play('tui', [{'emoji': '👍'}, {'emoji': '👍'}, {'emoji': '❤'}, {'emoji': '💡', 'messages_back': 1}]),
 'back': play('tui', [{'emoji': '👍'}, {'emoji': ''}, {'emoji': ''}]),
 'team': play('cli', [{'emoji': '✅'}, {'emoji': '👀', 'messages_back': 1}, {'emoji': '👀', 'messages_back': 2}]),
 'refused': play('tui', [{'emoji': '😂'}, {}, {'emoji': '👍', 'messages_back': 2}, {'emoji': '👍', 'messages_back': -1}, {'emoji': '👍', 'messages_back': True}, None]),
 'elsewhere': [play(one, [{'emoji': '👍'}]) for one in ('cron', 'api_server', 'kanban', 'subagent', '')] + [play('tui', [{'emoji': '👍'}], session='another'), play('cli', [{'emoji': '👍'}], session='routine')],
 'compacted': [play(platform, [{'emoji': '👍'}], session=name) for platform, name in (('tui', 'folded'), ('cli', 'folded team'), ('tui', 'restated'))],
 'fails': play('tui', [{'emoji': '👍'}], fails=True),
}))
`],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 return JSON.parse(ran.stdout);
})();

test('the plugin\'s six are the six the page draws',()=>assert.deepEqual(out.emojis,reactions.map(one=>one.emoji)));
// #4679: with no words asked for the chat draws the reaction alone (lib/silent-reply.mjs), so the model is told how to end the Turn.
test('the Agent is told to end its turn with NO_REPLY when the reaction is the whole answer, and never when something was asked',()=>{
 assert.match(out.told,/When the reaction is your whole answer.*end your turn with exactly NO_REPLY and nothing else.*Never when they asked you for something\./);
 assert.equal(isSilence(/exactly (\S+)/.exec(out.told)[1]),true,'what it is told to write is what the chats read');
});
test('a reaction goes on the person\'s newest message, one for each, and the same one asked for twice stays',()=>{
 assert.ok(out.own.answers.every(answer=>answer.success));
 assert.deepEqual(out.own.held,{3:'❤️',1:'💡'},'past what the Engine wrote in the person\'s place');
 assert.deepEqual(out.own.writes,[[3,'👍'],[3,'❤️'],[1,'💡']]);
});
test('it is taken back, and taking back what is not there writes nothing',()=>{
 assert.deepEqual([out.back.held,out.back.writes],[{},[[3,'👍'],[3,'']]]);
 assert.deepEqual(out.back.answers.map(answer=>answer.reaction),['👍',null,null]);
});
test('in a Team chat only a Member\'s message takes one: never another Agent\'s, a Routine\'s or a hidden row',()=>{
 assert.deepEqual(out.team.held,{12:'✅',11:'👀'});
 assert.equal(out.team.answers[2].success,false);
});
test('any other emoji, a message that is not there, another chat or a session with no person in it is refused, and nothing is written',()=>{
 for(const each of [out.refused,...out.elsewhere]) { assert.ok(each.answers.every(answer=>answer.success===false)); assert.deepEqual(each.writes,[]); }
});
test('after a compaction it is on the person\'s own message: the one the summary was folded into, never the request the Engine wrote again',()=>{
 assert.deepEqual(out.compacted.map(each=>each.held),[{32:'👍'},{42:'👍'},{51:'👍'}]);
});
test('a reaction the Engine did not keep is told in plain words',()=>{ const [{success,error}]=out.fails.answers; assert.equal(success,false); assert.doesNotMatch(error,/opt/); });
