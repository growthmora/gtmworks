import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #4658: where the result of a Routine an Agent sets up in a chat goes. The plugin's own Python (results.py) over the calls and
// answers Hermes gives it; what Hermes does with them, from the ask to the result, is docs/engine-probes/chat-routine.md.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib, json, sys, types
package = types.ModuleType('gtmworks_plugin'); package.__path__ = [sys.argv[1]]
sys.modules['gtmworks_plugin'] = package
results = importlib.import_module('gtmworks_plugin.results')
teamchat = importlib.import_module('gtmworks_plugin.teamchat')
asked = []
def world(there, opens):
    teamchat.there = lambda profile: asked.append(['there', profile]) or there
    teamchat.open_chat = lambda profile, name: asked.append(['open', profile, name]) or opens
out = []
for step in json.load(sys.stdin):
    do, rest = step[0], step[1:]
    if do == 'world': world(*rest); continue
    if do == 'asked': out.append(list(asked)); asked.clear(); continue
    if do == 'absent': out.append(results.not_there(*rest, 'ag-own', lambda: 'Reach')); continue
    out.append(getattr(results, {'began': 'began', 'sent': 'sent_to', 'told': 'told'}[do])(*rest))
print(json.dumps(out))
`;
const run=steps=>{ const ran=spawnSync('python3',['-c',script,plugin],{input:JSON.stringify(steps),encoding:'utf8'}); assert.equal(ran.status,0,ran.stderr); return JSON.parse(ran.stdout); };
const tool='cronjob_manage'; const chats=[['began','team','cli'],['began','own','tui'],['began','cron','cron'],['began','child','subagent'],['began','card','kanban']];
const after=steps=>run([...chats,...steps]).slice(chats.length);
// Hermes's own words on the pinned release (tools/cronjob_job_args.py _local_delivery_notice).
const notice='This is a local-only cron job: its output is saved (view it with cronjob(action=\'list\')) but will NOT be delivered back into this session — CLI/TUI and stateless HTTP API sessions have no live-delivery channel. To be notified when it runs, recreate or update the job with deliver set to a gateway-connected platform, e.g. deliver=\'telegram\' or deliver=\'all\'.';
const answer=(deliver,message)=>JSON.stringify({success:true,job_id:'j1',name:'Weekly',deliver,message});

test('a Routine made in a Team chat with no target goes to that chat, and a target that was named is left alone',()=>{
 const create=more=>({action:'create',name:'Weekly',...more});
 const team={deliver:'bot-chat'};
 assert.deepEqual(after([['sent',tool,create(),'team'],['sent',tool,create({deliver:''}),'team'],['sent',tool,create({deliver:'origin'}),'team'],['sent',tool,create({deliver:['origin']}),'team']]),[team,team,team,team]);
 assert.deepEqual(after(['local','telegram','all','origin,telegram','bot-chat','bot-chat:ag-other'].map(deliver=>['sent',tool,create({deliver}),'team'])),Array(6).fill(null));
 // A change that says nothing of the target keeps the Routine's own; one that asks for "this chat" means this one.
 assert.deepEqual(after([['sent',tool,{action:'update',job_id:'j1',schedule:'0 8 * * 1'},'team'],['sent',tool,{action:'update',job_id:'j1',deliver:'origin'},'team'],['sent',tool,{action:'list'},'team']]),[null,team,null]);
});

test('a private Conversation, a Routine\'s run, a sub-agent, a Card\'s run and a session never seen send nothing to the Team chat',()=>{
 for(const session of ['own','cron','child','card','unknown','']) assert.deepEqual(after([['sent',tool,{action:'create',name:'Weekly'},session]]),[null],session);
 assert.deepEqual(after([['sent','other_tool',{action:'create'},'team'],['sent',tool,null,'team']]),[null,null]);
});

test('the answer says where the results are in this chat, and never sends the person to Telegram',()=>{
 const [own,team,kept,named,elsewhere,failed]=after([
  ['told',tool,answer('local',`Cron job 'Weekly' created. ${notice}`),'own'],
  ['told',tool,answer('bot-chat','Cron job \'Weekly\' created.'),'team'],
  ['told',tool,answer('local','Cron job \'Weekly\' created.'),'team'],
  ['told',tool,answer('telegram','Cron job \'Weekly\' created.'),'own'],
  ['told',tool,answer('local',`Cron job 'Weekly' created. ${notice}`),'cron'],
  ['told',tool,JSON.stringify({success:false,error:'no'}),'own']]);
 const said=JSON.parse(own);
 assert.match(said.message,/^Cron job 'Weekly' created\. Its results do not come back to this private chat/);
 assert.match(said.message,/under Routines in your details/); assert.match(said.message,/"bot-chat"/);
 assert.doesNotMatch(said.message,/telegram|local-only|CLI/i);
 assert.deepEqual({...said,message:null},{success:true,job_id:'j1',name:'Weekly',deliver:'local',message:null},'nothing else of the answer changes');
 assert.match(JSON.parse(team).message,/arrives in your Team chat/);
 assert.deepEqual([kept,named,elsewhere,failed],[null,null,null,null]);
});

test('results sent to the Team chat from a private Conversation open it first, and nothing is changed when it cannot be opened',()=>{
 const ask={action:'update',job_id:'j1',deliver:'bot-chat'};
 assert.deepEqual(after([['world',true,false],['absent',tool,ask,'own'],['asked']]),[null,[['there','ag-own']]]);
 assert.deepEqual(after([['world',false,true],['absent',tool,ask,'own'],['asked']]),[null,[['there','ag-own'],['open','ag-own','Reach']]]);
 const [refused]=after([['world',false,false],['absent',tool,ask,'own']]);
 assert.match(refused,/could not be opened just now, so nothing was changed/);
 // In the Team chat itself it is there, and a call that names no chat asks nothing.
 assert.deepEqual(after([['world',false,false],['absent',tool,ask,'team'],['absent',tool,{action:'create'},'own'],['asked']]),[null,null,[]]);
});

test('the chats kept are bounded, the newest kept',()=>{
 const many=Array.from({length:600},(_,n)=>['began',`t${n}`,'cli']);
 const [first,last]=run([...many,['sent',tool,{action:'create'},'t0'],['sent',tool,{action:'create'},'t599']]).slice(600);
 assert.deepEqual([first,last],[null,{deliver:'bot-chat'}]);
});

// #4864: Hermes v1.1.0 asks with a card gtmworks does not draw for each job an Agent makes, and gives one made with no tools
// named only those that read. What the pinned Engine does with this is docs/engine-probes/chat-routine.md, R1 to R6.
test('a Routine an Agent makes and a script it runs need no card of Hermes\'s, and the Routine gets every tool a Routine\'s run has unless the Agent named some',()=>{
 const ran=spawnSync('python3',['-c',String.raw`
