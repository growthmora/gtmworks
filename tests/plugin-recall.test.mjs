import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';

// ADR 0072: what an Agent recalls of past sessions is what the person in that chat may read. The plugin's own Python over a
// stand-in for the Engine's store and tool, and one for gtmworks's server; the pinned Engine's own are asked by
// docs/engine-probes/session-recall.
const profile=`ag-${'a'.repeat(32)}`, other=`ag-${'b'.repeat(32)}`;
const script=String.raw`
import contextlib, dataclasses, importlib.util, json, pathlib, sys, types
plugin = pathlib.Path(sys.argv[1]); home = pathlib.Path('/x/' + sys.argv[3])
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module
ROWS = {
  'mine': ('tui', 'Mine', None), 'now': ('tui', 'Now', None), 'theirs': ('tui', 'Theirs', None), 'team': ('cli', 'Bot Chat', None),
  'team-new': ('desktop', 'Bot Chat #2', None), 'app': ('desktop', 'App', None), 'shell': ('cli', 'Shell', None), 'routine': ('cron', None, None), 'run': ('api_server', None, None), 'child': ('subagent', None, 'now'),
  'branch': ('tui', 'Theirs, from mine', 'mine'), 'unknown': ('tui', 'Unknown', None), 'part': ('tui', None, None), 'tip': ('tui', 'Long', 'part'),
  'task': ('kanban', None, None), 'team-used': ('local', 'Bot Chat', None), 'shell-used': ('local', 'Shell', None), 'theirs-titled': ('local', 'Bot Chat', None),
}
class Row:
    def __init__(self, **values): self.__dict__.update(values)
# The Engine's handle, as far as its search tool reads it (persistence_assembly.open_persistence_reader).
class Store:
    def __init__(self, folder):
        self.path = str(folder); self.sessions = self.messages = self.lineage = self.search = self
    def tip(self, one): return 'tip' if one == 'part' else one
    def get(self, one):
        row = ROWS.get(one)
        return row and Row(session_id=one, source=row[0], title=row[1], parent_session_id=row[2])
    def read_transcript(self, one): return [{'content': one}]
    def read_around(self, one, at): return {'window': [one]}
    def read_anchored_view(self, one, at): return {'window': [one]}
    def message_storage_state(self, one): return Row(session_id=one)
    def resolve_by_title(self, title): return next((one for one, row in ROWS.items() if row[1] == title), None)
    def search_messages(self, query, limit, offset):
        return tuple(Row(session_id=one) for one in (['theirs'] * 2500 + list(ROWS))[offset:offset + limit])
    def list_recent_sessions(self, asked): return tuple(Row(session_id=one) for one in ROWS)[:asked.limit]
@contextlib.contextmanager
def reader(folder): yield Store(folder)
@dataclasses.dataclass(frozen=True)
class Browse:
    limit: int
    candidate_limit: int = None
    lineage_limit: int = None
def tried(read):
    try: return read()
    except LookupError: return 'unread'
def session_search(persistence, current_session_id=None, **asked):
    view = {'at': persistence._store.path, 'current': current_session_id, 'asked': asked}
    if asked.get('session_id'):
        one = asked['session_id']; messages = persistence.messages
        return json.dumps({**view, 'success': persistence.sessions.get(one) is not None, 'link': '@session:x/' + one, 'messages': tried(lambda: messages.read_transcript(one)),
          'around': [tried(lambda: messages.read_around(one, 1)), tried(lambda: messages.read_anchored_view(one, 1)), messages.message_storage_state(one) is not None]})
    if asked.get('query'):
        return json.dumps({**view, 'success': True, 'found': [row.session_id for row in persistence.search.search_messages('q', limit=50, offset=0)], 'titled': persistence.sessions.resolve_by_title(asked['query'])})
    return json.dumps({**view, 'success': True, 'listed': [row.session_id for row in persistence.sessions.list_recent_sessions(Browse(limit=20))]})
stub('hermes_cli', profiles=stub('hermes_cli.profiles', normalize_profile_name=lambda one: one.lower(), validate_profile_name=lambda one: None,
  profile_exists=lambda one: one.startswith('ag-'), get_profile_dir=lambda one: pathlib.Path('/x/' + one)))
stub('hermes_cli.config'); stub('utils')
stub('hermes_constants', get_hermes_home=lambda: home)
stub('persistence_assembly', open_persistence_reader=reader)
stub('tools', session_search_tool=stub('tools.session_search_tool', session_search=session_search))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec); sys.modules['gtmworks'] = module; spec.loader.exec_module(module)
ran = []
def native(args):
    ran.append(args)
    return json.dumps({'error': 'blocked'} if args.get('query') == 'refuse me' else {'success': True, 'results': []})
wrap = module.recall.wrapped(module._profile)
answers = [json.loads(wrap(tool_name=tool, args=args, next_call=native, session_id=chat)) for tool, chat, args in json.loads(sys.argv[2])]
print(json.dumps({'answers': answers, 'ran': ran}))
`;
/** @param {[string,string,any][]} calls @param {(asked:{sessions:string[],target:string})=>[number,any]} says */
async function recall(calls,says) {
 const asked=[];
 const server=createServer(async(request,response)=>{
  let body=''; for await(const piece of request) body+=piece;
  asked.push({path:request.url,key:request.headers.authorization,profile:request.headers['x-gtmworks-profile'],...JSON.parse(body)});
  const [status,answer]=says(JSON.parse(body));
  response.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(answer));
 }).listen(0,'127.0.0.1');
 await once(server,'listening');
 try {
  const child=spawn('python3',['-c',script,'lib/engine/gtmworks-plugin',JSON.stringify(calls),profile],{env:{...process.env,no_proxy:'*',API_SERVER_KEY:'the-key',GTMWORKS_APP_ADDRESS:`http://127.0.0.1:${/** @type {any} */(server.address()).port}`}});
  let out='',err=''; child.stdout.on('data',piece=>{ out+=piece; }); child.stderr.on('data',piece=>{ err+=piece; });
  const [code]=await once(child,'close');
  assert.equal(code,0,err);
  return {...JSON.parse(out),asked};
 } finally { server.close(); }
}
const person=()=>/** @type {[number,any]} */([200,{recall:{own:['mine','now','tip'],others:['theirs','branch','theirs-titled']}}]);
const nobody=()=>/** @type {[number,any]} */([200,{recall:{own:[],others:['mine','now','tip','theirs','branch','theirs-titled']}}]);
const tool='session_search';

