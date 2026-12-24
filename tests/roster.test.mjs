import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { engineServing } from './engine-records.mjs';
import { actOnProject, sidebarProjects } from '../lib/conversation-projects.mjs';
import { readAgentAbouts } from '../lib/agent-about.mjs';
import { forgetTurns } from '../lib/engine/turns.mjs';

// #4510: what each page's sidebar shows of the Agents, read from the Engine once for all of them: the projects, which were
// a call for each Agent, and the Abouts, which were the Engine's list of every profile with all it holds.
const company='1a000000-0000-0000-0000-000000000001';
const agents=['Mira','Noor','Sam'].map((name,at)=>({agent:`3a000000-0000-0000-0000-00000000004${at}`,name}));
const profileOf=(/** @type {string} */ agent)=>`ag-${agent.replaceAll('-','')}`;
const profiles=agents.map(one=>profileOf(one.agent));
const fake=await engineServing(company);
after(()=>{ forgetTurns(); return fake.close(); });
beforeEach(()=>{
 fake.settings.profiles.clear(); fake.settings.chat.projects.clear(); fake.settings.rosterGone=false;
 for(const {agent,name} of agents) {
  fake.settings.profiles.set(profileOf(agent),{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},description:`${name} writes.`});
  fake.settings.files.set(`/opt/data/work/${profileOf(agent)}`,[{name:'launch',isFolder:true}]);
  fake.settings.files.set(`/opt/data/work/${profileOf(agent)}/launch`,[]);
 }
});
/** A Member who sees every Agent. */
function member() {
 /** @type {any} */ const rows={eq:()=>rows,order:()=>rows,gt:()=>rows,limit:()=>rows,then:(/** @type {any} */ done)=>done({data:[],error:null})};
 /** @type {any} */ const held={eq:async()=>({data:agents.map(one=>({id:one.agent,profile:profileOf(one.agent)})),error:null})};
 return {from:(/** @type {string} */ table)=>({select:()=>table==='hermes_agents'?held:rows}),rpc:async(/** @type {string} */ name)=>({error:null,
  data:name==='conversation_can_write'?true:name==='company_app_agents'?agents.map(one=>({...one,profile:profileOf(one.agent)})):name==='company_engine_target'?[{profile:`co-${company.replaceAll('-','')}`,profiles}]:null})};
}
/** What the Engine was asked while `work` ran: the reads of many, each Agent's own calls, and its whole list of profiles. */
async function askedBy(work) {
 fake.settings.rosterReads.length=0; fake.settings.chat.projectsAsked.length=0; const before=fake.settings.managementRequests.length;
 const answer=await work();
 return {answer,together:fake.settings.rosterReads.map(read=>[read.what,read.profiles.length]),apart:fake.settings.chat.projectsAsked.map((/** @type {any} */ call)=>[call.method,call.profile]),
  lists:fake.settings.managementRequests.slice(before).filter((/** @type {any} */ one)=>one.path==='/api/profiles').length};
}

test('the sidebar\'s projects are one read of every Agent, and only an Agent with a project shown is asked for its sessions',async()=>{
 const none=await askedBy(()=>sidebarProjects(member(),{company,person:'p'}));
 assert.deepEqual([none.together,none.apart],[[['projects',3]],[]]);
 await actOnProject(member(),{company,agent:agents[1].agent,act:'make',folder:'launch'});
 const one=await askedBy(()=>sidebarProjects(member(),{company,person:'p'}));
 assert.deepEqual([one.together,one.apart],[[['projects',3]],[['projects.tree',profiles[1]]]]);
 fake.settings.rosterGone=true;
 const before=await askedBy(()=>sidebarProjects(member(),{company,person:'p'}));
 assert.equal(before.apart.filter((/** @type {string[]} */ [method])=>method==='projects.list').length,3,'a plugin from before it: each Agent is asked, as before');
 assert.deepEqual(before.answer,one.answer,'and the sidebar shows the same');
});

