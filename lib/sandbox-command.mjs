// A command MCP server runs in the Company's work sandbox (#459, ADR 0024), never in the Engine's own container (ADR 0018).
//
// The Engine starts a stdio server as a child process of its own (tools/mcp_tool_transport.py). gtmworks therefore never
// hands the Engine the Owner's command: it hands it `ssh`, with the same route, user, port, key and pinned host key the
// terminal backend uses (scripts/engine-managed.yml, scripts/install.sh), and the Owner's command and arguments become
// the one remote command that ssh runs inside the sandbox. The prefix is gtmworks's alone, ssh's options end (`--`) before
// the host, and the Owner's words are one argument after it, each quoted for the sandbox's shell, so nothing an Owner
// types is read by ssh as an option or by a shell as more than one word. The command starts in the Agent's own work
// folder, made by the sandbox's login shell from the same `builtin cd -- <folder>` the terminal backend sends
// (sandbox/work-shell), so a file it writes lands in that Agent's part of the Company's work folder.
//
// A command server's keys (#1021, ADR 0038) are saved base64 in the Agent profile's own secrets under `GTMW_KEY_…`, and
// the server entry's env holds only the `${…}` reference. The ssh client carries the values in its own environment, sshd
// passes only names beginning `GTMW_KEY_` (sandbox/sshd_config), and the remote command starts a helper that decodes them,
// maps each to the name the server reads, removes the prefixed ones and `exec`s the server with that environment: no value
// is ever written in the command line, and a line break or a name like `UID` arrives whole (#1037).
//
// The Engine profile is the only record (ADR 0016, ADR 0021): what the Owner typed is read back from these arguments.

import { workFolder } from './agent-toolsets.mjs';

// The route the terminal backend uses, pinned in the Engine's managed config and seeded by the install: the Engine's own
// key, the known_hosts that holds the sandbox's host key (StrictHostKeyChecking=yes: a swapped sandbox is refused).
export const sandboxRoute=Object.freeze([
 '-T','-i','/opt/data/ssh/id_ed25519',
 '-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile=/opt/data/.ssh/known_hosts',
 '-o','LogLevel=ERROR','-o','ConnectTimeout=10','-o','ServerAliveInterval=30',
 '-p','2222','--','pn@sandbox',
]);

const profileName=/^[a-z0-9][a-z0-9_-]{0,63}$/;
// A command is one program name or path, the way a person types it in a terminal; an argument is any one line of text.
const commandOk=value=>typeof value==='string'&&value.length>0&&value.length<=500&&!/[\s\u0000-\u001f\u007f]/.test(value);
const argOk=value=>typeof value==='string'&&value.length<=2000&&!/[\u0000-\u001f\u007f]/.test(value);

/** @param {string} word */
const quote=word=>`'${word.replaceAll("'","'\\''")}'`;

// Whether the Owner's command and arguments can be run as they were typed.
/** @param {unknown} command @param {unknown} args @returns {args is string[]} */
export function sandboxCommandOk(command,args) {
 return commandOk(command)&&Array.isArray(args)&&args.length<=50&&args.every(argOk);
}

