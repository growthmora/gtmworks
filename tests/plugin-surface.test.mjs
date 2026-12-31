import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { load } from 'js-yaml';
import { replyFileTags } from '../lib/media-tags.mjs';
import { ownReplyFile } from '../lib/reply-files.mjs';
import { parseReply } from '../lib/reply-markdown.mjs';
import { splitReply } from '../lib/reply-embeds.mjs';
import { repository, repositoryUrl } from '../lib/repository.mjs';
import { pageColours } from '../lib/agent-made-page.mjs';
import { pressMark, pressMost } from '../lib/page-press.mjs';
import { profileConfig } from '../lib/agent-toolsets.mjs';

// What an Agent is told of the place it is read in (surface.py), and the Engine's own profile that is no teammate (ADR
// 0082). Over the plugin's own Python; docs/engine-probes/chat-surface/ asks the same of the pinned Engine.
const plugin='lib/engine/gtmworks-plugin';
const python=(code,...args)=>{ const ran=spawnSync('python3',['-c',code,...args],{encoding:'utf8'}); assert.equal(ran.status,0,ran.stderr); return JSON.parse(ran.stdout); };
const head="import json, sys\nsys.path.insert(0, sys.argv[1])\nimport surface\n";
const profile=`ag-${'a'.repeat(32)}`;
const said=python(`${head}print(json.dumps({one: surface.text(one, sys.argv[2]) for one in ('tui','cli','kanban','cron','api_server','subagent','webhook','')}))`,plugin,profile);

