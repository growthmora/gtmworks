import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// #3697: an Agent's images fall back to Gemini when OpenAI is out, under a monthly cap. The plugin's image backend
// `codex-gemini` (image_fallback.py) sends each request to Hermes's own ChatGPT backend first; only when OpenAI is out
// (429, a usage or rate limit, no sign-in, a timeout, a 5xx) does it send it to Gemini at 2K, never after a content
// refusal, and only while the month's ledger stays under the cap the root config names (none is zero). The plugin's
// Python runs with stand-ins for the Engine's modules, the ChatGPT backend stubbed, and a local HTTP server standing in
// for Gemini, which records what it was asked.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import base64, importlib.util, json, pathlib, sys, threading, types
from http.server import BaseHTTPRequestHandler, HTTPServer

plugin = pathlib.Path(sys.argv[1])
root = pathlib.Path(sys.argv[2])
home = root / 'profiles' / ('ag-' + 'c' * 32)
(home / 'cache' / 'generated' / 'images').mkdir(parents=True)
config = {}
profile_config = {}
env = {'GEMINI_API_KEY': 'test-gemini-key'}
openai_answer = {}
asked = []
gemini_status = [200]
PNG = base64.b64encode(b'\x89PNG\r\n\x1a\n' + b'gemini').decode('ascii')

class Gemini(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        asked.append({'path': self.path, 'key': self.headers.get('x-goog-api-key'), 'body': body})
        if gemini_status[0] != 200:
            self.send_response(gemini_status[0])
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        answer = json.dumps({'candidates': [{'content': {'parts': [{'inlineData': {'mimeType': 'image/png', 'data': PNG}}]},
                                             'finishReason': 'STOP'}]}).encode('utf-8')
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(answer)))
        self.end_headers()
        self.wfile.write(answer)

    def log_message(self, *args):
        pass

server = HTTPServer(('127.0.0.1', 0), Gemini)
threading.Thread(target=server.serve_forever, daemon=True).start()
import os
os.environ['GEMINI_BASE_URL'] = 'http://127.0.0.1:%d' % server.server_port
os.environ['NO_PROXY'] = os.environ['no_proxy'] = '127.0.0.1'

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module

def error_response(error, error_type='provider_error', provider='', model='', prompt='', aspect_ratio='landscape'):
    return {'success': False, 'image': None, 'error': error, 'error_type': error_type, 'model': model, 'prompt': prompt,
            'aspect_ratio': aspect_ratio, 'provider': provider}

def success_response(image, model, prompt, aspect_ratio, provider, modality='text', extra=None):
    payload = {'success': True, 'image': image, 'model': model, 'prompt': prompt, 'aspect_ratio': aspect_ratio,
               'modality': modality, 'provider': provider}
    for key, value in (extra or {}).items():
        payload.setdefault(key, value)
    return payload

def save_b64_image(data, prefix='image', extension='png'):
    path = home / 'cache' / 'generated' / 'images' / (prefix + '.' + extension)
    path.write_bytes(base64.b64decode(data))
    return path

class ImageGenProvider:
    pass

class OpenAI:
    calls = 0
    def is_available(self):
        return True
    def capabilities(self):
        return {'modalities': ['text', 'image'], 'max_reference_images': 16}
    def generate(self, prompt, aspect_ratio='landscape', **kwargs):
        OpenAI.calls += 1
        return dict(openai_answer, prompt=prompt)

openai = OpenAI()
stub('agent')
stub('agent.image_gen_provider', DEFAULT_ASPECT_RATIO='landscape', ImageGenProvider=ImageGenProvider,
     error_response=error_response, success_response=success_response, save_b64_image=save_b64_image,
     resolve_aspect_ratio=lambda value: value if value in ('landscape', 'square', 'portrait') else 'landscape')
stub('agent.image_gen_registry', get_provider=lambda name: openai if name == 'openai-codex' else None)
stub('hermes_cli', profiles=stub('hermes_cli.profiles'))
stub('hermes_cli.config', read_user_config_raw=lambda path: config if path == root / 'config.yaml' else {},
     get_env_value=lambda key: env.get(key), load_config_readonly=lambda: profile_config)
stub('hermes_constants', get_hermes_home=lambda: home, get_default_hermes_root=lambda: root)
stub('utils')

spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
fallback = module.image_fallback