// A key's name is the environment variable the server reads: `[A-Z_][A-Z0-9_]{0,63}` (#1021).
const sandboxKeyName=/^[A-Z_][A-Z0-9_]{0,63}$/;
// The prefix of every name a command server's key is saved under; the sandbox's sshd accepts only these (#1021).
const sandboxKeyPrefix='GTMW_KEY_';
// The name a key's value is saved under in the profile's own secrets: the server, the save's generation and the key's own
// name, so two servers never share one, and the key's name is read back from it. The server is written so that it never
// holds two underscores in a row (`_` becomes `_U`, `-` becomes `_H`), so the `__` after it ends it: no server's names
// start with another's, a Test probe's `odoo_probe_…` is not `odoo-probe`, and a key named `PROBE__TOKEN` on `odoo` is not
// the probe's `TOKEN` (#1021, #1037).
/** @param {string} server */
const sandboxSecretPrefix=server=>`${sandboxKeyPrefix}${server.toUpperCase().replace(/[_-]/g,sign=>sign==='_'?'_U':'_H')}__`;
/** @param {string} server @param {string} name @param {string} [token] */
export const sandboxSecretName=(server,name,token='')=>`${sandboxSecretPrefix(server)}${token?`${token}__`:''}${name}`;
// Whether a stored name is one of this server's keys, of any generation: exactly its prefix, a generation and a key name.
/** @param {string} server @param {string} stored */
export const sandboxSecretOf=(server,stored)=>stored.startsWith(sandboxSecretPrefix(server))&&/^[a-f0-9]{8}__[A-Z_][A-Z0-9_]{0,63}$/.test(stored.slice(sandboxSecretPrefix(server).length));
// The key's own name a stored name of this server holds, the part after its prefix and generation (#1023).
/** @param {string} server @param {string} stored */
export const sandboxKeyNameOf=(server,stored)=>sandboxSecretOf(server,stored)?stored.slice(sandboxSecretPrefix(server).length+10):null;
// A value is any text with no NUL; an empty one would be read by the Engine as the reference being unset (#1021).
const keyValueOk=value=>typeof value==='string'&&value.length>0&&!value.includes('\u0000');
const keyCount=20;
// The key rows the Owner types: a name and its value, given as a file when `file` is true (#1022), no duplicates. Refused
// before the Engine is asked.
/** @param {unknown} keys @returns {keys is {name:string,value:string,file?:boolean}[]} */
export function sandboxKeyRowsOk(keys) {
 return Array.isArray(keys)&&keys.length<=keyCount&&keys.every((key,at)=>key!==null&&typeof key==='object'
  &&typeof key.name==='string'&&sandboxKeyName.test(key.name)&&keyValueOk(key.value)&&(key.file===undefined||typeof key.file==='boolean')
  &&keys.findIndex(other=>other?.name===key.name)===at);
}
// The names only, for an entry and its read-back: a name must be one the server can read, and a keyed server needs its key.
/** @param {unknown} names @param {unknown} server @returns {names is string[]} */
const keyNamesOk=(names,server)=>Array.isArray(names)&&names.length<=keyCount&&names.every((name,at)=>typeof name==='string'&&sandboxKeyName.test(name)&&names.indexOf(name)===at)&&(!names.length||typeof server==='string'&&profileName.test(server));
// ssh carries a value only in its own environment and is told to send it by name; the names are options before the host.
const hostAt=sandboxRoute.indexOf('--');
const routeHead=sandboxRoute.slice(0,hostAt), routeTail=sandboxRoute.slice(hostAt);
/** @param {string[]} stored */
const routeWith=stored=>[...routeHead,...stored.flatMap(name=>['-o',`SendEnv=${name}`]),...routeTail];