test('the managed configuration replaces the Engine\'s words on a terminal with the plugin\'s own, on every platform a person is read on', () => {
 const {hint}=python(`${head}print(json.dumps({'hint': surface.HINT}))`,plugin);
 const hints=load(readFileSync('scripts/engine-managed.yml','utf8')).platform_hints;
 assert.deepEqual(hints,{tui:{replace:hint},cli:{replace:hint},desktop:{replace:hint},api_server:{replace:hint}},'a Routine\'s own words (cron) are true and stay');
 assert.match(hint,/"Where you are"/);
 for(const text of [said.tui,said.cli,said.api_server]) assert.match(text,/^## Where you are\n/,'the section those words send the Agent to');
});

test('a chat is told of files, pages and choices; a Card, a Routine and the Run API of what is true there; a sub-agent its folder', () => {
 assert.equal(said.tui,said.cli,'a private Conversation and a Team chat are drawn alike');
 for(const held of [/Markdown is drawn/,/MEDIA:\/work\//,/html, svg or mermaid/,/data-hermes-send=/,/clarify/,/gtmworks_voice_note/,/gtmworks_react/,/a path is never an answer/,new RegExp(`an issue in ${repository} with your github App`),new RegExp(`${repositoryUrl}/issues/new\\?title=`)]) assert.match(said.tui,held);
 assert.match(said.kanban,/artifacts of kanban_complete/);
 // #5772: an Agent asked for a check in a comment and named the files there by paths nobody could open.
 assert.match(said.kanban,/in a comment or the summary, write MEDIA: and its full path alone on a line, one line for each, from your own folder, \/work\/ag-a+\/, or the company's shared folder in \/work\./);
 assert.doesNotMatch(said.cron,/clarify/,'nobody is there to answer a Routine');
 assert.match(said.api_server,/no file is attached/);
 assert.deepEqual([said.webhook,said['']],['','']);
 // The Engine finds no folder of the work sandbox on its own disk, so a sub-agent got no "WORKSPACE PATH" of its own.
 assert.ok(said.subagent.startsWith(`WORKSPACE PATH:\n${profileConfig(profile).terminal.cwd}\n`),said.subagent);
 // Paid for on every turn, and read from the 8,000 characters all of a plugin's sections share.
 assert.ok(said.tui.length<2300,`${said.tui.length} characters`);
});

test('wherever a person reads, the Agent is told that the files they gave it to keep are in its own folder', () => {
 // #5473: a file added under Files on an Agent's page is put in that folder (library.py), which its terminal and file
 // tools start in; the path is named, as a Card's run starts in the Card's own workspace.
 const kept=`Files people gave you to keep are in your own folder, ${profileConfig(profile).terminal.cwd}/: look there before saying you do not have or know something.`;
 for(const place of ['tui','cli','kanban','cron','api_server']) assert.ok(said[place].includes(kept),place);
});

test('a chat is told to give a thing with a page of its own as a link each time it names it, and never to guess an address', () => {
 // #5479: a ticket named by its number alone; the screen cannot know which repository a bare number belongs to.
 for(const place of ['tui','cli']) {
  assert.match(said[place],/Whenever you name an issue, pull request, document, site or other page, make it a Markdown link, never a bare number\./);
  assert.match(said[place],/Look up an address you do not know with your tools, or say what it is in words: never guess one\./);
 }
 assert.doesNotMatch(said.api_server,/Markdown link/,'a comment is read as plain words');
});

test('what the Agent is told to write is what the chat reads: the file line and the named page', () => {
 const line=/MEDIA:\S+\.pdf/.exec(said.tui)?.[0]??'';
 const {paths}=replyFileTags(`Here it is.\n${line}`,[profile]);
 assert.deepEqual(paths,[`/work/${profile}/report.pdf`]);
 assert.deepEqual(ownReplyFile(paths[0],profile),{root:'work',folder:'',name:'report.pdf'});
 const mark=/html title="report\.html"/.exec(said.tui)?.[0];
 assert.ok(mark);
 const page=splitReply(parseReply(`\`\`\`${mark}\n<!doctype html><title>x</title>\n\`\`\``)).cards[0];
 assert.deepEqual([page?.kind,page?.kind==='artifact'&&page.type,page?.kind==='artifact'&&page.name],['artifact','page','report.html']);
});

test('what the Agent is told of a page is what the page gets: its colours, the mark of a button, how long its words may be and how a press reads', () => {
 assert.deepEqual([...said.tui.matchAll(/var\((--[a-z-]+)\)/g)].map(found=>found[1]).sort(),Object.keys(pageColours).sort());
 assert.match(said.tui,new RegExp(`${pressMost} characters at most`));
 assert.ok(pressMark('report.html').startsWith('[pressed on '));
});

test('a message to the Engine\'s own profile is refused by any of its names, and to any other profile is not', () => {
 const asked=['hermes','@hermes','Hermes',' default ','@Default',`${profile},hermes`,profile,'nova',`cs-${'1'.repeat(32)}`,'hermes-helper',''];
 const answers=python(`${head}print(json.dumps([surface.nobody({'target': one, 'message': 'm'}) for one in json.loads(sys.argv[2])] + [surface.nobody({'target': 'hermes', 'cancel': 'd1'}), surface.nobody(None)]))`,plugin,JSON.stringify(asked));
 assert.deepEqual(answers.map(Boolean),[true,true,true,true,true,true,false,false,false,false,false,false,false]);
 for(const answer of answers.slice(0,6)) assert.match(answer,/nothing was sent\. Ask one of the company's Agents/);
});

test('a person\'s message in a Team chat ends the count of messages Agents sent each other there, and nothing else does', () => {
 // The Engine's own count, as agent/bot_chain.py keeps it: by session, held under its lock.
 const left=python(String.raw`
import importlib.util, json, pathlib, sys, tempfile, threading, types
home = pathlib.Path(tempfile.mkdtemp())
chain = types.ModuleType('agent.bot_chain')
chain._LOCK, chain._CHAINS = threading.Lock(), {}
sys.modules.update({'agent': types.ModuleType('agent'), 'agent.bot_chain': chain})
sys.modules['agent'].bot_chain = chain
sys.modules['hermes_constants'] = types.SimpleNamespace(get_hermes_home=lambda: home, get_config_path=lambda: home / 'config.yaml')
plugin = pathlib.Path(sys.argv[1])
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
out = []
for said in json.loads(sys.argv[2]):
    chain._CHAINS.update({'chat': {'hops': 4}, 'other': {'hops': 4}})
    module._turn_started(session_id='chat', turn_id='t', platform='desktop', user_message=said)
    out.append(sorted(chain._CHAINS))
module._turn_started(session_id='new', turn_id='t', platform='desktop', user_message='Message from Mona: hi')
print(json.dumps(out))
`,plugin,JSON.stringify([
  'Message from Mona: ask Reach for the leads',
  '@file:/work/shared/a.pdf\n\nMessage from Žofie: ask Reach',
  [{type:'text',text:'Message from Mona: this picture'},{type:'image_url',image_url:{url:'data:'}}],
  'Message from 🤖 Reach (@ag-reach): 42 leads',
  '[IMPORTANT: Background process proc_1 completed normally (exit code 0).\nMessage from Mona: hi]',
  null,
 ]));
 assert.deepEqual(left,[['other'],['other'],['other'],['chat','other'],['chat','other'],['chat','other']]);
});

test('words changed since a profile last loaded them are read by its open chats once, and unchanged words ask nothing', () => {
 const folder=mkdtempSync(join(tmpdir(),'prompt-renew-'));
 const out=(()=>{ try { return python(String.raw`
import json, pathlib, sys, types
sys.path.insert(0, sys.argv[1])
import prompts
root = pathlib.Path(sys.argv[2])
asked = []
class Store:
    def __init__(self, home): self.home = home
    def refresh_prompts(self): asked.append(self.home.name[:2])
broken = {'on': False}
def acquire(home):
    if broken['on']: raise OSError('locked')
    return Store(home)
engine = types.SimpleNamespace(acquire=acquire, release=lambda db: None)
def home(name, held=True):
    made = root / name; made.mkdir()
    if held: (made / 'state.db').write_bytes(b'')
    return made
agent, fresh, space = home('ag-' + 'a' * 32), home('co-' + 'b' * 32, False), home('cs-' + 'c' * 32)
renew = lambda where, *texts: prompts.renew(str(where), texts, engine=engine)
out = {'first': renew(agent, 'one'), 'same': renew(agent, 'one'), 'changed': renew(agent, 'two')}
broken['on'] = True
out['failed'] = renew(agent, 'three')
broken['on'] = False
out['again'] = renew(agent, 'three')
out['fresh'], out['space'] = renew(fresh, 'one'), renew(space, 'one')
out['asked'], out['noted'] = asked, [(root / one / 'plugin-data').exists() for one in (fresh.name, space.name)]
print(json.dumps(out))
`,plugin,folder); } finally { rmSync(folder,{recursive:true,force:true}); } })();
 assert.deepEqual(out,{first:true,same:false,changed:true,failed:false,again:true,fresh:false,space:false,
  asked:['ag','ag','ag'],noted:[true,false]});
});
