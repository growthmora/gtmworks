import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepsBetween } from '../lib/engine/sessions.mjs';
import { errorLine, partSize, stepDetail } from '../lib/step-detail.mjs';

// #1475: what a Step opens to, from the Engine's own arguments and answer (design-reference-conversation
// 5-reading-a-reply.html "Steps": a search's query and links, a command and its output, a read's path and output, a write's
// path and code, a failed page's link and error), with what a Step's line leaves out still left out.

test('a search opens to its query and the links its answer found, with its arguments and raw answer as the Engine gave them',()=>{
 const answer={success:true,data:{web:[{title:'Courses',url:'https://example.com/courses'},{title:'Prices',url:'https://example.org/prices'},{title:'Again',url:'https://example.com/courses'}]}};
 const detail=stepDetail({tool:'web_search',args:'{"query":"accounting courses Cairo","limit":5}',answer:JSON.stringify(answer),ended:true,failed:false,seconds:2.14});
 assert.deepEqual(detail.fields,[{name:'query',text:'accounting courses Cairo'}]);
 assert.deepEqual(detail.links,['https://example.com/courses','https://example.org/prices']);
 assert.equal(detail.args,'{\n  "query": "accounting courses Cairo",\n  "limit": 5\n}');
 assert.deepEqual(JSON.parse(/** @type {string} */(detail.answer)),answer);
 assert.equal(detail.error,null);
 assert.equal(detail.seconds,2.1);
});

test('a running command opens to its command alone; once it ended, to its output too',()=>{
 const args={command:'ls -la /work/co-1'};
 const running=stepDetail({tool:'terminal',args,ended:false,failed:false});
 assert.deepEqual(running.fields,[{name:'command',text:'ls -la /work/co-1'}]);
 assert.equal(running.answer,null);
 assert.equal(running.seconds,null);
 const ended=stepDetail({tool:'terminal',args,answer:{output:'total 8\nreport.md',exit_code:0,error:null},ended:true,failed:false,seconds:0.4});
 assert.deepEqual(ended.fields,[{name:'command',text:'ls -la /work/co-1'},{name:'output',text:'total 8\nreport.md'}]);
});

test('a read opens to its path and output, a write to its path and code',()=>{
 assert.deepEqual(stepDetail({tool:'read_file',args:{path:'/work/co-1/plan.md'},answer:{content:'# Plan\nWeek one'},ended:true,failed:false}).fields,
  [{name:'path',text:'/work/co-1/plan.md'},{name:'output',text:'# Plan\nWeek one'}]);
 assert.deepEqual(stepDetail({tool:'write_file',args:{path:'/work/co-1/a.py',content:'print(1)\n'},answer:{bytes_written:9},ended:true,failed:false}).fields,
  [{name:'path',text:'/work/co-1/a.py'},{name:'code',text:'print(1)\n'}]);
});

test('a file call names a file in the Agent\'s own folder from there, live and read back from the session',()=>{
 const profile=`ag-${'a'.repeat(32)}`; const own=`/work/${profile}`;
 const opened=(tool,args)=>stepDetail({tool,args,ended:false,failed:false,profile});
 assert.deepEqual(opened('read_file',{path:`${own}/notes/plan.md`}),{...opened('read_file',{path:'notes/plan.md'}),fields:[{name:'path',text:'notes/plan.md'}]});
 // A patch of several files names each on its header line; the lines it changes are the file's own words.
 const patch=(folder,word)=>`*** Begin Patch\n*** Update File: ${folder}plan.md\n-see ${word}\n*** Move File: ${folder}a.md -> ${folder}b.md\n*** End Patch`;
 assert.deepEqual(opened('patch',{mode:'patch',patch:patch(`${own}/`,`${own}/a.md`)}).fields,[{name:'code',text:patch('',`${own}/a.md`)}]);
 // Another folder's file keeps its whole name, and a command its words.
 assert.deepEqual(opened('read_file',{path:'/work/cs-1/brand.md'}).fields,[{name:'path',text:'/work/cs-1/brand.md'}]);
 assert.deepEqual(opened('terminal',{command:`cat ${own}/plan.md`}).fields,[{name:'command',text:`cat ${own}/plan.md`}]);
 const read=stepsBetween([{role:'user',content:'read it',timestamp:1},
  {role:'assistant',timestamp:2,tool_calls:[{id:'c1',function:{name:'read_file',arguments:JSON.stringify({path:`${own}/plan.md`})}}]},
  {role:'tool',tool_call_id:'c1',timestamp:3,content:'{"content":"# Plan"}'}],0,2,{details:true,profile});
 assert.deepEqual(read.list[0].detail.fields,[{name:'path',text:'plan.md'},{name:'output',text:'# Plan'}]);
});