// The helper a keyed server starts through: the forwarded values are base64 in the ssh client's environment, decoded only
// here, mapped to the names the server reads, and the server is exec'd with exactly that environment. No value is ever an
// argument, a name like `UID` is no shell variable to assign, and a server key may itself be a prefixed name (#1037). A key
// that did not arrive (an sshd that does not accept it) or is no base64 stops it before the server starts: a server never
// runs with an empty or wrong key (#1037).
//
// A key given as a file (#1022, ADR 0038) is marked `@NAME`: its exact bytes are written into a new file of mode 600, named
// for the key, in a fresh folder of mode 700 under /dev/shm (the sandbox's memory, never /work), and the name holds the
// file's path. The helper then stays as the server's parent, so it can remove the folder when the server ends: it passes
// a stop signal on (held back around the fork, so one that arrives then reaches the server too), waits, removes the folder
// and ends with the server's own status. Its own stdin and stdout are let go,
// so the server alone holds the ssh channel. A folder outlives its server only if the helper itself is killed outright, and
// then goes when the sandbox restarts. The text holds no single quote: it is one quoted word of the remote command.
const helper=`import base64,binascii,os,shutil,signal,sys,tempfile
a=sys.argv[1:];q=a.index("--");p=a[:q];run=a[q+1:]
s={k:os.environ.pop(k) for k in [k for k in os.environ if k.startswith("GTMW_KEY_")]}
pairs=[(p[i],p[i+1]) for i in range(0,len(p),2)]
missing=[name.lstrip("@") for name,ref in pairs if not s.get(ref)]
missing and sys.exit("gtmworks: these keys did not reach the sandbox: "+" ".join(missing))
values={}
for name,ref in pairs:
 try: values[name]=base64.b64decode(s[ref],validate=True)
 except (binascii.Error,ValueError): sys.exit("gtmworks: this key is not as gtmworks saved it: "+name.lstrip("@"))
os.environ.update({name:raw.decode("utf-8","surrogateescape") for name,raw in values.items() if not name.startswith("@")})
files=[name for name in values if name.startswith("@")]
signal.signal(signal.SIGPIPE,signal.SIG_DFL)
files or os.execvpe(run[0],run,os.environ)
stops=(signal.SIGTERM,signal.SIGHUP,signal.SIGINT);child=[]
def stop(n,f): child and os.kill(child[0],n)
signal.pthread_sigmask(signal.SIG_BLOCK,stops)
for n in stops: signal.signal(n,stop)
folder=tempfile.mkdtemp(prefix="gtmw-key-",dir="/dev/shm")
try:
 for name in files:
  path=os.path.join(folder,name[1:]);fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600);data=values[name]
  while data: data=data[os.write(fd,data):]
  os.close(fd);os.environ[name[1:]]=path
 pid=os.fork()
 if pid==0:
  for n in stops: signal.signal(n,signal.SIG_DFL)
  signal.pthread_sigmask(signal.SIG_UNBLOCK,stops)
  try: os.execvpe(run[0],run,os.environ)
  except OSError as e: print("gtmworks: "+run[0]+": "+e.strerror,file=sys.stderr);os._exit(127)
 child.append(pid);signal.pthread_sigmask(signal.SIG_UNBLOCK,stops)
 nul=os.open(os.devnull,os.O_RDWR);os.dup2(nul,0);os.dup2(nul,1);os.close(nul)
 status=os.waitpid(pid,0)[1];child.clear()
finally: shutil.rmtree(folder,ignore_errors=True)
sys.exit(os.WEXITSTATUS(status) if os.WIFEXITED(status) else 128+os.WTERMSIG(status))`;

// The Engine's server entry for the Owner's command, run in the sandbox from the Agent's own folder, with its keys'
// values carried by name only and mapped to the names the server reads (#1021); the keys named in `files` reach it as the
// path of a file that holds the value (#1022). A key in `storedAs` keeps the stored name it already has, of this server
// and that key only, so a rotation writes a new value for the keys it changes alone (#1023).
/** @param {{profile:string,key?:string,command:string,args:string[],keys?:string[],files?:string[],token?:string,storedAs?:Record<string,string>}} given @returns {{command:'ssh',args:string[],env?:Record<string,string>}|null} */
export function sandboxServer({profile,key,command,args,keys=[],files=[],token='',storedAs={}}) {
 if(typeof profile!=='string'||!profileName.test(profile)||!sandboxCommandOk(command,args)||!keyNamesOk(keys,key)) return null;
 if(!Array.isArray(files)||!files.every((name,at)=>keys.includes(name)&&files.indexOf(name)===at)) return null;
 const keptOk=Object.entries(storedAs).every(([name,stored])=>keys.includes(name)&&typeof stored==='string'&&sandboxSecretOf(/** @type {string} */(key),stored)&&stored.endsWith(`__${name}`));
 if(!keptOk||(keys.some(name=>!Object.hasOwn(storedAs,name))&&!/^[a-f0-9]{8}$/.test(token))) return null;
 const stored=/** @type {string[]} */ (keys.map(name=>Object.hasOwn(storedAs,name)?storedAs[name]:sandboxSecretName(/** @type {string} */(key),name,token)));
 const words=[command,...args].map(quote).join(' ');
 const start=keys.length?`exec python3 -c ${quote(helper)} ${keys.flatMap((name,at)=>[files.includes(name)?`@${name}`:name,stored[at]]).join(' ')} -- `:'exec ';
 const remote=`builtin cd -- ${workFolder}/${profile} || exit 126; ${start}${words}`;
 return {command:'ssh',args:[...routeWith(stored),remote],...(keys.length?{env:Object.fromEntries(stored.map(name=>[name,`\${${name}}`]))}:{})};
}

