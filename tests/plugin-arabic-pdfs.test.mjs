import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Hermes's own reader gives an Arabic PDF's numbers backwards, 57.052,1 for 1,250.75, or its letters, and nothing says so.
// The plugin reads a right-to-left PDF again with the work sandbox's pdftotext (gtmworks-plugin/arabic_pdfs.py). The text it
// is given here is what `pdftotext -layout` wrote of a statement Chromium printed, with its marks; that the sandbox's own
// gives a right-to-left number and date whole is scripts/check-work-sandbox.mjs, and a real one through Hermes's own
// read_file is scripts/check-engine-commands.py.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const marked=text=>text.replaceAll('<R','\u202b').replaceAll('<L','\u202a').replaceAll('>','\u202c');
const statement=marked(`                         <Rكشف حساب <L2026>>
                                  <Rالكمية السعر>   <Rالصنف>

                                 <R<L315.50>>    <R<L12>>      <Rقهوة>

                                   <R<L٧٨٫٢٥>>   <Rشاي أخضر <L٣٤>>


<Rملف <L 40-5512-78>وحساب <LEG380019000500000000263180002>>

                             <Rاإلجمالي <L 1,250.75>جنيه بتاريخ <L24/12/2026>>
\f          Item     Price
          Coffee   315.50
          ${'قهوة'}\f`);
const script=String.raw`
import importlib.util, json, pathlib, sys, types

plugin = pathlib.Path(sys.argv[1]); given = json.load(sys.stdin)
spec = importlib.util.spec_from_file_location('arabic_pdfs', plugin / 'arabic_pdfs.py')
module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)

def stub(name, **values):
    made = types.ModuleType(name)
    for key, value in values.items():
        setattr(made, key, value)
    sys.modules[name] = made

asked = []
class Terminal:
    def execute(self, command, timeout=None):
        asked.append(command)
        return given['ran']
stub('tools'); stub('agent')
stub('terminal_backends'); stub('terminal_backends.workspace_paths', _resolve_path_for_task=lambda path, task: pathlib.Path('/work/ag-a') / path)
stub('terminal_backends.lifecycle', get_active_env=lambda task: Terminal() if task == 'chat' else None)
stub('agent.redact', redact_sensitive_text=lambda text, file_read=False: text.replace('sk-secret', 'sk-...'))
print(json.dumps({'answers': [module.reread(args, json.dumps(answer) if text else answer, task) for args, answer, task, text in given['calls']], 'asked': asked}, ensure_ascii=False))
`;
/** @param {any[][]} calls @param {{output:string,returncode:number}} ran */
function reread(calls,ran) {
 const done=spawnSync('python3',['-c',script,plugin],{encoding:'utf8',input:JSON.stringify({calls,ran})});
 assert.equal(done.status,0,done.stderr);
 const said=JSON.parse(done.stdout);
 return {asked:said.asked,answers:said.answers.map(answer=>answer===null?null:JSON.parse(answer))};
}
const wrong={content:'1|# كشف حساب 6\n2|ملف 87-2155-04',total_lines:2,file_size:30713,truncated:false,extracted_document:true};

test('an Arabic PDF is read as it is written: numbers, dates, accounts and the columns of a table in their order', () => {
 const {asked,answers:[answer]}=reread([[{path:"كشف 'يناير'.PDF"},wrong,'chat',true]],{output:statement,returncode:0});
 assert.deepEqual(asked,[`pdftotext -q -layout '/work/ag-a/كشف '"'"'يناير'"'"'.PDF' - 2>/dev/null`]);
 assert.equal(answer.content,['1|كشف حساب 2026','2|الصنف   الكمية السعر','3|','4|قهوة   12   315.50','5|','6|شاي أخضر ٣٤   ٧٨٫٢٥','7|',
  '8|ملف 40-5512-78 وحساب EG380019000500000000263180002','9|','10|الإجمالي 1,250.75 جنيه بتاريخ 24/12/2026',
  // A page of Latin lines keeps their order.
  '11|Item   Price','12|Coffee   315.50','13|قهوة'].join('\n'));
 assert.deepEqual({...answer,content:''},{content:'',total_lines:13,file_size:30713,truncated:false,extracted_document:true});
});

test('the lines asked for are given, with where to go on, and a key in them is hidden', () => {
 const {answers:[part,last,past]}=reread([[{path:'a.pdf',offset:4,limit:3},{...wrong,truncated:true,hint:'Use offset=9'},'chat',true],[{path:'a.pdf',offset:'12',limit:9999},wrong,'chat',false],[{path:'a.pdf',offset:90},wrong,'chat',true]],
  {output:`${statement} sk-secret`,returncode:0});
 assert.deepEqual([part.content.split('\n').map(line=>line.split('|')[0]),part.truncated,part.next_offset,part.hint],[['4','5','6'],true,7,'Use offset=7 to continue reading (showing 4-6 of 14 lines)']);
 assert.deepEqual([last.content,last.truncated,'next_offset' in last],['12|Coffee   315.50\n13|قهوة\n14|sk-...',false,false]);
 assert.deepEqual([past.content,past.truncated],['',false]);
});

test('every other answer stays as Hermes gave it', () => {
 // Hermes read this one right, with its heading; pdftotext has two letters of its words the other way round.
 const right={...wrong,content:'1|# كشف حساب 2026\n2|\n3|- خلال الأول الإجمالي 1,250.75 جنيه'};
 const same=marked('<Rكشف حساب <L2026>>\n<Rخالل األول اإلجمالي <L 1,250.75>جنيه>\n');
 assert.deepEqual(reread([[{path:'a.pdf'},right,'chat',true]],{output:same,returncode:0}).answers,[null],'an Arabic PDF Hermes read right');
 for(const lost of ['1|# كشف حساب 6','1|كشف حساب 2026 57.052,1','1|فشك باسح 2026','1|# كشف حساب 2026\n2||ل ا ل خ|خلال الأول الإجمالي 1,250.75 جنيه|','1|# كشف حساب 2026']) assert.equal(reread([[{path:'a.pdf'},{...wrong,content:lost},'chat',true]],{output:same,returncode:0}).answers[0].content,'1|كشف حساب 2026\n2|خالل الأول الإجمالي 1,250.75 جنيه',lost);
 const calls=[[{path:'a.pdf'},wrong,'chat',true]];
 assert.deepEqual(reread(calls,{output:'Total 1,250.75 EGP\n\f',returncode:0}).answers,[null],'a PDF with nothing right-to-left');
 assert.deepEqual(reread(calls,{output:'pdftotext: not found قهوة',returncode:127}).answers,[null],'a sandbox without the reader');
 const none=reread([[{path:'a.docx'},wrong,'chat',true],[{path:'a.pdf'},{error:'Cannot read'},'chat',true],[{path:'a.pdf'},wrong,'',true],[null,wrong,'chat',true]],{output:statement,returncode:0});
 assert.deepEqual(none,{asked:[],answers:[null,null,null,null]});
});