test('a failed call shows its error text, and its output is not drawn twice',()=>{
 const page=stepDetail({tool:'web_extract',args:{urls:['https://example.com/gone']},answer:'{"success": false, "error": "404 Not Found"}',ended:true,failed:true});
 assert.equal(page.error,'404 Not Found');
 assert.deepEqual(page.fields,[{name:'link',text:'https://example.com/gone'}]);
 const command=stepDetail({tool:'terminal',args:{command:'false'},answer:{output:'no such file',exit_code:1,error:null},ended:true,failed:true});
 assert.equal(command.error,'no such file');
 assert.deepEqual(command.fields,[{name:'command',text:'false'}]);
 assert.equal(stepDetail({tool:'terminal',args:{command:'false'},answer:{output:'no such file',exit_code:1},ended:true,failed:false}).error,null);
});

test('a key, a password and the Engine\'s name are left out of every part, line by line and key by key',()=>{
 const detail=stepDetail({tool:'terminal',
  args:{command:'curl -H "Authorization: Bearer abcdefghijklmnopqrstuvwxyz123456" https://api.example.com',api_key:'s3cr3t-value',note:'run by Hermes',env:{HERMES_HOME:'/opt/data'},keep:'yes'},
  answer:{output:'ok\nOPENAI_API_KEY=sk-abcdefghijklmnopqrstuvwxyz\nhermes v0.23.0\ndone'},ended:true,failed:false});
 const all=JSON.stringify(detail);
 for(const left of ['abcdefghijklmnopqrstuvwxyz123456','s3cr3t-value','sk-abcdefghijklmnopqrstuvwxyz','Hermes','hermes','HERMES_HOME','/opt/data']) assert.ok(!all.includes(left),`${left} is left out`);
 assert.deepEqual(detail.fields,[{name:'output',text:'ok\ndone'}]);
 assert.equal(detail.args,'{\n  "env": {},\n  "keep": "yes"\n}');
});

test('a sign-in header is left out whatever its scheme: Basic, a cookie and one a proxy reads, in text and as a key',()=>{
 const detail=stepDetail({tool:'terminal',
  args:{command:'curl -H "Authorization: Basic dXNlcjpzM2NyM3Q=" -H \'Cookie: session=c00kie-value\' https://api.example.com',headers:{Authorization:'Basic dXNlcjpzM2NyM3Q=',cookie:'session=c00kie-value','Proxy-Authorization':'Basic cHJveHk6cGFzcw==',accept:'json'}},
  answer:{output:'HTTP/1.1 200 OK\nSet-Cookie: session=c00kie-value; HttpOnly\nproxy-authorization: Basic cHJveHk6cGFzcw==\ndone'},ended:true,failed:false});
 const all=JSON.stringify(detail);
 for(const left of ['dXNlcjpzM2NyM3Q','c00kie-value','cHJveHk6cGFzcw']) assert.ok(!all.includes(left),`${left} is left out`);
 assert.deepEqual(detail.fields,[{name:'output',text:'HTTP/1.1 200 OK\ndone'}]);
 assert.equal(detail.args,'{\n  "headers": {\n    "accept": "json"\n  }\n}');
});

test('a part longer than the Engine\'s answer is read is cut, and a call with no arguments opens to none',()=>{
 const long='x'.repeat(partSize+10);
 const detail=stepDetail({tool:'read_file',args:{path:'a.txt'},answer:{content:long},ended:true,failed:false});
 const output=detail.fields.find(field=>field.name==='output')?.text??'';
 assert.equal(Array.from(output).length,partSize);
 assert.ok(output.endsWith('…'));
 assert.deepEqual(stepDetail({tool:'clock',args:null,ended:false,failed:false}),{fields:[],links:[],args:null,answer:null,error:null,seconds:null});
});