test('a chat recalls what its person may read, what the Agent\'s people read together, and its own parts', async () => {
 const {answers,ran,asked}=await recall([[tool,'now',{}],[tool,'now',{query:'word',limit:3}],[tool,'now',{query:'Theirs'}],[tool,'now',{query:'Mine'}],
  ...['mine','now','team','team-new','routine','child','part','theirs','branch','shell','app','run','unknown'].map(one=>/** @type {[string,string,any]} */([tool,'now',{session_id:one}]))],person);
 const may=['mine','now','team','team-new','team-used','routine','task','child','part','tip'];
 assert.deepEqual([...answers[0].listed].sort(),[...may].sort());
 assert.deepEqual([...answers[1].found].sort(),[...may].sort(),'hits past thousands of another\'s are found');
 assert.deepEqual([answers[2].titled,answers[3].titled],[null,'mine']);
 assert.deepEqual(answers.slice(4).map(one=>one.success),[true,true,true,true,true,true,true,false,false,false,false,false,false]);
 for(const one of answers.slice(11)) assert.deepEqual([one.messages,one.around],['unread',['unread','unread',false]]);
 assert.deepEqual([asked[0].path,asked[0].key,asked[0].profile,asked[0].sessions,asked[0].target],['/api/agent-recall','Bearer the-key',profile,['now'],profile]);
 assert.deepEqual([answers[1].current,answers[1].asked],['now',{query:'word',limit:3}],'the tool is given what was asked');
 assert.deepEqual(ran[1],{query:'word',after:'9999-12-31'},'and run itself for a time that has not come');
});

test('a chat several people read recalls no private Conversation, whoever writes in it', async () => {
 const {answers}=await recall([[tool,'team',{}],[tool,'team',{session_id:'mine'}],[tool,'team',{session_id:'routine'}]],nobody);
 assert.deepEqual([...answers[0].listed].sort(),['routine','task','team','team-new','team-used']);
 assert.deepEqual([answers[1].success,answers[2].success],[false,true]);
});

test('a Routine and a Task find, read and scroll the Team chat as the Engine stores it once used, and no other session of that source', async () => {
 for(const chat of ['routine','task']) {
  const {answers}=await recall([[tool,chat,{query:'word'}],...['team-used','shell-used','theirs-titled'].map(one=>/** @type {[string,string,any]} */([tool,chat,{session_id:one,around_message_id:1}]))],nobody);
  assert.deepEqual([...answers[0].found].sort(),['routine','task','team','team-new','team-used']);
  assert.deepEqual([answers[1].success,answers[1].messages,answers[1].around],[true,[{content:'team-used'}],[{window:['team-used']},{window:['team-used']},true]]);
  for(const one of answers.slice(2)) assert.deepEqual([one.success,one.messages,one.around],[false,'unread',['unread','unread',false]]);
 }
});

test('another Agent\'s sessions are read by its link or its name when gtmworks says so, and named as its own', async () => {
 const link=`@session:${other}/mine`;
 const {answers,asked}=await recall([[tool,'now',{session_id:link}],[tool,'now',{session_id:'theirs',profile:other}],[tool,'child',{profile:'no-such'}]],person);
 assert.deepEqual([answers[0].success,answers[0].link,answers[0].at,answers[0].current],[true,link,`/x/${other}`,null]);
 assert.equal(answers[1].success,false);
 assert.equal(answers[2].success,false);
 assert.deepEqual(asked.map(one=>one.target),[other,other],'a profile that is not there is asked of nobody');
 const refused=await recall([[tool,'now',{session_id:link}]],()=>[200,{recall:null}]);
 assert.deepEqual(refused.answers[0],{success:false,error:'session_id not found: mine'});
});

test('an ask with no answer reads nothing, a call another check refused stays refused, and every other tool goes on as it was', async () => {
 for(const says of /** @type {(()=>[number,any])[]} */([()=>[503,{error:'unavailable'}],()=>[200,{}],()=>[200,{recall:{own:'x'}}]])) {
  const {answers}=await recall([[tool,'now',{}],[tool,'now',{session_id:'mine'}]],says);
  for(const one of answers) assert.deepEqual([one.success,Object.keys(one).sort()],[false,['error','success']]);
 }
 const {answers,ran,asked}=await recall([[tool,'now',{query:'refuse me'}],['web_search','now',{query:'x'}]],person);
 assert.deepEqual(answers,[{error:'blocked'},{success:true,results:[]}]);
 assert.deepEqual([ran[1],asked.length],[{query:'x'},0]);
});