registered = []
class Ctx:
    def register_image_gen_provider(self, provider):
        registered.append(provider)
fallback.register(Ctx())
provider = registered[0]
ledger = fallback.ledger_path()

def read_ledger():
    found = []
    for line in (ledger.read_text(errors='replace').splitlines() if ledger.exists() else []):
        try:
            found.append(json.loads(line))
        except ValueError:
            pass
    return found

def charges():
    # The ledger's reservations: each counted image, before Google was asked for it.
    return [entry for entry in read_ledger() if 'price_usd' in entry]

said = {'name': provider.name, 'schema': provider.get_setup_schema()}
# Available only to a profile that names it, with a Gemini key: never a second backend for a profile that names none.
said['available_unnamed'] = provider.is_available()
profile_config['image_gen'] = {'provider': 'codex-gemini'}
said['available_named'] = provider.is_available()
said['out'] = {text: fallback.openai_is_out({'success': False, 'error_type': 'api_error',
                                             'error': 'OpenAI image generation via Codex auth failed: ' + text})
               for text in ['', 'The read operation timed out', 'All connection attempts failed', '[Errno 111] Connection refused',
                            'Codex images API returned HTTP 500: oops', 'Codex images API returned HTTP 400: bad size']}

def run(label, answer, **kwargs):
    openai_answer.clear()
    openai_answer.update(answer)
    before = len(asked)
    said[label] = {'result': provider.generate(kwargs.pop('prompt', 'a red kite over Cairo'), kwargs.pop('aspect', 'portrait'), **kwargs),
                   'gemini_calls': len(asked) - before, 'ledger': charges(), 'lines': read_ledger()}

# With no cap, Gemini is never called: no cap is a cap of zero.
out = {'success': False, 'image': None, 'error_type': 'api_error',
       'error': 'OpenAI image generation via Codex auth failed: Codex images API returned HTTP 429: usage limit reached'}
run('no_cap', out)
# Another month's cap is not this month's: a cap never renews by itself.
config['image_gen'] = {'codex-gemini': {'monthly_caps_usd': {'2000-01': 99}}}
run('other_month_cap', out)
config['image_gen'] = {'codex-gemini': {'monthly_caps_usd': {fallback.month(): 0.15, '2000-01': 99}}}
run('limited', out)
said['asked'] = asked[-1] if asked else None
run('refused', {'success': False, 'image': None, 'error_type': 'api_error',
                'error': 'OpenAI image generation via Codex auth failed: Codex images API returned HTTP 400: Your request was rejected by the safety system (moderation_blocked)'})
run('ok', {'success': True, 'image': str(home / 'openai.png'), 'model': 'gpt-image-2-medium', 'provider': 'openai-codex'})
run('bad_input', {'success': False, 'image': None, 'error_type': 'invalid_image_input', 'error': 'Invalid image input for Codex image editing: Blank image input'})
run('signed_out', {'success': False, 'image': None, 'error_type': 'auth_required', 'error': 'No Codex/ChatGPT OAuth credentials available.'})
run('edit', out, image_url='https://example.com/a.png')
# The ledger now holds two images of 0.06 (0.12): a third would pass the month's 0.15 cap.
run('capped', out)
run('server_error', {'success': False, 'image': None, 'error_type': 'api_error',
                     'error': 'OpenAI image generation via Codex auth failed: Codex images API returned HTTP 503: unavailable'})
# Last month's images do not count against this one.
lines = read_ledger()
for entry in lines:
    if 'month' in entry:
        entry['month'] = '2000-01'
ledger.write_text(''.join(json.dumps(entry) + '\n' for entry in lines))
run('new_month', {'success': False, 'image': None, 'error_type': 'api_error',
                  'error': 'OpenAI image generation via Codex auth failed: timed out'})
# A Gemini call Google refused is released: nothing was made, so nothing is counted.
gemini_status[0] = 500
run('gemini_down', out)
said['gemini_down_spent'] = fallback.spent(ledger, fallback.month())
gemini_status[0] = 200
# A ledger that cannot be written before the call: Google is never asked.
real_append = fallback._append
def broken(path, entry):
    raise OSError('read-only file system')