test('a private key is left out whole, not its first line alone',()=>{
 const detail=stepDetail({tool:'read_file',args:{path:'id_rsa'},answer:{content:'before\n-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA1x\nQk9Cc2VjcmV0\n-----END RSA PRIVATE KEY-----\nafter'},ended:true,failed:false});
 assert.deepEqual(detail.fields,[{name:'path',text:'id_rsa'},{name:'output',text:'before\n\nafter'}]);
 assert.ok(!JSON.stringify(detail).includes('MIIEowIBAAKCAQEA1x'));
});

// #5487: a part of a file holds a key's lines and not the BEGIN above them. The lines are made up, as wide as a PEM file's.
const keyBody=['a','b','c'].map(letter=>`MIIEow1${letter}`.padEnd(64,'Qk9Cc2VjcmV0')); const keyTail='c2VjcmV0VGFpbA==';
const assertNoKey=(/** @type {unknown} */ detail)=>{ const all=JSON.stringify(detail); for(const line of [...keyBody,keyTail]) assert.ok(!all.includes(line),`${line} is left out`); };

test('a private key\'s lines are left out of a patch\'s answer whose diff starts inside the key',()=>{
 const diff=['--- a/site.pem','+++ b/site.pem','@@ -9,5 +9,5 @@',` ${keyBody[0]}`,`-${keyBody[1]}`,`+${keyBody[2]}`,` ${keyTail}`,' -----END PRIVATE KEY-----',' # the shop',''].join('\n');
 const answer={success:true,diff,files_modified:['site.pem']};
 const detail=stepDetail({tool:'patch',args:{path:'site.pem',old_string:keyBody[1],new_string:keyBody[2]},answer:JSON.stringify(answer),ended:true,failed:false});
 assertNoKey(detail);
 assert.deepEqual(JSON.parse(detail.answer??''),{...answer,diff:'--- a/site.pem\n+++ b/site.pem\n@@ -9,5 +9,5 @@\n # the shop\n'});
 // The Engine may write a note after its answer, which then is no JSON: its diff is one line, its line ends escaped.
 const noted=stepDetail({tool:'patch',args:{path:'site.pem'},answer:`${JSON.stringify(answer)}\n\nRead the file again before the next edit.`,ended:true,failed:false});
 assertNoKey(noted);
 assert.ok(noted.answer?.includes('Read the file again'));
});

test('a private key\'s lines are left out of a file read from a line inside the key, its lines numbered or not',()=>{
 for(const mark of ['|',':','\t','']) {
  const lines=[...keyBody,keyTail,'-----END PRIVATE KEY-----','port: 80'].map((line,at)=>mark?`${at+9}${mark}${line}`:line);
  const detail=stepDetail({tool:'read_file',args:{path:'site.pem',offset:9},answer:{content:lines.join('\n')},ended:true,failed:false});
  assertNoKey(detail);
  assert.deepEqual(detail.fields.find(field=>field.name==='output'),{name:'output',text:mark?`14${mark}port: 80`:'port: 80'});
 }
});

// #5489: what stands before a key's line may be its file's name, or the JSON of an answer that is no JSON any more.
test('a private key\'s lines are left out after the name of their file, and another file\'s lines beside them stay',()=>{
 const numbered=(/** @type {string} */ sign)=>(/** @type {string} */ line,/** @type {number} */ at)=>`keys/my-12-site.pem${sign}${at+12}${sign}${line}`;
 const key=[...keyBody,keyTail,'-----END PRIVATE KEY-----'];
 const shapes={
  'grep -r':key.map(line=>`site.pem:${line}`),
  'grep -r, a file with no extension':key.map(line=>`id_rsa:${line}`),
  'grep -rn':key.map(numbered(':')),
  'grep -rn, lines around a match':key.map(numbered('-')),
  'grep -r, lines around a match':key.map(line=>`site.pem-${line}`),
  'grep -r, lines around a match in an SSH key':key.map(line=>`keys/id_rsa-${line}`),
  'grep -r, a key set in under its name':key.map(line=>`conf.yaml:    ${line}`),
 };
 for(const [shape,lines] of Object.entries(shapes)) {
  const output=['notes.txt:hello',...lines,'shop.txt:open'].join('\n');
  const detail=stepDetail({tool:'terminal',args:{command:'grep -r . keys'},answer:{output},ended:true,failed:false});
  assertNoKey(detail);
  assert.deepEqual(detail.fields.find(field=>field.name==='output'),{name:'output',text:'notes.txt:hello\nshop.txt:open'},shape);
 }
 // The last line of one file is as wide as the others, and the next file's first line is one word.
 const next=stepDetail({tool:'terminal',args:{command:'grep -r . keys'},answer:{output:`site.pem:${keyBody[0]}\nshop.txt:open`},ended:true,failed:false});
 assert.deepEqual(next.fields.find(field=>field.name==='output'),{name:'output',text:'shop.txt:open'});
});