test('an Agent the read does not tell is asked by itself',async()=>{
 fake.settings.profiles.delete(profiles[2]);
 const read=await askedBy(()=>sidebarProjects(member(),{company,person:'p'}));
 assert.deepEqual(read.apart,[['projects.list',profiles[2]]]);
});

test('the Abouts are one read of the Company\'s own Agents, never the Engine\'s whole list',async()=>{
 const read=await askedBy(()=>readAgentAbouts(member(),{company}));
 assert.deepEqual([read.together,read.lists],[[['abouts',3]],0]);
 assert.deepEqual(read.answer,{state:'found',abouts:Object.fromEntries(agents.map(one=>[one.agent,`${one.name} writes.`]))});
 fake.settings.rosterGone=true;
 const before=await askedBy(()=>readAgentAbouts(member(),{company}));
 assert.deepEqual([before.lists,before.answer],[1,read.answer]);
});

// The plugin's own part, over its Python with stand-ins of the two modules of the Engine it asks.
test('the plugin tells each profile the Engine has, makes no store, and leaves out one it cannot read',()=>{
 const script=String.raw`
import contextlib, importlib.util, json, pathlib, sqlite3, sys, tempfile, types
root = pathlib.Path(tempfile.mkdtemp()); opened = []
for name in ('ag-a', 'ag-b', 'ag-broken'): (root / name).mkdir()
(root / 'ag-b' / 'projects.db').write_text('one'); (root / 'ag-broken' / 'projects.db').write_text('broken')
profiles = types.ModuleType('hermes_cli.profiles')
profiles.get_profile_dir = lambda name: root / name
profiles.profile_exists = lambda name: (root / name).is_dir()
profiles.read_profile_meta = lambda home: {'description': 'About ' + home.name, 'display_name': 'x'}
db = types.ModuleType('hermes_cli.projects_db')
@contextlib.contextmanager
def connect_closing(path):
    opened.append(path.parent.name)
    if path.read_text() == 'broken': raise sqlite3.DatabaseError('malformed')
    yield 'conn'
db.connect_closing = connect_closing
db.list_projects = lambda conn, include_archived: [types.SimpleNamespace(to_dict=lambda: {'id': 'p_1', 'archived': include_archived})]
db.get_active_id = lambda conn: 'p_1'
cli = types.ModuleType('hermes_cli'); cli.profiles = profiles; cli.projects_db = db
sys.modules.update({'hermes_cli': cli, 'hermes_cli.profiles': profiles, 'hermes_cli.projects_db': db})
spec = importlib.util.spec_from_file_location('roster', sys.argv[1]); roster = importlib.util.module_from_spec(spec); spec.loader.exec_module(roster)
asked = ['ag-a', 'ag-b', 'ag-b', 'ag-broken', 'ag-gone']
told = {'abouts': roster.abouts(asked), 'projects': roster.projects(asked), 'made': (root / 'ag-a' / 'projects.db').exists()}
def reads():
    opened.clear(); again = roster.projects(['ag-b']); return [len(opened), again['ag-b']['active_id']]
told['again'] = reads()
db.get_active_id = lambda conn: 'p_2'
(root / 'ag-b' / 'projects.db-wal').write_text('w'); told['logged'] = reads()
(root / 'ag-b' / 'projects.db').write_text('changed'); told['written'] = reads()
(root / 'ag-b' / 'projects.db').unlink(); told['removed'] = reads()
print(json.dumps(told))
`;
 const ran=spawnSync('python3',['-c',script,'lib/engine/gtmworks-plugin/roster.py'],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 assert.deepEqual(JSON.parse(ran.stdout),{abouts:{'ag-a':'About ag-a','ag-b':'About ag-b','ag-broken':'About ag-broken'},
  projects:{'ag-a':{projects:[],active_id:null},'ag-b':{projects:[{id:'p_1',archived:true}],active_id:'p_1'}},made:false,
  // The store is opened again only after one of its files changed; one that is gone holds nothing.
  again:[0,'p_1'],logged:[1,'p_2'],written:[1,'p_2'],removed:[0,null]});
});
