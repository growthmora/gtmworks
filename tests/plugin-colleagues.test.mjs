import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// #4787: a Card made for an Agent by the name people call it goes to that Agent, over the plugin's own hook with stand-ins for
// the Engine's list of profiles. docs/engine-probes/ask-a-colleague.md asks the same of the pinned Engine.
const [main,writer,twin,other,space]=['co-'+'c'.repeat(32),'ag-'+'a'.repeat(32),'ag-'+'b'.repeat(32),'ag-'+'d'.repeat(32),'cs-'+'e'.repeat(32)];
const script=String.raw`
import importlib.util, json, pathlib, sys, types
plugin, team, calls = pathlib.Path('lib/engine/gtmworks-plugin'), json.loads(sys.argv[1]), json.loads(sys.argv[2])
def stub(name, **values):
    module = types.ModuleType(name); module.__dict__.update(values); sys.modules[name] = module; return module
def listed():
    if team is None: raise RuntimeError('/opt/data')
    return [types.SimpleNamespace(name=name, display_name=shown) for name, shown in team]
stub('hermes_cli', profiles=stub('hermes_cli.profiles', list_profiles=listed))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec); sys.modules['gtmworks'] = module; spec.loader.exec_module(module)
print(json.dumps([module._pre_tool_call(tool_name='kanban_create', args=args, session_id='s') for args in calls]))
`;
const team=[['default',''],[main,''],[writer,'كاتب المحتوى'],[twin,'Data  Analyst'],[other,'data analyst'],[space,'Shared']];
const asks=(calls,who=team)=>{ const ran=spawnSync('python3',['-c',script,JSON.stringify(who),JSON.stringify(calls)],{encoding:'utf8'}); assert.equal(ran.status,0,ran.stderr); return JSON.parse(ran.stdout); };
const card=assignee=>({title:'A logo',assignee});

test('a Card for an Agent called by its name, in any script or case, goes to that Agent\'s profile, and one for a profile goes as it is',()=>{
 assert.deepEqual(asks([card('كاتب المحتوى'),card(' @كاتب  المحتوى '),card('lead'),card('@'+writer),card(writer.toUpperCase())]),
  [writer,writer,main,writer,writer].map(assignee=>({action:'modify',args:{assignee}})));
 assert.deepEqual(asks([card(writer),card(main),{title:'No one'},card(''),card(7),null]),[null,null,null,null,null,null]);
});

test('a Card for the profile of an Agent that shows no name yet goes to it, and the names there are leave it out (#4947)',()=>{
 const unnamed='ag-'+'f'.repeat(32), who=[...team,[unnamed,'']];
 assert.deepEqual(asks([card(unnamed),card('@'+unnamed.toUpperCase())],who),[null,{action:'modify',args:{assignee:unnamed}}]);
 const [refused]=asks([card('Designer')],who);
 assert.equal(refused.action,'block'); assert.ok(refused.message.includes('as its assignee: Data Analyst; Lead; data analyst; كاتب المحتوى.'),refused.message);
});

test('a name no Agent has, the Engine\'s own and the shared space\'s included, makes no Card and answers the names there are; one two have asks which',()=>{
 for(const answer of asks([card('Designer'),card('default'),card('@hermes'),card(space)])) {
  assert.equal(answer.action,'block'); assert.match(answer.message,/The Card was not made: no Agent here is called/); assert.match(answer.message,/Data Analyst; Lead; data analyst; كاتب المحتوى/); assert.doesNotMatch(answer.message.split('its assignee: ')[1]??answer.message.split('as its assignee')[1],/ag-|co-|cs-|Shared/);
 }
 const [two]=asks([card('Data Analyst')]);
 assert.match(two.message,/more than one Agent is called Data Analyst/); assert.ok(two.message.includes(`Data Analyst (${twin})`)&&two.message.includes(`data analyst (${other})`)&&!two.message.includes('Lead'));
 assert.match(asks([card('Designer')],[['default','']])[0].message,/there is none yet/);
});

test('a team that cannot be read stops no Card',()=>assert.deepEqual(asks([card('Designer')],null),[null]));