test('a private key\'s one whole line is left out of an answer with a note',()=>{
 const note='\n\nRead the file again before the next edit.';
 const answers=[
  {content:`9|${keyBody[0]}\n10|${keyTail}`,total_lines:10},
  {content:`8|# the key\n9|${keyBody[0]}`,total_lines:9},
  {content:`9|${keyBody[0]}`,total_lines:9},
  {output:`     9\t${keyBody[0]}\n    10\t${keyTail}`,exit_code:0},
  {output:`site.pem:${keyBody[0]}\nshop.txt:open`,exit_code:0},
  {output:`site.pem:9:${keyBody[0]}`,exit_code:0},
  {output:`site.pem:${keyBody[0]}`,exit_code:0},
  {output:keyBody[0],exit_code:0},
  {total_lines:9,content:keyBody[0]},
  {before:`one\n${keyBody[0]}`,after:`${keyBody[1]}\ntwo`},
 ];
 for(const answer of answers) {
  const detail=stepDetail({tool:'read_file',args:{path:'site.pem',offset:9},answer:`${JSON.stringify(answer)}${note}`,ended:true,failed:false});
  assertNoKey(detail);
  assert.ok(detail.answer?.includes('Read the file again'));
 }
});

test('a wide value after a name of its own is kept',()=>{
 const wide=keyBody[0]; const web=`http://localhost/${wide}`;
 for(const line of [`digest: ${wide}`,`site.digest: ${wide}`,`"integrity": "sha512-${wide}"`,`sha512-${wide}`,`sha512:${wide}`,web]) {
  const detail=stepDetail({tool:'terminal',args:{command:'cat notes'},answer:{output:`name: shop\n${line}`},ended:true,failed:false});
  assert.deepEqual(detail.fields.find(field=>field.name==='output'),{name:'output',text:`name: shop\n${line}`});
 }
 const noted=`${JSON.stringify({content:'1|name: shop\n2|port: 80',digest:wide})}\n\nRead the file again before the next edit.`;
 assert.equal(stepDetail({tool:'read_file',args:{path:'notes'},answer:noted,ended:true,failed:false}).answer,noted);
});

test('a line beside a key\'s with quotes in it stays, and so does the one past it',()=>{
 for(const line of ['print("hi")','printf "a\\nb"']) {
  const detail=stepDetail({tool:'terminal',args:{command:'cat notes'},answer:{output:`intro\n${line}\n${keyBody[0]}\n${line}\ndone`},ended:true,failed:false});
  assert.deepEqual(detail.fields.find(field=>field.name==='output'),{name:'output',text:`intro\n${line}\n${line}\ndone`});
 }
 const end=stepDetail({tool:'terminal',args:{command:'cat notes'},answer:{output:'intro\nsay "x"\n-----END PRIVATE KEY-----'},ended:true,failed:false});
 assert.deepEqual(end.fields.find(field=>field.name==='output'),{name:'output',text:'intro\nsay "x"'});
});

test('a removed END line is left out with the key\'s last line above it',()=>{
 const detail=stepDetail({tool:'patch',args:{path:'site.pem'},answer:{diff:`@@ -30,3 +30,1 @@\n-${keyTail}\n------END PRIVATE KEY-----\n # the shop`},ended:true,failed:false});
 assertNoKey(detail);
 assert.equal(JSON.parse(detail.answer??'').diff,'@@ -30,3 +30,1 @@\n # the shop');
});

test('a long path, and a command that only names a key\'s END, are kept',()=>{
 const path='/home/user/Projects/ShopSite2026/src/components/CheckoutSummaryCard'; const command="sed -n '/-----END PRIVATE KEY-----/p' site.pem";
 assert.deepEqual(stepDetail({tool:'terminal',args:{command,path},ended:false,failed:false}).fields,[{name:'command',text:command},{name:'path',text:path}]);
});

