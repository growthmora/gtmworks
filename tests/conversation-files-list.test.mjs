import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';

// #4482: the Files tab lists every file of a Conversation, however long it is. gtmworks's plugin reads the whole session and
// answers only the rows the list is drawn from (session_reads.py files); the list drawn from them is the one the session's
// every message draws, so the two are drawn here by the same code and compared, over the plugin's own Python.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
const handle=new URL('lib/engine/handle.mjs',root).href;
const handed=`data:text/javascript,${encodeURIComponent(`export * from ${JSON.stringify(handle)}; export const agentEngine=(...args)=>globalThis.filesEngine(...args);`)}`;
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 if(specifier==='../engine/handle.mjs'&&context.parentURL?.endsWith('/lib/conversation-messages/files.ts')) return {url:handed,shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {conversationFiles}=await import('../lib/conversation-messages.ts');
const {readSessionFiles}=await import('../lib/engine/sessions.mjs');

const profile='ag-files', company=randomUUID(), person=randomUUID(), work=`/work/${profile}`;
const plugin=fileURLToPath(new URL('lib/engine/gtmworks-plugin',root));
// The plugin's read of each session's rows, whole and past the newest `skip` told, with the Engine's store played by the rows.
const script=String.raw`
import contextlib, importlib.util, json, pathlib, sys
spec = importlib.util.spec_from_file_location('session_reads', pathlib.Path(sys.argv[1]) / 'session_reads.py')
reads = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reads)
reads.tip = lambda conn, sid, *walk: sid
class Store:
    def __init__(self, rows, lineage): self.rows, self.lineage, self.asked = rows, lineage, []
    def get_session(self, sid): return None if sid == 'nobody' else {'id': sid}
    @contextlib.contextmanager
    def _read_ctx(self): yield None
    def _resume_lineage_ids(self, sid): return [sid] * self.lineage
    def get_messages(self, sid, limit, offset, latest, include_compacted, include_ancestors):
        assert latest and include_compacted and include_ancestors
        self.asked.append([limit, offset])
        end = max(0, len(self.rows) - offset)
        return self.rows[0 if limit is None else max(0, end - limit):end]
out = []
for rows in json.load(sys.stdin):
    db = Store(rows, 1); told = []; answers = 0; more = True
    while more:
        landed, part, more = reads.files(db, 's', skip=len(told), show=lambda page: [dict(each, shown=True) for each in page], sql=(None, None, 1)); told = part + told; answers += 1
    whole = Store(rows, 2)
    out.append({'rows': told, 'answers': answers, 'asked': db.asked, 'same': reads.files(whole, 's', sql=(None, None, 1))[1] == reads.files(db, 's', sql=(None, None, 1))[1], 'once': whole.asked})
refused = []
for sid, skip in (('a b', 0), ('s', -1), ('s', True)):
    try:
        reads.files(Store([], 1), sid, skip=skip, sql=(None, None, 1)); refused.append('accepted')
    except ValueError:
        refused.append('ValueError')
print(json.dumps({'sessions': out, 'missing': reads.files(Store([], 1), 'nobody', sql=(None, None, 1)), 'refused': refused}))
`;
function told(sessions) {
 const run=spawnSync('python3',['-c',script,plugin],{encoding:'utf8',input:JSON.stringify(sessions),maxBuffer:64*1024*1024});
 assert.equal(run.status,0,run.stderr);
 return JSON.parse(run.stdout);
}

// Rows as the Engine's messages route answers them, each with its own id, uid and time.
let row=0;
const at=(role,content,more={})=>({id:++row,message_uid:`u-${row}`,timestamp:1700000000+row,role,content,...more});
const says=(text,more)=>at('user',text,more);
const replies=(text,more)=>at('assistant',text,{finish_reason:'stop',reasoning:'A long thought. '.repeat(200),...more});
let calls=0;
const works=(text,tool='terminal',args={command:'make it '.repeat(500)},result={output:'made '.repeat(2000)})=>{
 const id=`call-${++calls}`;
 return [at('assistant',text,{finish_reason:'tool_calls',tool_calls:[{id,type:'function',function:{name:tool,arguments:JSON.stringify(args)}}]}),
  ...(result?[at('tool',JSON.stringify(result),{tool_call_id:id,tool_name:tool})]:[])];
};
const tag=name=>`MEDIA:${work}/${name}`;
const image=name=>`/opt/data/profiles/${profile}/images/upload_20261223_101010_${name}.png`;
const question={questions:[{question:'Which one?',choices:['A','B']}]};
/** @type {Record<string,{rows:()=>any[],names:string[]}>} */
const turns={
 'a reply\'s tag':{rows:()=>[says('Make the plan'),...works('Let me see'),replies(`Here it is.\n${tag('plan.pdf')}`)],names:['plan.pdf']},
 'a bare path, and a name alone beside it':{rows:()=>[says('And the sheets'),replies(`They are ready:\n${work}/out/one.csv\n- two.csv\n- three.csv`)],names:['one.csv','two.csv']},
 'a file named beside a step, not in the reply':{rows:()=>[says('Draft it'),...works(`Writing ${tag('interim.md')}`),replies('Done.')],names:['interim.md']},
 'the words a stopped Turn left':{rows:()=>[says('Go on'),...works(`So far: ${tag('partial.md')}`),at('assistant','',{display_kind:'hidden',display_metadata:{interrupted:true}})],names:['partial.md']},
 'a stopped Turn whose last words name none':{rows:()=>[says('Go on'),...works(`So far: ${tag('early.md')}`),...works('Now the second part'),at('assistant','',{display_kind:'hidden',display_metadata:{interrupted:true}})],names:[]},
 'a Turn cut before it replied':{rows:()=>[says('Once more'),...works(`Saved ${tag('cut.md')}`),...works('')],names:['cut.md']},
 'the words above an answered question':{rows:()=>[says('Pick for me'),...works(`Two drafts: ${tag('drafts.pdf')}`,'clarify',question,{responses:[{status:'answered',user_response:'A'}]}),replies('A it is.')],names:['drafts.pdf']},
 'the words above a Permission request':{rows:()=>[says('Publish it'),...works(`This one: ${tag('post.png')}`,'terminal',{command:'publish'},{output:'x'.repeat(3000),approval:'Command required approval (publish) and was approved by the user.'}),replies('Published.')],names:['post.png']},
 'a Turn steered':{rows:()=>[says('Write it'),...works(`First ${tag('before-steer.md')}`),says('Shorter please',{display_kind:'steer'}),replies(tag('after-steer.md'))],names:['after-steer.md']},
 'a model switched in the middle of a Turn':{rows:()=>[says('Write more'),...works(`Now ${tag('before-switch.md')}`),says('[System: The active model for this chat has changed to another.]',{display_kind:'model_switch'}),replies('All done, nothing to attach.')],names:['before-switch.md']},
 'a Kanban wake that failed':{rows:()=>[says('[kanban] Task t_1 completed.\nTitle: x\nAssignee: @a\nBoard: b\n\nLook'),...works(`Found ${tag('wake.md')}`),at('assistant','Your request was not processed.',{display_kind:'failed_turn'})],names:['wake.md']},
 'a rate limit after some work':{rows:()=>[says('Again'),...works(`Kept ${tag('limited.md')}`),at('assistant','Your request was not processed.',{display_kind:'failed_turn',display_metadata:{error:'x',error_surface:{code:'rate_limit',resets_at:1800000000}}})],names:['limited.md']},
 'a person\'s images':{rows:()=>[says(`Look at these\n@image:${image('aaaaaaaa')}\n@image:${image('bbbbbbbb')}`),replies('Lovely.')],names:['image','image']},
 'a compaction':{rows:()=>[says('',{compacted:1}),at('assistant','',{compacted:1}),says(`[CONTEXT COMPACTION] ${tag('in-the-summary.md')} ${'x'.repeat(5000)}`),replies(tag('after-compaction.md'))],names:['after-compaction.md']},
 // The Engine folded its summary into a message it carried (#4624): the message's own files are listed, the summary's are not.
 'a message carried with a compaction\'s summary':{rows:()=>[
  says(`[CONTEXT COMPACTION — REFERENCE ONLY] ${tag('summed-up.md')}\n\n--- END OF CONTEXT SUMMARY — respond to the message below, not the summary above ---\n\nAnd this\n@image:${image('cccccccc')}`,{display_content:`And this\n@image:${image('cccccccc')}`}),
  replies(`[PRIOR CONTEXT — for reference only; not a new message]\n${tag('carried.md')}\n\n[END OF PRIOR CONTEXT — COMPACTION SUMMARY BELOW]\n\n[CONTEXT COMPACTION — REFERENCE ONLY] ${tag('summed-up.md')}`,{display_content:tag('carried.md')})],names:['carried.md','image']},
 'another Agent\'s folder':{rows:()=>[says('Whose is it?'),replies('It is in /work/ag-other/its.pdf, not mine.')],names:[]},
};
// The Conversation's Files list, drawn from the rows `read` answers; the Agent's folders hold every file but three.csv.
async function listed(read) {
 globalThis.filesEngine=async()=>({state:'found',agent:{profile},engine:{profile,
  sessions:{files:read,record:async()=>({state:'found',source:'tui',startedAt:1})},
  files:{list:async()=>({state:'found',entries:['plan.pdf','one.csv','two.csv','old.pdf'].map(name=>({name,isFolder:false,size:7}))}),sandbox:async()=>({state:'running'})}}});
 const found={agent_id:randomUUID(),agent_name:'Lead',hermes_session_id:'s-files',person_id:person};
 const chain={select:()=>chain,eq:()=>chain,maybeSingle:async()=>({data:found,error:null})};
 const answer=await conversationFiles(/** @type {any} */({from:()=>chain}),{company,person,conversation:randomUUID()});
 assert.equal(answer.state,'found'); return answer.files;
}
const nameOf=each=>each.author==='person'?'image':each.name;

test('the rows the plugin tells draw the same files as the session\'s every message, whatever way each Turn ended',async()=>{
 const each=Object.values(turns).map(turn=>turn.rows()); const whole=each.flat();
 const {sessions,missing,refused}=told([...each,whole]);
 for(const [index,[name,{names}]] of Object.entries(turns).entries()) {
  const all=await listed(async()=>({state:'found',messages:each[index]}));
  assert.deepEqual(all.map(nameOf).sort(),[...names].sort(),name);
  assert.deepEqual(await listed(async()=>({state:'found',messages:sessions[index].rows})),all,name);
 }
 const all=await listed(async()=>({state:'found',messages:whole})); const lean=sessions.at(-1);
 assert.deepEqual(await listed(async()=>({state:'found',messages:lean.rows})),all);
 assert.equal(all.length,Object.values(turns).flatMap(turn=>turn.names).length);
 // What the list does not need stays on the Engine: what the tools were given, what the model thought, and what a call
 // beside no file answered.
 assert.ok(JSON.stringify(lean.rows).length<JSON.stringify(whole).length/2,`${JSON.stringify(lean.rows).length} of ${JSON.stringify(whole).length}`);
 assert.equal(lean.rows.some(each=>each.role==='tool'&&each.tool_call_id==='call-1'),false);
 assert.equal(lean.same,true); assert.deepEqual(lean.once,[[null,0]],'a compressed session is read once, whole');
 assert.equal(missing,null); assert.deepEqual(refused,['ValueError','ValueError','ValueError']);
});

test('the plugin reads a long session 500 messages at a time, a call\'s answer on the next page included, and tells it in parts no answer outgrows',()=>{
 const asked=turns['the words above a Permission request'].rows();
 // The call is the last message of an older page and its answer the first of the newer one.
 const [long]=told([[...asked,...Array.from({length:997},(_,n)=>n%2?replies(`Reply ${n}`):says(`Message ${n}`))]]).sessions;
 assert.deepEqual(long.asked.slice(0,3),[[500,0],[500,500],[500,1000]]);
 assert.equal(long.rows.find(each=>each.role==='tool').content,asked[2].content);
 assert.ok(long.rows.every(each=>!('shown' in each)&&!('reasoning' in each)));
 const heavy=Array.from({length:60},(_,n)=>[says(`Page ${n}`),replies(`${tag(`p${n}.html`)}\n${'words '.repeat(17000)}`)]).flat();
 const [parts]=told([heavy]).sessions;
 assert.ok(parts.answers>=3,`${parts.answers} answers`);
 assert.deepEqual(parts.rows.map(each=>each.id),heavy.map(each=>each.id));
});

test('a file an old reply names is listed past 1,100 newer messages',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'custom',model:'fake-model',key:'test-only-key',config:{},credentials:{}});
  const messages=[says('Make the plan'),replies(tag('old.pdf')),...Array.from({length:1100},(_,n)=>n%2?replies(`Reply ${n}`):says(`Message ${n}`))];
  fake.settings.sessions.set('s-files',{profile,messages});
  const connection={address:fake.address,managementAddress:fake.managementAddress,key:'test-only-key',profile};
  const read=session=>readSessionFiles(connection,session);
  const number=Number.parseInt(createHash('sha1').update(messages[1].message_uid).digest('hex').slice(0,10),16);
  const old=[{key:`f${number}-0`,name:'old.pdf',author:'agent',image:false,size:7,at:new Date(messages[1].timestamp*1000).toISOString(),state:'found'}];
  assert.deepEqual(await listed(read),old);
  // Told in parts, the older rows asked for next.
  const readWhole=async()=>{ fake.settings.pluginFilesGone=false; try { return await read('s-files'); } finally { fake.settings.pluginFilesGone=true; } };
  fake.settings.pluginFilesMost=400; assert.deepEqual(await listed(read),old);
  assert.equal((await read('s-nobody')).state,'missing');
  // A plugin from before the read: the newest pages are walked, as they were.
  fake.settings.pluginFilesGone=true; assert.deepEqual(await listed(read),[]);
  const walked=await read('s-files'); assert.equal(walked.state==='found'&&walked.messages.length,1000); assert.equal(walked.whole,false); assert.equal((await readWhole()).whole,true);
  fake.settings.pluginFilesGone=false; fake.settings.messagesFail=()=>true; assert.equal((await read('s-files')).state,'unreachable');
 } finally { await fake.close(); }
});
