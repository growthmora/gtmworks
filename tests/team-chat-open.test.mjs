import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fakeHermes } from './fake-hermes.mjs';
import { findBotChat, heldBotChat, openBotChat, readBotChat } from '../lib/engine/bot-chat.mjs';

// #4510: opening an Agent's Team chat, and each read of it, asked the Engine for every profile it has to learn one chat's
// id, and wrote the Agent's name to its profile again each time. The plugin answers for the one profile, with the chat's
// newest page, and the Engine's roster is asked only when the plugin cannot say.
const profile='ag-0123456789abcdef0123456789abcdef', session='team-1';
async function withEngine(work) {
 const fake=await fakeHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 try { await work(fake,{address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile}); } finally { await fake.close(); }
}
const withChat=fake=>{
 fake.settings.botChats.set(profile,{id:session,title:'Bot Chat'}); fake.settings.botMarks.set(profile,/** @type {any} */({'hermes-bots':{title:'Sara'}}));
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Good morning',timestamp:1},{role:'assistant',content:'Good morning to you',timestamp:2}]});
};
const calls=fake=>fake.settings.screenCalls.splice(0).map(call=>call.method);
const messageReads=fake=>{ const reads=fake.settings.pluginMessageReads??0; fake.settings.pluginMessageReads=0; return reads; };

test('a Team chat opened again is one read of its own profile, its newest page in it',async()=>{
 await withEngine(async(fake,connection)=>{
  withChat(fake);
  const opened=await openBotChat(connection,{name:'Sara',limit:50});
  assert.deepEqual([opened.state,opened.session,opened.created],['found',session,false]);
  assert.deepEqual(fake.settings.botChatReads,[profile]);
  assert.deepEqual(calls(fake),[],'the Engine is asked for no other profile, and the name it holds is not written again');
  messageReads(fake);
  const read=await readBotChat(connection,session,{limit:50,first:opened.state==='found'?opened.page:null});
  assert.equal(messageReads(fake),0,'the page that came with the chat is not read again');
  assert.deepEqual(read.messages?.map((/** @type {any} */ message)=>message.content),['Good morning','Good morning to you']);
  const plain=await readBotChat(connection,session,{limit:50});
  assert.deepEqual(read,plain,'and it is the page the messages route answers');
  // An older page is never taken from it.
  messageReads(fake); await readBotChat(connection,session,{offset:2,limit:50,first:opened.state==='found'?opened.page:null});
  assert.ok(messageReads(fake)>0);
  assert.deepEqual([(await findBotChat(connection)).session,await heldBotChat(connection)],[session,{state:'found',session}]);
  assert.deepEqual(calls(fake),[]);
 });
});

test('a renamed Agent\'s profile is given its name once, and a first chat is made as before',async()=>{
 await withEngine(async(fake,connection)=>{
  withChat(fake);
  assert.equal((await openBotChat(connection,{name:'Sara Two'})).state,'found');
  assert.deepEqual(calls(fake),['profiles.configure']);
  assert.equal((await openBotChat(connection,{name:'Sara Two'})).state,'found');
  assert.deepEqual(calls(fake),[]);
 });
 await withEngine(async(fake,connection)=>{
  assert.deepEqual(await heldBotChat(connection),{state:'missing'});
  calls(fake);
  const made=await openBotChat(connection,{name:'Sara',limit:50});
  assert.deepEqual([made.state,made.created],['found',true]);
  assert.deepEqual(calls(fake),['profiles.configure','profiles.list']);
  assert.equal((await openBotChat({...connection,profile:'ag-ffffffffffffffffffffffffffffffff'},{name:'Nobody'})).state,'missing');
 });
});

test('an Engine whose plugin does not answer it is asked as before',async()=>{
 await withEngine(async(fake,connection)=>{
  withChat(fake); fake.settings.botChatGone=true;
  const opened=await openBotChat(connection,{name:'Sara',limit:50});
  assert.deepEqual(opened,{state:'found',session,created:false});
  assert.deepEqual(calls(fake),['profiles.configure','profiles.list']);
  assert.equal((await readBotChat(connection,session,{limit:50,first:null})).messages?.length,2);
 });
});

// The plugin's own part, over its Python with a stand-in of the store and of the Engine's YAML.
test('the plugin names a profile\'s Bot Chat, and leaves one it cannot judge to the Engine\'s roster',()=>{
 const script=String.raw`
import importlib.util, json, pathlib, sys, tempfile, types
yaml = types.ModuleType('hermes_yaml'); yaml.YAMLError = type('YAMLError', (Exception,), {}); yaml.safe_load = json.loads
sys.modules['hermes_yaml'] = yaml
spec = importlib.util.spec_from_file_location('teamchat', sys.argv[1]); chat = importlib.util.module_from_spec(spec); spec.loader.exec_module(chat)
class Store:
    def __init__(self, row): self.row = row
    def titled(self, title): return self.row if title == 'Bot Chat' else None
rows = {'held': {'id': 's1', 'source': 'api_server'}, 'none': None, 'archived': {'id': 's1', 'archived': 1}, 'internal': {'id': 's1', 'source': 'Tool'}}
out = {name: chat.chat_in(Store(row), ('kanban', 'tool')) for name, row in rows.items()}
out['retired'] = [chat.chat_in(Store(rows[name]), ('kanban', 'tool'), archived=True) for name in ('archived', 'internal')]
home = pathlib.Path(tempfile.mkdtemp())
out['noFile'] = chat.name_in(home)
for name, text in {'named': json.dumps({'ui_meta': {'hermes-bots': {'title': 'Sara'}}}), 'unnamed': '{"ui_meta": null}', 'list': '[]', 'broken': '{', 'number': json.dumps({'ui_meta': {'hermes-bots': {'title': 7}}})}.items():
    (home / 'profile.yaml').write_text(text, encoding='utf-8'); out[name] = chat.name_in(home)
print(json.dumps(out))
`;
 const ran=spawnSync('python3',['-c',script,'lib/engine/gtmworks-plugin/teamchat.py'],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 assert.deepEqual(JSON.parse(ran.stdout),{held:'s1',none:null,archived:null,internal:null,retired:['s1',null],noFile:null,named:'Sara',unnamed:null,list:null,broken:null,number:null});
});