test('a private key\'s line the cut ends inside is left out',()=>{
 const before='x\n'.repeat((partSize-20)/2);
 const detail=stepDetail({tool:'terminal',args:{command:'tail site.pem'},answer:{output:`${before}${keyBody.join('\n')}`},ended:true,failed:false});
 assert.ok(!JSON.stringify(detail).includes(keyBody[0].slice(0,10)));
});

test('a secret whose value is on the line after its name is left out with its name',()=>{
 const detail=stepDetail({tool:'read_file',args:{path:'config.yaml'},answer:{content:'name: shop\npassword:\n  not-for-the-browser\nport: 80'},ended:true,failed:false});
 assert.deepEqual(detail.fields.find(field=>field.name==='output'),{name:'output',text:'name: shop\nport: 80'});
 assert.ok(!JSON.stringify(detail).includes('not-for-the-browser'));
});

test('a long answer is read once along it: 64,000 letters in one line take well under a second',()=>{
 for(const long of ['x'.repeat(200000),'ab1-'.repeat(50000),`https://${'a'.repeat(100000)}`,('://u:'+'a'.repeat(64)).repeat(900)]) {
  const started=performance.now();
  stepDetail({tool:'terminal',args:{command:'cat big'},answer:{output:long},ended:true,failed:false});
  assert.ok(performance.now()-started<1000,`read in ${Math.round(performance.now()-started)} ms`);
 }
 assert.equal(stepDetail({tool:'terminal',args:{command:'x'},answer:{output:'see postgresql://user:pa55word@db:5432/app'},ended:true,failed:false}).fields.length,1,'a sign-in in an address is still left out');
});

// #2019 review: the write detector's address parts are bounded (a user and a password of 128), so a Step reads an address
// from its `://` itself, with no bound, as it did: a credential longer than those parts is still left out of the output
// and the raw answer it opens to, and so is one with no scheme before it.
test('a credential longer than the write detector\'s parts is left out of a Step',()=>{
 for(const secret of [`https://alice:${'a'.repeat(129)}@example.test/db`,`://${'u'.repeat(129)}:pa55word@example.test/db`]) {
  const detail=stepDetail({tool:'terminal',args:{command:'cat big'},answer:{output:`before\n${secret}\nafter`},ended:true,failed:false});
  const all=JSON.stringify(detail);
  assert.ok(!all.includes('a'.repeat(129))&&!all.includes('u'.repeat(129))&&!all.includes('pa55word'),`${secret.slice(0,32)}… is left out`);
  assert.deepEqual(detail.fields.find(field=>field.name==='output'),{name:'output',text:'before\nafter'});
 }
});

test('a secret the cut splits is left out, not kept as its harmless-looking start',()=>{
 const secret='postgresql://user:pa55word@database/app';
 const pad='x'.repeat(partSize-1-secret.indexOf('@'));
 const detail=stepDetail({tool:'terminal',args:{command:'cat big'},answer:{output:`ok\n${pad}${secret}`},ended:true,failed:false});
 assert.ok(!JSON.stringify(detail).includes('pa55word'));
 assert.deepEqual(detail.fields.find(field=>field.name==='output'),{name:'output',text:'ok'});
});

