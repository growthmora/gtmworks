import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupToolKeys, toolKeyGroups, toolKeyNames } from '../lib/tool-key-groups.mjs';

// #2518: Settings › Tools' keys is grouped by what the Agents can do, from each key's own "Used by" tools in the Engine's
// keys list (as the pinned release lists them, hermes_cli/config_defaults.py). The list is the Engine's; only the group
// a tool belongs to is gtmworks's.
const key=(name,tools,set=false)=>({name,description:'',url:null,tools,set,waiting:[],leftover:[]});
const engineKeys=[
 key('EXA_API_KEY',['web_search','web_extract'],true),key('PARALLEL_API_KEY',['web_search','web_extract']),key('BRAVE_SEARCH_API_KEY',['web_search']),
 key('BROWSERBASE_API_KEY',['browser_exec']),key('BROWSER_USE_API_KEY',['browser_exec']),
 key('FAL_KEY',['image_generate','video_generate'],true),key('KREA_API_KEY',['image_generate']),
 key('VOICE_TOOLS_OPENAI_KEY',['voice_transcription','openai_tts']),
 key('MISTRAL_API_KEY',[]),key('PORCUPINE_ACCESS_KEY',[]),key('GITHUB_TOKEN',[]),
 key('HONCHO_API_KEY',['honcho_context']),key('HINDSIGHT_API_KEY',['hindsight_recall']),key('SUPERMEMORY_API_KEY',['supermemory_search']),
 key('MEM0_API_KEY',['mem0_search']),key('RETAINDB_API_KEY',['retaindb_search']),key('BRV_API_KEY',['brv_query']),key('OPENVIKING_API_KEY',['viking_search']),
 key('SOMETHING_NEW_KEY',['a_tool_nobody_knows']),
];

test('every key the Engine lists is under exactly one group, by its tools, and one whose tools match no group is under Other', () => {
 const groups=groupToolKeys(engineKeys);
 const names=Object.fromEntries(groups.map(group=>[group.group,group.keys.map(one=>one.name)]));
 assert.deepEqual(names,{
  web:['EXA_API_KEY','PARALLEL_API_KEY','BRAVE_SEARCH_API_KEY'],
  browser:['BROWSERBASE_API_KEY','BROWSER_USE_API_KEY'],
  media:['FAL_KEY','KREA_API_KEY'],
  voice:['VOICE_TOOLS_OPENAI_KEY'],
  memory:['HONCHO_API_KEY','HINDSIGHT_API_KEY','SUPERMEMORY_API_KEY','MEM0_API_KEY','RETAINDB_API_KEY','BRV_API_KEY','OPENVIKING_API_KEY'],
  other:['MISTRAL_API_KEY','PORCUPINE_ACCESS_KEY','GITHUB_TOKEN','SOMETHING_NEW_KEY'],
 });
 const all=groups.flatMap(group=>group.keys.map(one=>one.name));
 assert.equal(all.length,engineKeys.length);
 assert.equal(new Set(all).size,engineKeys.length);
});

test('the groups come in the order of what the Agents can do, Other last, and a group with no key is left out', () => {
 assert.deepEqual(toolKeyGroups,['web','browser','media','voice','memory','other']);
 assert.deepEqual(groupToolKeys([key('FAL_KEY',['image_generate']),key('X_KEY',[]),key('EXA_API_KEY',['web_search'])]).map(group=>group.group),['web','media','other']);
 assert.deepEqual(groupToolKeys([]),[]);
});

test('each group counts how many of its keys are set', () => {
 const groups=groupToolKeys(engineKeys);
 const count=Object.fromEntries(groups.map(group=>[group.group,[group.set,group.keys.length]]));
 assert.deepEqual(count.web,[1,3]);
 assert.deepEqual(count.media,[1,2]);
 assert.deepEqual(count.browser,[0,2]);
});

test('a key whose tools span two groups is under the first of them in the groups order, once', () => {
 const groups=groupToolKeys([key('BOTH_KEY',['image_generate','web_extract'])]);
 assert.deepEqual(groups.map(group=>[group.group,group.keys.map(one=>one.name)]),[['web',['BOTH_KEY']]]);
});

// #4465: a key's row is named by its maker, read from the Engine's own sentence for the key, never by its variable.
test('a key is named by its maker, as the Engine\'s sentence for it opens', () => {
 const said=(name,description)=>({name,description});
 assert.deepEqual(Object.values(toolKeyNames([
  said('EXA_API_KEY','Exa API key for AI-native web search and contents'),
  said('BRAVE_SEARCH_API_KEY','Brave Search API subscription token (free tier: 2,000 queries/mo)'),
  said('PORCUPINE_ACCESS_KEY','Picovoice AccessKey for the wake word'),
  said('GITHUB_TOKEN','GitHub token for Skills Hub (higher API rate limits, skill publish)'),
 ])),['Exa','Brave Search','Picovoice','GitHub']);
});

test('a key whose sentence names no maker, or names one another key has, is named by its variable\'s own words', () => {
 assert.deepEqual(toolKeyNames([{name:'NEW_SEARCH_API_KEY',description:''},{name:'OTHER_THING_KEY',description:'For the thing that needs one'},{name:'PLAIN_API_KEY',description:'API key for images'},{name:'MINE_TOKEN',description:'Your Mine API key'},
  {name:'ACME_IMAGE_API_KEY',description:'Acme API key for images'},{name:'ACME_VOICE_API_KEY',description:'Acme API key for voices'}]),
  {NEW_SEARCH_API_KEY:'New Search',OTHER_THING_KEY:'Other Thing',PLAIN_API_KEY:'Plain',MINE_TOKEN:'Mine',ACME_IMAGE_API_KEY:'Acme Image',ACME_VOICE_API_KEY:'Acme Voice'});
});