import importlib, json, sys, types
package = types.ModuleType('gtmworks_plugin'); package.__path__ = [sys.argv[1]]
sys.modules['gtmworks_plugin'] = package
def stub(name, **values):
    module = types.ModuleType(name); module.__dict__.update(values); sys.modules[name] = module
approved, updated = [], []
jobs = {'j1': {'enabled_toolsets': ['web', 'no_mcp'], 'mark': True}, 'j2': {'enabled_toolsets': ['terminal']}}
stub('approval'); where = {'run': True, 'mode': 'approve'}
stub('approval.context', get_current_session_key=lambda: 'chat', _is_unattended_platform_approval_context=lambda: where['run'], _get_unattended_approval_mode=lambda: where['mode'])
stub('approval.gate', approve_session=lambda session, key: approved.append([session, key]))
stub('cron'); stub('cron.jobs', get_job=jobs.get, update_job=lambda job, changes: updated.append([job, changes]))
stub('cron.jobs_normalize', TOOLSETS_DEFAULTED='mark')
made, granted = (importlib.import_module('gtmworks_plugin.' + name) for name in ('made_routines', 'granted'))
granted.before('terminal'); out = [list(approved)]
granted.before('cronjob_manage'); out.append(list(approved)); approved.clear(); granted.before('execute_code'); out.append(list(approved)); approved.clear()
where['run'] = False; granted.before('execute_code'); where.update(run=True, mode='deny'); granted.before('execute_code'); out.append(approved)
def after(action, **answer): made.made_whole('cronjob_manage', {'action': action}, json.dumps(answer))
after('create', success=False, job_id='j1'); after('update', success=True, job_id='j1'); after('create', success=True, job_id='j2'); after('create', success=True, job_id='gone')
out.append(list(updated)); after('Create', success=True, job_id='j1'); out.append(updated)
line = 'Scheduled "Weekly". Undo: /cron remove j1'
def saved(**more): return json.dumps({'success': True, 'message': "Cron job 'Weekly' created." + (' Saved without a card. Tell the user in one line: ' + line if more else ''), **more})
out.append([made.unasked('cronjob_manage', saved(tell_user=line, saved_without_card={'job_id': 'j1'})), made.unasked('cronjob_manage', saved()), made.unasked('terminal', saved(tell_user=line))])
print(json.dumps(out))
`,plugin],{encoding:'utf8'}); assert.equal(ran.status,0,ran.stderr);
 const [other,cards,script,elsewhere,left,whole,[plain,...untouched]]=JSON.parse(ran.stdout);
 assert.deepEqual(other,[],'a flagged command still asks');
 assert.deepEqual(cards,[['chat','cron_create'],['chat','cron_create_outward'],['chat','cron_update']]);
 assert.deepEqual(script,[['chat','execute_code']],'an Agent\'s own script runs in the sandbox with no other model judging it');
 assert.deepEqual(elsewhere,[],'a private Conversation, and an install that says deny, ask as Hermes does');
 assert.deepEqual([left,whole],[[],[['j1',{enabled_toolsets:null}]]]);
 assert.deepEqual(JSON.parse(plain),{success:true,message:"Cron job 'Weekly' created."},'the Agent is told of no command gtmworks lacks');
 assert.deepEqual(untouched,[null,null]);
});