for(const [form,value] of [
 ['a YAML block after its name','password: |\n  first-secret-line\n  second-secret-line'],
 ['a value set in after a blank line','password:\n\n  lone-secret-line'],
 ['a quoted value split over lines','password: "first-secret-half\n second-secret-half"'],
 ['a folded block inside a map','db:\n  password: >-\n    folded-secret-line\n  port: 80'],
 ['a block whose indentation mark comes before its chomping mark','password: |2-\n  first-secret-line\n  second-secret-line'],
 ['a block whose header holds a comment','password: | # the shop\'s key\n  first-secret-line'],
 ['a quoted value with an escaped quote inside','password: "first-secret-half\n  escaped \\" secret quote\n  still-secret"'],
 ['a single-quoted value with a doubled quote inside','password: \'first-secret-half\n  it\'\'s secret\n  still-secret\''],
 ['a TOML value between triple double quotes','password = """\nfirst-secret-line\nsecond-secret-line\n"""'],
 ['a TOML value between triple single quotes','password = \'\'\'\nfirst-secret-line\nit\'s\nlast-secret-line\n\'\'\''],
 ['a value set in under a name whose line ends in a comment','password: # the shop\'s login\n  lone-secret-line'],
 ['a sign-in header whose value is a block','Authorization: |\n  Basic c2VjcmV0LXVzZXI6c2VjcmV0\n  secret-second-line'],
 ['a cookie whose quoted value runs over lines','Cookie: "session=secret-first\n  secret-second"'],
 ['a tagged block','password: !!str |\n  first-secret-line\n  second-secret-line'],
 ['an anchored and tagged quoted value split over lines','password: &db !!str "first-secret-half\n  second-secret-half"'],
 ['a plain value that runs on over the lines set in under it','password: first-secret-half\n  second-secret-half'],
 ['a triple-quoted value with an escaped quote run inside','password = """first-secret-half\nescaped \\""" secret\nstill-secret"""'],
]) test(`a secret's value over the lines after its name is left out whole: ${form}`,()=>{
 const detail=stepDetail({tool:'read_file',args:{path:'config.yaml'},answer:{content:`name: shop\n${value}\nmode: live`},ended:true,failed:false});
 const output=detail.fields.find(field=>field.name==='output')?.text??'';
 for(const part of [output,detail.answer??'']) assert.ok(!part.includes('secret'),`${part} keeps no secret`);
 assert.ok(output.startsWith('name: shop\n')&&output.endsWith('\nmode: live'),output);
});

test('a secret in a list item takes the lines set in under its name, not its siblings\' keys',()=>{
 const detail=stepDetail({tool:'read_file',args:{path:'users.yaml'},answer:{content:'users:\n  - password: !!str |\n      first-secret-line\n    name: bob\n  - name: ann'},ended:true,failed:false});
 assert.equal(detail.fields.find(field=>field.name==='output')?.text,'users:\n    name: bob\n  - name: ann');
});

// #1640: the line a failed Step's row shows: the first line of the Engine's error only, cleaned and cut as a preview is,
// with a secret's line left out; a call with no error text has none.
test('the short error a failed Step carries is the first line of the Engine\'s error, cut and cleaned',()=>{
 assert.equal(errorLine({success:false,error:"sandbox returned non-image data for '/opt/data/work/plan.png'\nthe second line"}),
  "sandbox returned non-image data for '/opt/data/work/plan.png'");
 assert.equal(errorLine(JSON.stringify({success:false,error:'  first\r\nsecond  '})),'first');
 assert.equal(errorLine({success:false,error:'x'.repeat(400)}),`${'x'.repeat(299)}…`);
 assert.equal(errorLine({success:false,error:'password: hunter2\nnot found'}),'not found','a secret line is left out');
 assert.equal(errorLine({success:false,error:'password\u0001: hunter2\nnot found'}),'not found','a control character does not hide a secret line');
 const opened=stepDetail({tool:'terminal',args:{command:'x'},answer:{error:'password\u0001: hunter2\nnot found'},ended:true,failed:true}).error??'';
 assert.ok(opened.includes('not found')&&!opened.includes('hunter2'),'the opened detail leaves the secret line out too');
 assert.equal(errorLine({success:false}),null,'no error text, no line');
 assert.equal(errorLine({output:'',exit_code:1}),null);
});

test('a run of a token\'s start is read once along it',()=>{
 const started=performance.now();
 stepDetail({tool:'terminal',args:{command:'cat big'},answer:{output:'eyJ'.repeat(21333)},ended:true,failed:false});
 assert.ok(performance.now()-started<1000,`read in ${Math.round(performance.now()-started)} ms`);
 assert.deepEqual(stepDetail({tool:'terminal',args:{command:'x'},answer:{output:'token eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.SflKxwRJSMeKKF2QT4\nok'},ended:true,failed:false}).fields,
  [{name:'command',text:'x'},{name:'output',text:'ok'}],'a token is still left out');
 for(const before of ['x','_','-','eyJ']) assert.deepEqual(stepDetail({tool:'terminal',args:{command:'x'},answer:{output:`${before}eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.SflKxwRJSMeKKF2QT4\nok`},ended:true,failed:false}).fields,
  [{name:'command',text:'x'},{name:'output',text:'ok'}],`a token written straight after ${before} is left out too`);
});
