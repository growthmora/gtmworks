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
// A command server's keys (#1021, ADR 0038) are saved in the Agent profile's own secrets under `GTMW_KEY_…`, and the
// server entry's env holds only the `${…}` reference. The ssh client carries the values in its own environment, sshd
// passes only names beginning `GTMW_KEY_` (sandbox/sshd_config), and the remote command maps each one to the name the
// server reads and unsets the prefixed one before `exec`: the same way the Engine's ssh terminal passes secrets on. No
// value is ever written in the command line.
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
// The name a key's value is saved under in the profile's own secrets: the server and the key's own name, so two servers
// never share one, and the key's name is read back from it. An underscore is doubled and a hyphen becomes one, so the
// Test probe's `odoo_probe` and a real `odoo-probe` never share a namespace (#1021, #1037).
/** @param {string} server */
export const sandboxSecretPrefix=server=>`${sandboxKeyPrefix}${server.replaceAll('_','__').replace(/[^a-z0-9]/gi,'_').toUpperCase()}__`;
/** @param {string} server @param {string} name */
export const sandboxSecretName=(server,name)=>`${sandboxSecretPrefix(server)}${name}`;
// A value is any text with no NUL; an empty one would be read by the Engine as the reference being unset (#1021).
const keyValueOk=value=>typeof value==='string'&&value.length>0&&!value.includes('\u0000');
const keyCount=20;
// The key rows the Owner types: a name and its value, no duplicates. Refused before the Engine is asked.
/** @param {unknown} keys @returns {keys is {name:string,value:string}[]} */
export function sandboxKeyRowsOk(keys) {
 return Array.isArray(keys)&&keys.length<=keyCount&&keys.every((key,at)=>key!==null&&typeof key==='object'
  &&sandboxKeyName.test(key.name)&&keyValueOk(key.value)&&keys.findIndex(other=>other?.name===key.name)===at);
}
// The names only, for an entry and its read-back: a name must be one the server can read, and a keyed server needs its key.
/** @param {unknown} names @param {unknown} server @returns {names is string[]} */
const keyNamesOk=(names,server)=>Array.isArray(names)&&names.length<=keyCount&&names.every((name,at)=>sandboxKeyName.test(name)&&names.indexOf(name)===at)&&(!names.length||typeof server==='string'&&profileName.test(server));
// ssh carries a value only in its own environment and is told to send it by name; the names are options before the host.
const hostAt=sandboxRoute.indexOf('--');
const routeHead=sandboxRoute.slice(0,hostAt), routeTail=sandboxRoute.slice(hostAt);
/** @param {string[]} stored */
const routeWith=stored=>[...routeHead,...stored.flatMap(name=>['-o',`SendEnv=${name}`]),...routeTail];

// The Engine's server entry for the Owner's command, run in the sandbox from the Agent's own folder, with its keys'
// values carried by name only and mapped to the names the server reads (#1021).
/** @param {{profile:string,key?:string,command:string,args:string[],keys?:string[]}} given @returns {{command:'ssh',args:string[],env?:Record<string,string>}|null} */
export function sandboxServer({profile,key,command,args,keys=[]}) {
 if(typeof profile!=='string'||!profileName.test(profile)||!sandboxCommandOk(command,args)||!keyNamesOk(keys,key)) return null;
 const stored=/** @type {string[]} */ (keys.map(name=>sandboxSecretName(/** @type {string} */(key),name)));
 const mapped=keys.length?`export ${keys.map((name,at)=>`${name}="\${${stored[at]}}"`).join(' ')}; unset ${stored.join(' ')}; `:'';
 const remote=`builtin cd -- ${workFolder}/${profile} || exit 126; ${mapped}exec ${[command,...args].map(quote).join(' ')}`;
 return {command:'ssh',args:[...routeWith(stored),remote],...(keys.length?{env:Object.fromEntries(stored.map(name=>[name,`\${${name}}`]))}:{})};
}

// The remote command sandboxServer writes, from the same work folder: the optional key mapping, then the Owner's words.
const work=workFolder.replace(/[.*+?^${}()|[\]\\/]/g,'\\$&');
const readBack=new RegExp(`^builtin cd -- ${work}/[a-z0-9][a-z0-9_-]{0,63} \\|\\| exit 126; (.*?)exec ((?:'(?:[^']|'\\\\'')*' ?)+)$`);
// `KEY="\${GTMW_KEY_…__KEY}" …; unset GTMW_KEY_…; ` — every mapped name is one the server reads and its stored one.
const keyClause=/^export ((?:[A-Z_][A-Z0-9_]{0,63}="\$\{GTMW_KEY_[A-Z0-9_]+__[A-Z_][A-Z0-9_]{0,63}\}"(?: )?)+); unset ((?:[A-Z0-9_]+(?: )?)+); $/;
const pairOf=/^([A-Z_][A-Z0-9_]{0,63})="\$\{([A-Z0-9_]+)\}"$/;
// The Owner's command and arguments, read back from a server entry gtmworks wrote, with its key names and never a value;
// null for any other entry (a remote server, or a command that does not run in the sandbox).
/** @param {unknown} server @returns {{command:string,args:string[],keys?:string[]}|null} */
export function sandboxCommandOf(server) {
 const entry=/** @type {{command?:unknown,args?:unknown,env?:unknown}|null} */(server&&typeof server==='object'?server:null);
 if(entry?.command!=='ssh'||!Array.isArray(entry.args)||entry.args.length<2) return null;
 const remote=entry.args.at(-1);
 const route=entry.args.slice(0,-1);
 const found=typeof remote==='string'?remote.match(readBack):null;
 if(!found) return null;
 const words=[...found[2].matchAll(/'((?:[^']|'\\'')*)'/g)].map(word=>word[1].replaceAll("'\\''","'"));
 const [command,...args]=words;
 if(!sandboxCommandOk(command,args)) return null;
 const clause=found[1]?found[1].match(keyClause):null;
 if(found[1]&&!clause) return null;
 const pairs=(clause?clause[1].split(' '):[]).map(one=>one.match(pairOf)?.slice(1));
 if(pairs.some(one=>!one)) return null;
 const keys=pairs.map(one=>/** @type {[string,string]} */(one)[0]);
 if(new Set(keys).size!==keys.length||!pairs.every(one=>/** @type {[string,string]} */(one)[1].endsWith(`__${/** @type {[string,string]} */(one)[0]}`))) return null;
 // The route names exactly these stored keys to ssh, in this order, before the host.
 const stored=pairs.map(one=>/** @type {[string,string]} */(one)[1]);
 const wanted=routeWith(stored);
 if(route.length!==wanted.length||!wanted.every((word,at)=>route[at]===word)) return null;
 const unset=clause?clause[2].split(' '):[];
 if(unset.length!==pairs.length||!pairs.every(one=>unset.includes(/** @type {[string,string]} */(one)[1]))) return null;
 const given=entry.env&&typeof entry.env==='object'&&!Array.isArray(entry.env)?/** @type {Record<string,unknown>} */(entry.env):{};
 const names=Object.keys(given);
 if(names.length!==pairs.length||!pairs.every(one=>given[/** @type {[string,string]} */(one)[1]]===`\${${/** @type {[string,string]} */(one)[1]}}`)) return null;
 return {command,args,...(keys.length?{keys}:{})};
}
