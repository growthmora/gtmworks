import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { appByKey } from '../lib/app-catalogue.mjs';
import { sandboxServer } from '../lib/sandbox-command.mjs';

// #5145: the one read that ends the test of a server the plugin knows (gtmworks-plugin/app_reach.py), over the plugin's own
// Python with stand-ins for the Engine's modules. The entries are the ones gtmworks writes, the Odoo card's own among them.
const plugin=fileURLToPath(new URL('../lib/engine/gtmworks-plugin',import.meta.url));
const profile=`ag-${'b'.repeat(32)}`;
const entry=(/** @type {string} */ command,/** @type {string[]} */ args)=>sandboxServer({profile,key:'odoo',command,args,keys:['ODOO_API_KEY'],token:'01234567'});
const card=appByKey('odoo')?.preset;
assert.ok(card);
const odoo=entry(card.command,[...card.args]);
/** @param {string} script @param {any} given @returns {any} */
const run=(script,given)=>{
 const ran=spawnSync('python3',['-c',String.raw`
import asyncio, contextlib, importlib.util, json, pathlib, sys, types
def stub(name, **values):
    sys.modules[name] = types.ModuleType(name)
    for key, value in values.items():
        setattr(sys.modules[name], key, value)
given = json.loads(sys.argv[2])
called, closed = [], []
sink = None
class Server:
    _tools = [types.SimpleNamespace(name=name) for name in given.get('tools', ['get_current_context'])]
    @property
    def session(self): return self
    async def call_tool(self, name, arguments):
        called.append(name)
        if given.get('hangs'): await asyncio.sleep(60)
        said = given.get('said')
        return types.SimpleNamespace(is_error=said is not None, content=[types.SimpleNamespace(text=said or 'ok')])
    async def shutdown(self): closed.append(True)
async def connect(name, entry):
    server = Server(); sink.append(server)
    return server
@contextlib.contextmanager
def capture(into):
    global sink
    sink = into
    yield
for name in ('tools', 'tools.mcp', 'hermes_cli'): stub(name)
stub('tools.mcp.handlers', _error_result_text=lambda result: ''.join(one.text for one in result.content))
stub('tools.mcp.manager', _connect_server=connect)
stub('tools.mcp.models', mcp_field=lambda one, snake, camel, default: getattr(one, snake, default))
stub('tools.mcp.runtime', capture_connected_servers=capture, _ensure_mcp_loop=lambda: None, _stop_mcp_loop_if_idle=lambda: None,
     _run_on_mcp_loop=lambda make, timeout: asyncio.run(make()))
stub('hermes_cli.mcp_config', _resolve_mcp_server_config=lambda entry: entry, redact_mcp_probe_text=lambda text: str(text).replace('secret', '***'))
spec = importlib.util.spec_from_file_location('app_reach', pathlib.Path(sys.argv[1]) / 'app_reach.py')
reach = importlib.util.module_from_spec(spec); spec.loader.exec_module(reach)
`+script,plugin,JSON.stringify(given)],{encoding:'utf8',timeout:30000});
 assert.equal(ran.status,0,ran.stderr);
 return JSON.parse(ran.stdout);
};
const asked=(/** @type {any} */ given)=>run(String.raw`
reach.SECONDS = 0.2
print(json.dumps({**reach.reaches('odoo', given['entry']), 'called': called, 'closed': len(closed)}))`,given);

test('the Odoo card\'s server is read from once, and what it says of a failed read is the answer, redacted',()=>{
 assert.deepEqual(asked({entry:odoo}),{reaches:true,called:['get_current_context'],closed:1});
 assert.deepEqual(asked({entry:odoo,said:'Cannot connect to Odoo: secret does not resolve'}),{reaches:false,error:'Cannot connect to Odoo: *** does not resolve',called:['get_current_context'],closed:1});
});

test('no answer in time, or a server that lacks the tool, says nothing against it, and the server is closed all the same',()=>{
 assert.deepEqual(asked({entry:odoo,hangs:true}),{reaches:true,called:['get_current_context'],closed:1});
 assert.deepEqual(asked({entry:odoo,tools:['search_records']}),{reaches:true,called:[],closed:1});
});

test('a server not known here is never started or called, whatever it names its tools',()=>{
 for(const other of [entry('npx',['--yes','some-server']),entry('uvx',['my-mcp-server-odoo']),entry('uvx',['mcp-server-odoo-extra']),entry('python3',['context-server.py','--project','mcp-server-odoo']),entry('uvx',['some-server','--','uvx','mcp-server-odoo']),
  sandboxServer({profile,command:'python3',args:['-c','x','--','mcp-server-odoo']}),{url:'https://crm.example/mcp'},{command:'uvx',args:['mcp-server-odoo']},{command:'ssh',args:[]}]) {
  assert.deepEqual(asked({entry:other}),{reaches:true,called:[],closed:0},JSON.stringify(other));
 }
 for(const named of ['mcp-server-odoo','mcp-server-odoo@latest','mcp-server-odoo==0.8.0']) assert.deepEqual(asked({entry:entry('uvx',[named])}).called,['get_current_context'],named);
 for(const [command,args] of /** @type {[string,string[]][]} */ ([['mcp-server-odoo',[]],['/home/pn/.local/bin/uvx',['--from','mcp-server-odoo==0.9.0','mcp-server-odoo']],['env',['ODOO_URL=https://a.example','uvx','mcp-server-odoo']]])) assert.deepEqual(asked({entry:entry(command,args)}).called,['get_current_context'],command);
 assert.deepEqual(asked({entry:sandboxServer({profile,command:'uvx',args:['mcp-server-odoo']})}).called,['get_current_context'],'without keys');
});