// The remote command sandboxServer writes, from the same work folder: the keyed helper, or the Owner's words alone.
const work=workFolder.replace(/[.*+?^${}()|[\]\\/]/g,'\\$&');
const quoted=`(?:'(?:[^']|'\\\\'')*' ?)+`;
// The unkeyed form is exact: an entry that runs shell steps before exec is no command gtmworks wrote (#1037).
const readBack=new RegExp(`^builtin cd -- ${work}/[a-z0-9][a-z0-9_-]{0,63} \\|\\| exit 126; exec (${quoted})$`);
const keyedBack=new RegExp(`^builtin cd -- ${work}/[a-z0-9][a-z0-9_-]{0,63} \\|\\| exit 126; exec python3 -c '([^']*)' (.*?)-- (${quoted})$`);
const isReference=name=>name.startsWith('GTMW_KEY_');
// The Owner's command and arguments, read back from a server entry gtmworks wrote, with its key names and never a value;
// null for any other entry (a remote server, or a command that does not run in the sandbox).
/** @param {unknown} server @returns {{command:string,args:string[],keys?:string[],files?:string[]}|null} */
export function sandboxCommandOf(server) {
 const read=readCommand(server);
 return read&&{command:read.command,args:read.args,...(read.keys.length?{keys:read.keys}:{}),...(read.files.length?{files:read.files}:{})};
}
// The stored name each key of an entry gtmworks wrote reads, by the key's own name, for the driver alone: a rotation keeps
// the keys it does not change (#1023). Names only, never a value; null for any other entry.
/** @param {unknown} server @returns {Record<string,string>|null} */
export function sandboxKeyRefsOf(server) {
 const read=readCommand(server);
 return read&&Object.fromEntries(read.keys.map((name,at)=>[name,read.stored[at]]));
}
/** @param {unknown} server @returns {{command:string,args:string[],keys:string[],files:string[],stored:string[]}|null} */
function readCommand(server) {
 const entry=/** @type {{command?:unknown,args?:unknown,env?:unknown}|null} */(server&&typeof server==='object'?server:null);
 if(entry?.command!=='ssh'||!Array.isArray(entry.args)||entry.args.length<2) return null;
 const remote=entry.args.at(-1);
 const route=entry.args.slice(0,-1);
 if(typeof remote!=='string') return null;
 const keyed=remote.match(keyedBack);
 const found=keyed?null:remote.match(readBack);
 if(!keyed&&!found) return null;
 if(keyed&&keyed[1]!==helper) return null;
 const words=[...(keyed?keyed[3]:/** @type {RegExpMatchArray} */(found)[1]).matchAll(/'((?:[^']|'\\'')*)'/g)].map(word=>word[1].replaceAll("'\\''","'"));
 const [command,...args]=words;
 if(!sandboxCommandOk(command,args)) return null;
 const tokens=keyed?keyed[2].trim().split(' '):[];
 const pairs=tokens.length%2===0?Array.from({length:tokens.length/2},(_,at)=>tokens.slice(at*2,at*2+2)):[];
 // A key given as a file is marked `@NAME` (#1022).
 if(pairs.some(([name,ref])=>!sandboxKeyName.test(name.replace(/^@/,''))||!isReference(ref))) return null;
 const keys=pairs.map(one=>one[0].replace(/^@/,''));
 const files=pairs.filter(one=>one[0].startsWith('@')).map(one=>one[0].slice(1));
 const stored=pairs.map(one=>one[1]);
 if(new Set(keys).size!==keys.length||new Set(stored).size!==stored.length) return null;
 // The route names exactly these stored keys to ssh, in this order, before the host.
 const wanted=routeWith(stored);
 if(route.length!==wanted.length||!wanted.every((word,at)=>route[at]===word)) return null;
 const given=entry.env&&typeof entry.env==='object'&&!Array.isArray(entry.env)?/** @type {Record<string,unknown>} */(entry.env):{};
 const names=Object.keys(given);
 if(names.length!==pairs.length||!stored.every(name=>given[name]===`\${${name}}`)) return null;
 return {command,args,keys,files,stored};
}