fallback._append = broken
run('unwritable', out)
fallback._append = real_append
# A price of zero is never taken, and a month with no cap spends nothing whatever the price.
config['image_gen']['codex-gemini']['price_usd'] = 0
said['zero_price'] = fallback.price()
config['image_gen']['codex-gemini']['monthly_caps_usd'] = {}
run('zero_price_no_cap', out)
config['image_gen']['codex-gemini']['monthly_caps_usd'] = {fallback.month(): 5}
# A line that cannot be read is unknown spending: nothing more is spent until a person mends it.
with open(ledger, 'a') as handle:
    handle.write('{not json\n')
run('unreadable', out)
# A record cut short of its newline: the next one starts on a line of its own, and both are counted (#3716).
this = fallback.month()
ledger.write_text(json.dumps({'id': 'cut', 'month': this, 'price_usd': 0.06}))
run('after_cut', out)
said['after_cut_raw'] = ledger.read_text().splitlines()
said['after_cut_spent'] = fallback.spent(ledger, this)
# A broken line of an earlier month does not stop this month; one of this month still does.
ledger.write_text('{"id": "old", "month": "2000-01", "price_usd": 0.0\n')
run('old_broken', out)
ledger.write_text('{"id": "new", "month": "' + this + '", "price_usd": 0.0\n')
run('this_broken', out)
# A ledger that is not UTF-8 is unreadable, never an exception out of the image tool.
ledger.write_bytes(b'\xff\n')
run('not_utf8', out)
env.clear()
said['available_no_key'] = provider.is_available()
run('no_key', out)
said['openai_calls'] = OpenAI.calls
server.shutdown()
print(json.dumps(said, default=str))
`;

test('an Agent\'s images fall back to Gemini when OpenAI is out, never after a refusal, and never past the monthly cap',()=>{
 const dir=mkdtempSync(join(tmpdir(),'image-fallback-'));
 try {
  const run=spawnSync('python3',['-c',script,plugin,dir],{encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
  assert.equal(run.status,0,run.stderr);
  const said=JSON.parse(run.stdout);
  // The backend is the plugin's own, under the id the CD Agent's profile already names, and is ready only with a Gemini key.
  assert.equal(said.name,'codex-gemini');
  assert.deepEqual(said.schema.env_vars.map(row=>row.key),['GEMINI_API_KEY']);
  assert.equal(said.available_unnamed,false);
  assert.equal(said.available_named,true);
  assert.equal(said.available_no_key,false);
  // A request with no answer is OpenAI out, whatever words the exception had; a request OpenAI judged is not.
  assert.deepEqual(said.out,{'':true,'The read operation timed out':true,'All connection attempts failed':true,
   '[Errno 111] Connection refused':true,'Codex images API returned HTTP 500: oops':true,'Codex images API returned HTTP 400: bad size':false});

  // No cap is zero: OpenAI out, Gemini not called, the error names the cap.
  assert.equal(said.no_cap.gemini_calls,0);
  assert.equal(said.no_cap.result.success,false);
  assert.equal(said.no_cap.result.error_type,'monthly_cap_reached');
  assert.match(said.no_cap.result.error,/monthly cap of \$0\.00/);

  assert.equal(said.other_month_cap.gemini_calls,0);
  assert.equal(said.other_month_cap.result.error_type,'monthly_cap_reached');
  // OpenAI at 429: the request goes to Gemini at 2K, and its image comes back, written to the ledger with its price.
  assert.equal(said.limited.gemini_calls,1);
  assert.equal(said.limited.result.success,true);
  assert.equal(said.limited.result.provider,'codex-gemini');
  assert.match(said.limited.result.image,/gemini_gemini-nano-banana-3\.png$/);
  assert.equal(said.limited.result.price_usd,0.06);
  assert.equal(said.asked.key,'test-gemini-key');
  assert.equal(said.asked.path,'/v1beta/models/gemini-nano-banana-3:generateContent');
  assert.equal(said.asked.body.contents[0].parts[0].text,'a red kite over Cairo');
  assert.deepEqual(said.asked.body.generationConfig.imageConfig,{aspectRatio:'2:3',imageSize:'2K'});
  assert.equal(said.limited.ledger.length,1);
  // Counted before Google was asked, then marked made.
  assert.deepEqual(said.limited.lines.map(line=>Object.keys(line).find(key=>['price_usd','made','released'].includes(key))),['price_usd','made']);
  assert.equal(said.limited.lines[1].made,said.limited.ledger[0].id);
  assert.equal(said.limited.ledger[0].price_usd,0.06);
  assert.equal(said.limited.ledger[0].profile,'ag-'+'c'.repeat(32));
  assert.match(said.limited.ledger[0].openai,/HTTP 429/);

  // A content refusal is never sent on; OpenAI's own answer comes back as it was.
  assert.equal(said.refused.gemini_calls,0);
  assert.equal(said.refused.result.success,false);
  assert.match(said.refused.result.error,/moderation_blocked/);
  // An image from OpenAI, and a failure Gemini would not fix, stay OpenAI's.
  assert.equal(said.ok.gemini_calls,0);
  assert.equal(said.ok.result.provider,'openai-codex');
  assert.equal(said.bad_input.gemini_calls,0);
  assert.equal(said.bad_input.result.error_type,'invalid_image_input');
  // No ChatGPT sign-in is OpenAI out.
  assert.equal(said.signed_out.gemini_calls,1);
  assert.equal(said.signed_out.result.success,true);
  // An edit of a given image is OpenAI's only.
  assert.equal(said.edit.gemini_calls,0);
  assert.equal(said.edit.result.success,false);

  // The month's ledger at the cap: Gemini is not called and the error names the cap.
  assert.equal(said.capped.gemini_calls,0);
  assert.equal(said.capped.result.error_type,'monthly_cap_reached');
  assert.match(said.capped.result.error,/monthly cap of \$0\.15/);
  assert.equal(said.capped.ledger.length,2);
  assert.equal(said.server_error.gemini_calls,0);
  assert.equal(said.server_error.result.error_type,'monthly_cap_reached');
  // A new month starts from nothing; a timeout is OpenAI out.
  assert.equal(said.new_month.gemini_calls,1);
  assert.equal(said.new_month.result.success,true);
  // A Gemini call Google refused is released and counts nothing: the month holds the new month's one image only.
  assert.equal(said.gemini_down.gemini_calls,1);
  assert.equal(said.gemini_down.result.success,false);
  assert.match(said.gemini_down.result.error,/Gemini returned HTTP 500/);
  assert.equal(said.gemini_down.lines.at(-1).released,said.gemini_down.ledger.at(-1).id);
  assert.equal(said.gemini_down_spent,0.06);
  // A ledger that cannot be written: Google is never asked.
  assert.equal(said.unwritable.gemini_calls,0);
  assert.equal(said.unwritable.result.error_type,'io_error');
  // A price of zero is not taken; a month with no cap spends nothing.
  assert.equal(said.zero_price,0.06);
  assert.equal(said.zero_price_no_cap.gemini_calls,0);
  assert.equal(said.zero_price_no_cap.result.error_type,'monthly_cap_reached');
  // An unreadable ledger line stops the fallback and names the line.
  assert.equal(said.unreadable.gemini_calls,0);
  assert.equal(said.unreadable.result.error_type,'ledger_unreadable');
  assert.match(said.unreadable.result.error,/line \d+ of .*ledger\.jsonl/);
  // A record cut short of its newline gets the next reservation on a line of its own, and both are counted (#3716).
  assert.equal(said.after_cut.result.success,true);
  assert.deepEqual(said.after_cut_raw.slice(0,2).map(line=>JSON.parse(line).price_usd),[0.06,0.06]);
  assert.equal(said.after_cut_spent,0.12);
  // An earlier month's broken line does not stop this month; a broken line of this month does.
  assert.equal(said.old_broken.gemini_calls,1);
  assert.equal(said.old_broken.result.success,true);
  assert.equal(said.this_broken.gemini_calls,0);
  assert.equal(said.this_broken.result.error_type,'ledger_unreadable');
  // A ledger that is not UTF-8 answers ledger_unreadable and asks Google for nothing.
  assert.equal(said.not_utf8.gemini_calls,0);
  assert.equal(said.not_utf8.result.error_type,'ledger_unreadable');
  // With no Gemini key there is no fallback, and the error says so.
  assert.equal(said.no_key.gemini_calls,0);
  assert.equal(said.no_key.result.error_type,'auth_required');
  assert.match(said.no_key.result.error,/GEMINI_API_KEY/);
  assert.equal(said.openai_calls,20);
 } finally { rmSync(dir,{recursive:true,force:true}); }
});
