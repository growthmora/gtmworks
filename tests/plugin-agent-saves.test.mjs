import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

// #1568 (ADR 0046): every save an Agent makes by itself, a Skill it learned, improved or removed and a note it saved to its
// memory, is kept by gtmworks's plugin as an act on that Agent's own profile, which gtmworks writes into the Activity log
// under the Agent's name (lib/agent-acts.mjs). The plugin's post_tool_call hook reads Hermes's own skill_manage and memory
// calls, with the answers the pinned Engine gives them (tools/skill_manager_tool.py, tools/skill_manager_batch.py,
// tools/memory_tool.py): a call that failed, or a write staged for approval, saved nothing and keeps no act. The plugin's
// Python runs on a real profile folder with stand-ins for the Engine's own modules and a real act store.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sqlite3, sys, types

plugin = pathlib.Path(sys.argv[1])
home = pathlib.Path(sys.argv[2]) / ('ag-' + 'a' * 32)
home.mkdir()
(home / 'config.yaml').write_text('{}', encoding='utf-8')

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module

stub('hermes_cli', profiles=stub('hermes_cli.profiles'))
stub('hermes_cli.config', read_user_config_raw=lambda path: {})
stub('hermes_constants', get_hermes_home=lambda: home)
stub('utils')
storage = stub('plugins.plugin_storage', plugin_db=lambda name: sqlite3.connect(str(home / 'data.db')))
stub('plugins', plugin_storage=storage)

spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)

for tool, args, result in json.loads(sys.argv[3]):
    module._post_tool_call(tool_name=tool, args=args, result=result if isinstance(result, str) else json.dumps(result),
                           session_id='gtmworks-s1', status='ok')
print(json.dumps([{key: act[key] for key in ('tool', 'session', 'person', 'agent_profile', 'setting', 'old', 'new')}
                  for act in reversed(module.acts.listed())]))
`;
const profile=`ag-${'a'.repeat(32)}`;
/** Each call through the hook, and the acts the profile's store keeps after them, oldest first. */
const hooked=calls=>{
 const folder=mkdtempSync(join(tmpdir(),'plugin-saves-'));
 try {
  const ran=spawnSync('python3',['-c',script,plugin,folder,JSON.stringify(calls)],{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr||ran.stdout);
  return JSON.parse(ran.stdout);
 } finally { rmSync(folder,{recursive:true,force:true}); }
};
const act=(tool,setting,verb)=>({tool,session:'gtmworks-s1',person:'',agent_profile:profile,setting,old:null,new:verb});

test('a Skill the Agent made, improved or removed by itself is kept as one act each, naming the Skill', () => {
 const acts=hooked([
  // The advertised shape, an operations array: the batch's answer lists each op it applied.
  ['skill_manage',{operations:[{action:'create',name:'faq-tuesday',content:'---\nname: faq-tuesday\n---\n'}]},
   {success:true,operations_applied:1,results:[{name:'faq-tuesday',action:'create',file_path:null,success:true}]}],
  ['skill_manage',{operations:[{action:'patch',name:'social-post-copy',old_string:'a',new_string:'b'}]},
   {success:true,operations_applied:1,results:[{name:'social-post-copy',action:'patch',file_path:null,success:true}]}],
  // Several ops on one Skill in one call are one save of it; a Skill made in the call reads as learned.
  ['skill_manage',{operations:[{action:'create',name:'brief-format',content:'x'},{action:'write_file',name:'brief-format',file_path:'references/a.md',file_content:'y'}]},
   {success:true,operations_applied:2,results:[{name:'brief-format',action:'create',file_path:null,success:true},
    {name:'brief-format',action:'write_file',file_path:'references/a.md',success:true}]}],
  // The older flat shape, and a supporting file removed: an improvement.
  ['skill_manage',{action:'edit',name:'gtmworks-agents-and-routines',content:'x'},{success:true,message:"Skill 'gtmworks-agents-and-routines' updated (full rewrite)."}],
  ['skill_manage',{operations:[{action:'remove_file',name:'brief-format',file_path:'references/a.md'}]},
   {success:true,operations_applied:1,results:[{name:'brief-format',action:'remove_file',file_path:'references/a.md',success:true}]}],
  // A delete is the sole op of its call, and answers as a single op does; a Skill named with its category is its name.
  ['skill_manage',{operations:[{action:'delete',name:'marketing/old-hashtags'}]},{success:true,message:"Skill 'marketing/old-hashtags' deleted."}],
 ]);
 assert.deepEqual(acts,[
  act('skill_manage','faq-tuesday','learned'),
  act('skill_manage','social-post-copy','improved'),
  act('skill_manage','brief-format','learned'),
  act('skill_manage','gtmworks-agents-and-routines','improved'),
  act('skill_manage','brief-format','improved'),
  act('skill_manage','old-hashtags','removed'),
 ]);
});

test('a note saved to its memory is kept as one act naming the store, and never the note', () => {
 const note='The client prefers posts on Tuesdays';
 const acts=hooked([
  ['memory',{action:'add',target:'memory',content:note},{success:true,message:'Entry added.'}],
  ['memory',{action:'patch',target:'user',old_text:'Tues',content:note},{success:true,message:'Entry patched.'}],
  ['memory',{action:'remove',old_text:'Tues'},{success:true,message:'Entry removed.'}],
  ['memory',{operations:[{action:'add',content:note},{action:'add',content:'two'}],target:'memory'},{success:true,message:'2 operations applied.'}],
 ]);
 assert.deepEqual(acts,[act('memory','memory','saved'),act('memory','user','saved'),act('memory','memory','saved'),act('memory','memory','saved')]);
 assert.doesNotMatch(JSON.stringify(acts),/Tuesdays|Tues/);
});

test('a call that failed, was refused or was staged for approval keeps no act', () => {
 const acts=hooked([
  // The patch that did not match (the first two calls of the reported turn).
  ['skill_manage',{operations:[{action:'patch',name:'gtmworks-agents-and-routines',old_string:'x',new_string:'y'}]},
   {success:false,error:"operations[0] (patch on 'gtmworks-agents-and-routines') failed: old_string not found — batch aborted, all touched skills rolled back.",failed_index:0}],
  ['skill_manage',{operations:[{action:'create',name:'draft',content:'x'}]},{success:true,staged:true,pending_id:'p1',message:'Staged for approval.'}],
  ['memory',{action:'add',content:'x'},{success:true,staged:true,pending_id:'p2'}],
  ['memory',{action:'add',content:'x'},{success:false,error:'Memory is full.'}],
  ['skill_manage',{operations:[{action:'create',name:'x',content:'x'}]},'not json'],
  ['skill_manage',{operations:[{action:'create',name:'../escape',content:'x'}]},{success:true,results:[{name:'../escape',action:'create',success:true}]}],
  // Another tool passes as before.
  ['terminal',{command:'ls'},{success:true}],
 ]);
 assert.deepEqual(acts,[]);
});
