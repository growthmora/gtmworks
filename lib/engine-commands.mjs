import { roleAtLeast } from './member-roles.mjs';
// The commands gate (ADR 0046 item 5, #1490): every built-in command of the pinned Engine's chat socket, with the Role
// that may run it in a private Conversation, by the rule of vault decision 0111:
//
// - `writer`: whoever writes in the Conversation (a Contributor and up; a Viewer has no box);
// - `manager`: a Manager or an Administrator;
// - `administrator`: an Administrator only (`members.role = 'owner'`);
// - `nobody`: refused for everyone, an Administrator included: it breaks gtmworks, spends money, or sends data out of
//   the install (`why` says which);
// - `locked`: hidden from everyone until its own group opens the lock (`group`), as a setting family gtmworks refuses
//   today stays held (lib/agent-toolsets.mjs managedSettings).
//
// The Engine's commands socket (`commands.catalog`, docs/engine-probes/conversation-socket.md section 5) runs them without
// passing through the Agent, so the plugin's gate never sees them: this file is their gate. A command with no entry here
// is neither listed nor run; a name an earlier release had stays, so that typing it is still answered.
// tests/engine-commands.test.mjs fails while the pinned Engine's catalogue
// (docs/engine-probes/conversation-socket/commands.json, written by the probe at each pin bump) holds a command this
// file does not. A Skill of the Agent, and a command a plugin adds, are open to whoever writes. A quick command of the
// profile's own configuration (the catalogue's "User commands") has no entry, so it is neither listed nor run.
//
// `sub` gives a subcommand a Role of its own (`/skills approve`), and its own `team` below: the first word after the command, else the command's.
// The first word is read once, by `spaced`, for every command: each control character and each Unicode space, whichever stands
// before the command, before the word or after it, is a space, and letter case does not count. The words the Engine gets are
// the ones read here, so the two never take another first word. `shell`: the Engine reads this command's words as a shell
// does (/journey: quotes, and options before the subcommand), so a subcommand counts wherever it stands and however it is quoted.
// What /loop and /heartbeat repeat, when it is a command, is checked as that command typed in the same chat (`repeated`).
// `why` is the reason for a `nobody` or a narrower Role, as the pull request of #1490 lists them:
//   install: it updates, restarts or reconfigures the Engine itself, which gtmworks runs;
//   money: it opens Nous's billing or its account, or spends on calls of its own (/hatch's image calls);
//   outside: it sends the Conversation, a profile or the install's data out of the install;
//   session: it moves this Conversation off the session gtmworks keeps for it;
//   others: it reads or changes other people's Conversations on the same Agent;
//   board: it makes Cards outside gtmworks's board, which keeps who made them;
//   terminal: it acts on Hermes's own terminal or window, which a gtmworks page is not;
//   engine: it reads the install's internals (its configuration, logs, version, network);
//   everyone: it acts on every Conversation of the Agent at once, or keeps running on its own (it spends);
//   agent: it changes the Agent for everyone who talks to it;
//   spend: it decides what each Turn of the Conversation costs (#5604, ADR 0111).
// The groups of a `locked` command are the spec's (#1460): `approvals`, `model` and `context` (the heading after this one,
// "Controlling an Agent while it works", groups 8, 9, 11 and 12), `tools` (the held toolsets and plugins), `learning`
// (the held write approvals, ADR 0062's second record), `screen` (the held Screen), `workSandbox` (group 21's lock: git
// and the terminal inside the Work sandbox), `voice` (group 4), `actingOnMessage` (group 6, which builds Branch on the
// socket's own methods) and `gateway` (a command the pinned Engine runs on its messaging gateway only, never on a socket
// session; none at this pin, and tests/engine-commands.test.mjs fails when the socket's catalogue lists one).
//
// `team` says whether a command open to a Role is also run in an Agent's Team chat (#4476, ADR 0090), the one chat its whole
// team reads. The Role is the same in both; this only takes away. `fits`, or why it does not:
//   shared: it rewrites, takes back or renames what every Member reads;
//   running: it goes into the Turn that runs, or waits behind it, which another Member may have asked for;
//   run: its message works only when sent as it was typed, and a Team chat's message goes under its writer's name;
//   refused: the Engine does not run it on a Bot Chat (docs/engine-probes/team-chat-viewer.md, question 6);
//   empty: the Engine refuses its useful forms on a Bot Chat, and what is left answers nothing (the same question);
//   control: it opens a control beside the box, which a Team chat has none of (`control`, below).
// A command open to a Role that says nothing here is not listed in a Team chat, and tests/engine-commands.test.mjs fails.
// A goal and a loop keep the Agent working in the shared chat by themselves, and fit it since its shelf shows them to every
// Member and ends them (#5069, ADR 0097).
// One closed to everyone needs no word: it is closed there too.
//
// `control` (#5604): the command stands for a control beside the box of a person's own private Conversation, and is never run on the
// Engine. Typed alone it opens the control; with words after it, it is refused with the line that points there. No control is
// drawn in a Team chat, in a chat not sent yet or in another person's Conversation, so there it is neither listed nor opened.

/** @typedef {'writer'|'manager'|'administrator'|'nobody'} OpenRole */
/** @typedef {{role:OpenRole,why?:string}|{role:'locked',group:string}} CommandRole */
/** @typedef {'fits'|'shared'|'running'|'run'|'refused'|'empty'|'control'} TeamFit */
/** @typedef {CommandRole&{sub?:Record<string,CommandRole&{team?:TeamFit}>,team?:TeamFit,shell?:true,control?:true}} CommandEntry */

/** @type {Readonly<{role:'writer'}>} */ const writer=Object.freeze({role:'writer'});
/** @param {string} why @returns {CommandRole} */ const nobody=why=>({role:'nobody',why});
/** @param {string} why @returns {CommandRole} */ const manager=why=>({role:'manager',why});
/** @param {string} why @returns {CommandRole} */ const administrator=why=>({role:'administrator',why});
/** @param {string} group @returns {CommandRole} */ const locked=group=>({role:'locked',group});

/** @type {Readonly<Record<string,CommandEntry>>} */
export const commandRoles=Object.freeze({
 // Session
 '/new':nobody('session'),
 '/clear':nobody('session'),
 '/redraw':nobody('terminal'),
 '/history':{...writer,team:'refused'},
 '/save':locked('workSandbox'),
 '/retry':{...writer,team:'shared'},
 '/prompt':nobody('terminal'),
 '/undo':{...writer,team:'shared'},
 '/rewind':nobody('terminal'),
 '/title':{...writer,team:'shared'},
 '/handoff':nobody('outside'),
 '/branch':locked('actingOnMessage'),
 '/worktree':locked('workSandbox'),
 '/compress':locked('context'),
 '/rollback':locked('workSandbox'),
 '/snapshot':nobody('install'),
 // Hermes v1's one name for /snapshot, /export and /import: it takes an Agent out of the install as a file, and puts the
 // Engine's own state back.
 '/backup':nobody('outside'),
 // Hermes v1: this chat gets no reply until it is written again, for everyone who writes here. Hidden until it is decided.
 '/mute':nobody('session'),
 // Hermes v1: it drops a Turn a restart of the Engine left half done, so the messages waiting behind it run. Hidden like the
 // others new in that release until it is decided.
 '/discard':nobody('session'),
 '/stop':{...manager('everyone'),team:'refused'},
 // The Pause of the Company's Agents (#5938, ADR 0105), answered by gtmworks itself: the Engine's own would stop every Company on it, and
 // name nobody.
 '/pause':{...manager('everyone'),team:'fits'},
 '/bg':{...writer,team:'refused'},
 '/btw':{...writer,team:'refused'},
 '/agents':{...writer,team:'refused'},
 '/journey':{...writer,team:'refused',shell:true,sub:{delete:manager('agent'),edit:manager('agent')}},
 '/queue':{...writer,team:'running'},
 '/steer':{...writer,team:'running'},
 // A gate is a command line the Engine runs on its own machine after each Turn of the goal, asking nobody. A goal that holds
 // one from before has it removed by gtmworks (lib/engine/turns/goal-gates.mjs).
 '/goal':{...writer,team:'fits',sub:{gate:nobody('install')}},
 '/heartbeat':{...manager('everyone'),team:'fits'},
 '/refine':{...writer,team:'fits'},
 '/review':locked('workSandbox'),
 '/loop':{...manager('everyone'),team:'fits'},
 '/plan':{...writer,team:'fits'},
 '/moa':{...writer,team:'run'},
 '/subgoal':{...writer,team:'fits'},
 '/status':locked('context'),
 '/egress':{...administrator('engine'),team:'refused'},
 // What fills the chat's context (the Engine's own count, `all` with each Skill and toolset): it reads this session alone.
 // The other commands of the context group stay locked.
 '/context':{...writer,team:'fits'},
 '/resume':nobody('session'),
 '/sessions':nobody('others'),
 // Configuration
 '/export':nobody('outside'),
 '/import':nobody('install'),
 '/config':{...administrator('engine'),team:'refused'},
 // Alone, each opens the control beside the box (#5604); the words after it are the control's to pick.
 '/model':{...manager('spend'),control:true,team:'control'},
 '/codex-runtime':locked('model'),
 '/personality':{...manager('agent'),team:'fits'},
 '/statusbar':nobody('terminal'),
 // The battery of the Engine's own machine (agent/battery.py reads it there, for its terminal's status bar): a browser
 // gets no reading of it, and it is the install's, not the person's (#1507).
 '/battery':nobody('engine'),
 '/timestamps':nobody('terminal'),
 '/verbose':nobody('terminal'),
 '/focus':nobody('terminal'),
 '/footer':nobody('terminal'),
 '/yolo':locked('approvals'),
 '/approvals':locked('approvals'),
 '/reasoning':{...manager('spend'),control:true,team:'control'},
 '/fast':locked('model'),
 '/skin':nobody('terminal'),
 '/indicator':nobody('terminal'),
 '/voice':locked('voice'),
 '/wake':locked('voice'),
 '/busy':nobody('session'),
 '/autoprune':{...administrator('others'),team:'fits'},
 // Info
 '/whoami':{...writer,team:'fits'},
 '/profile':{...administrator('engine'),team:'fits'},
 '/diff':locked('workSandbox'),
 '/help':{...writer,team:'fits'},
 '/palette':nobody('terminal'),
 '/usage':locked('context'),
 // Hermes v1's one name for /subscription and /topup.
 '/billing':nobody('money'),
 '/subscription':nobody('money'),
 '/login':nobody('money'),
 '/topup':nobody('money'),
 '/insights':locked('context'),
 // On a Bot Chat the Engine lists the messaging platforms and refuses to pause one (the probe's question 6).
 '/platforms':{...administrator('engine'),team:'fits',sub:{pause:{...administrator('engine'),team:'refused'},resume:{...administrator('engine'),team:'refused'}}},
 '/copy':nobody('terminal'),
 '/paste':nobody('terminal'),
 '/image':nobody('terminal'),
 '/update':nobody('install'),
 '/version':{...administrator('engine'),team:'fits'},
 '/debug':nobody('outside'),
 // Tools & Skills
 '/tools':locked('tools'),
 '/toolsets':locked('tools'),
 '/skills':{...writer,team:'empty',sub:{
  ...Object.fromEntries(['install','uninstall','update','reset','tap','snapshot','pending','approve','reject','diff'].map(sub=>[sub,manager('agent')])),
  publish:nobody('outside'),approval:locked('learning'),
  // The Engine's other names for approve, reject and approval (hermes_cli/write_approval_commands.py).
  apply:manager('agent'),deny:manager('agent'),drop:manager('agent'),mode:locked('learning')}},
 '/memory':{...manager('agent'),team:'fits',sub:{approval:locked('learning'),mode:locked('learning')}},
 '/bundles':{...writer,team:'fits'},
 // The mascot is drawn only by Hermes's terminal status bar and Desktop's own window (`cli_only`; Desktop's floating pet
 // draws `pet.info`'s sprite itself), and adopting one writes the profile's `display.pet` for everyone and fetches it
 // from the petdex gallery; hatching one makes it with image calls, which spend (#1507).
 '/pet':nobody('terminal'),
 '/hatch':nobody('money'),
 '/learn':{...writer,team:'fits'},
 '/init':locked('workSandbox'),
 '/cron':{...manager('everyone'),team:'fits'},
 '/suggestions':{...writer,team:'empty'},
 '/blueprint':{...writer,team:'fits'},
 '/curator':{...manager('agent'),team:'fits'},
 '/kanban':nobody('board'),
 // Hermes v1 reloads the Skills and the Apps by `/reload skills` and `/reload mcp`; each keeps the Role its own name had.
 '/reload':{...administrator('engine'),team:'refused',sub:{skills:writer,mcp:locked('tools')}},
 '/reload-mcp':locked('tools'),
 '/reload-skills':{...writer,team:'refused'},
 '/mcp':locked('tools'),
 '/browser':locked('screen'),
 '/plugins':locked('tools'),
 // Exit
 '/quit':nobody('session'),
 // TUI
 '/density':nobody('terminal'),
 '/logs':{...administrator('engine'),team:'refused'},
 '/mouse':nobody('terminal'),
 // Named by spec #1460 but not on the pinned Engine's socket: the Engine's messaging gateway has it (gateway_only), so
 // the catalogue a socket reads never lists it. Kept so a later Engine that offers it finds its Role here.
 '/restart':nobody('install'),
});

// The commands with nothing to act on in a chat not sent yet (#4828): each works on a message, a Turn or a title that a new
// chat does not have (/refine: the Skill its Turns used), so "/" leaves them out there, and one typed by hand is refused
// with that reason. The first message sent, they are offered as everywhere.
const needsMessages=new Set(['/undo','/retry','/steer','/queue','/title','/history','/refine','/model','/reasoning']);

// The least Member Role each open Role needs (lib/member-roles.mjs: 'owner' is the Administrator).
/** @type {Record<OpenRole,import('./member-roles.mjs').Role|null>} */
const least={writer:'contributor',manager:'manager',administrator:'owner',nobody:null};
/** @param {unknown} person @param {CommandRole} role */
const reaches=(person,role)=>{
 if(role.role==='locked') return false;
 const need=least[role.role];
 return need!==null&&roleAtLeast(person,need);
};

/** Which chat is asked about: a private Conversation, one with no message sent yet (`fresh`), or an Agent's Team chat
 * (`team`), where a command also has to fit; `others`: another person's Conversation, which an Administrator writes in.
 * @typedef {{team?:boolean,fresh?:boolean,others?:boolean}} CommandPlace */
/** Why a command the Role may run is not run in this chat, null when it is. A subcommand's own word on the Team chat goes
 * before its command's. @param {string} name @param {{team?:TeamFit,control?:true}} entry @param {CommandPlace} place @param {{team?:TeamFit}} [sub]
 * @returns {'team'|'fresh'|'others'|null} */
const misfit=(name,entry,{team=false,fresh=false,others=false},sub=entry)=>team&&(sub.team??entry.team)!=='fits'?'team':fresh&&needsMessages.has(name)?'fresh':others&&entry.control?'others':null;

/** @typedef {{name:string,description:string,category?:string}} CatalogueCommand */
/** @typedef {{name:string,description:string,usage:number}} CatalogueSkill */
/** `quick`: the names of the profile's own quick commands ("User commands"); `quickAliases`: those of type alias, by
 * name, mapped to the slash command they run. Only aliases are listed or run: a shell quick command is refused.
 * @typedef {{commands:CatalogueCommand[],aliases:Record<string,string>,skills:CatalogueSkill[],plugins:{name:string,description:string}[],quick?:string[],quickAliases?:Record<string,string>}} Catalogue */

/** A command's canonical name in the catalogue (an alias resolved), lower case. @param {Catalogue} catalogue @param {string} name */
const canonical=(catalogue,name)=>{ const lower=name.toLowerCase(); return catalogue.aliases[lower]??lower; };

 /** Whether a name is a command's (the catalogue's, this file's or an alias's) before it is a Skill's or a plugin's.
 * @param {Catalogue} catalogue @param {Set<string>} builtIn @param {string} name */
const taken=(catalogue,builtIn,name)=>{ const lower=name.toLowerCase(); return builtIn.has(lower)||Object.hasOwn(commandRoles,lower)||Object.hasOwn(catalogue.aliases,lower)||!!catalogue.quick?.includes(lower); };

/**
 * What a person of `role` gets when they type "/" in their private Conversation, or in a Team chat (`place`): the built-in commands their Role
 * allows, the Agent's Skills and the plugins' commands, each in its own group, in the catalogue's order. A command the
 * catalogue holds and this file does not is left out, as is a locked one and one above the Role. A Viewer gets nothing.
 * In a chat not sent yet (`place`), one with nothing to act on there is left out too.
 * @param {unknown} role @param {Catalogue} catalogue @param {CommandPlace} [place]
 * @returns {{commands:CatalogueCommand[],skills:CatalogueSkill[],plugins:{name:string,description:string}[]}}
 */
export function commandsFor(role,catalogue,place={}) {
 if(!reaches(role,writer)) return {commands:[],skills:[],plugins:[]};
 const builtIn=new Set(catalogue.commands.map(command=>command.name.toLowerCase()));
 // The profile's alias quick commands (#3707): another name for a command this Role may run. A shell quick command
 // (or an alias of a held one) is neither listed nor run.
 const quickCommands=Object.entries(catalogue.quickAliases??{}).flatMap(([name,target])=>{
  if(builtIn.has(name)||Object.hasOwn(commandRoles,name)||Object.hasOwn(catalogue.aliases,name)) return [];
  const resolved=typedCommand(role,name,catalogue,place);
  return resolved.kind==='command'||resolved.kind==='help'||resolved.kind==='whoami'||resolved.kind==='pause'?[{name,description:`alias → ${target}`}]:[];
 });
 return {
  commands:[...catalogue.commands.filter(command=>{ const name=command.name.toLowerCase(); const entry=commandRoles[name]; return !!entry&&reaches(role,entry)&&!misfit(name,entry,place); }),...quickCommands],
  // A Skill or a plugin's command named like a command this file names, or like an alias, is run as that command when
  // typed (typedCommand), so it is not listed as itself.
  skills:catalogue.skills.filter(skill=>!taken(catalogue,builtIn,skill.name)),
  plugins:catalogue.plugins.filter(plugin=>!taken(catalogue,builtIn,plugin.name)),
 };
}

/** Whether a person of `role` runs this built-in command: what a button that does the same asks (a Team chat's Resume, #5069).
 * @param {unknown} role @param {string} name */
export const mayRun=(role,name)=>Object.hasOwn(commandRoles,name)&&reaches(role,commandRoles[name]);

/** gtmworks's own `/help`: what this person may use here, never the Engine's whole list.
 * @param {unknown} role @param {Catalogue} catalogue @param {CommandPlace} [place] */
export function helpWords(role,catalogue,place={}) {
 const listed=commandsFor(role,catalogue,place);
 return [...listed.commands,...listed.skills,...listed.plugins].map(each=>`${each.name}${each.description?` · ${each.description}`:''}`).join('\n');
}

/** Who may run a command refused to a person: 'writer' (whoever writes here), 'manager' (Managers and Administrators),
 * 'administrator', 'nobody', or 'hidden' for a locked one, which is not named as anyone's; 'team' for one the person may
 * run in a private Conversation and nobody runs in a Team chat; 'fresh' for one they may run once the chat holds a message
 * for it to act on; 'others' for one they run in their own Conversations alone; 'control' for words after a command whose
 * control picks them.
 * @typedef {'writer'|'manager'|'administrator'|'nobody'|'hidden'|'team'|'fresh'|'others'|'control'} RefusedFor */

// The commands gtmworks answers itself rather than the Engine: `/help`, what this person may use, never the Engine's whole
// list; and `/whoami` (#1502), who they are here and what their Role lets them run: the Engine's own answer describes its
// socket's client ("cli (local terminal) … unrestricted", probe line 17.21), which a person in gtmworks never is.
// And `/pause` (#5938), which pauses the Company's Agents as the Agents page does (lib/agent-pauses.mjs).
/** @type {Readonly<Record<string,'help'|'whoami'|'pause'>>} */
const ownAnswers=Object.freeze({'/help':'help','/whoami':'whoami','/pause':'pause'});

/** A message as its words are read, here and by the Engine: each control character and each Unicode space is a space, but a
 * line break and a tab, which both read as one and a text of several lines keeps. @param {unknown} text */
const spaced=text=>String(text).replace(/\r\n/g,'\n').replace(/(?![\n\t])[\s\p{Cc}]/gu,' ').trim();

/** Whether a message begins as a command does, read as `typedCommand` reads it; its first word. @param {unknown} text */
export const beginsCommand=text=>/^\/\w/.test(spaced(text));
/** @param {unknown} text */
export const firstWord=text=>spaced(text).split(/\s/)[0];

/** The Role the words after a command need: its subcommand's own, else the command's. @param {CommandEntry} entry @param {string} arg
 * @returns {CommandRole&{team?:TeamFit}} */
const roleOfWords=(entry,arg)=>{
 const {sub}=entry; if(!sub) return entry;
 const words=arg.toLowerCase().split(/\s+/);
 const named=entry.shell?words.map(word=>word.replace(/["'\\]/g,'')).find(word=>Object.hasOwn(sub,word)):words[0];
 return named!==undefined&&Object.hasOwn(sub,named)?sub[named]:entry;
};

const repeats=new Set(['/loop','/heartbeat']);
// An interval in front of what is repeated, as the Engine takes it (hermes_cli/loops.py parse_loop_args, heartbeat.py).
// Python's digits are every script's (the Arabic five before `m`), and its letters without case take `ſ` for `s`, as `iu` does, and `İ` and `ı` for `i`.
const interval=/^(?:every\s+)?(?:(?=\p{Nd})(?:\p{Nd}+h)?(?:\p{Nd}+m)?(?:\p{Nd}+s)?\s+|\p{Nd}+(?:\.\p{Nd}+)?\s*(?:s|secs?|seconds?|m|m[iİı]ns?|m[iİı]nutes?|h|hrs?|hours?|d|days?)\s+)?/iu;
/** The command /loop or /heartbeat repeats, null when it repeats words: what is left after its options and its interval,
 * taken off in the Engine's order. The Engine runs "//goal" and "/ goal" there as /goal. @param {string} arg */
const repeated=arg=>{
 let words=arg;
 for(const flag of ['forever','later']) words=words.replace(new RegExp(`(?:^|\\s)--${flag}(?=\\s|$)`,'g'),' ').trim();
 words=words.replace(/\s--times\s+\S+/,'').replace(/\s--until\s[\s\S]*$/,'').trim().replace(interval,'');
 return words.startsWith('/')?words.replace(/^\/[/\s]*/,'/'):null;
};

/** A command's answer as this Role may read it. /context names the chat's model and Provider, which whoever may not pick
 * them does not read (#5604, ADR 0111 point 4); its "Provider: auto" is left out for everyone, as the pinned Engine prints
 * it whatever Provider the chat runs on (gateway/session_tui_reads.py). @param {string} role @param {string} name
 * @param {string} output */
export const readableBy=(role,name,output)=>{
 if(name!=='/context') return output;
 const said=output.replace(/^Provider: auto(?:\n|$)/m,'');
 return roleAtLeast(role,'manager')?said:said.replace(/^(?:Model|Provider): .*(?:\n|$)/gm,'');
};

/**
 * The answer to a message a person of `role` sends that begins with "/": not a command (`none`: it is sent as words, as
 * the approved design sends "/brunch"); a built-in command to run, a Skill, a plugin's command; gtmworks's own `/help`
 * or `/whoami`; or refused, with who may run it. A command the catalogue lists that this file has no Role for is refused as hidden.
 * Checked again on the server before anything is run: the page's own list is never trusted. The Role is read before whether
 * the command fits the chat (`place`), so a person is told who may run it first. `alias`: an alias quick command is resolved once.
 * @param {unknown} role @param {string} text @param {Catalogue} catalogue @param {CommandPlace&{alias?:boolean}} [place]
 * @returns {{kind:'none'}|{kind:'command'|'skill'|'plugin'|'help'|'whoami'|'pause'|'control',name:string,arg:string}|{kind:'refused',name:string,who:RefusedFor}}
 */
export function typedCommand(role,text,catalogue,{alias:resolves=true,...place}={}) {
 const found=/^\/([\w][\w.-]*)(?:\s+([\s\S]*))?$/.exec(spaced(text));
 if(!found) return {kind:'none'};
 const name=canonical(catalogue,`/${found[1]}`); const arg=(found[2]??'').trim();
 // An alias quick command names a built-in command and optional fixed words; resolve it once and check the target by
 // the Role rules, so a held or refused command stays out of reach through another name.
 const alias=resolves&&catalogue.quickAliases&&Object.hasOwn(catalogue.quickAliases,name)?catalogue.quickAliases[name]:undefined;
 if(alias!==undefined) {
  if(alias.startsWith(`/${name.slice(1)}`)) return {kind:'refused',name,who:'hidden'};
  const expanded=`${alias}${arg?` ${arg}`:''}`;
  const target=typedCommand(role,expanded,catalogue,{...place,alias:false});
  return target.kind==='none'?{kind:'refused',name,who:'hidden'}:target;
 }
 const builtIn=catalogue.commands.some(command=>command.name.toLowerCase()===name);
 const entry=commandRoles[name];
 if(builtIn||entry) {
  // One the pinned Engine does not list on its socket (/restart is its gateway's): a command refused for everyone
  // still says so; any other is hidden.
  if(!entry||!builtIn) return {kind:'refused',name,who:entry?.role==='nobody'?'nobody':'hidden'};
  const needed=roleOfWords(entry,arg);
  if(!reaches(role,needed)) return {kind:'refused',name,who:needed.role==='locked'?'hidden':needed.role};
  const who=misfit(name,entry,place,needed);
  if(who) return {kind:'refused',name,who};
  if(entry.control) return arg?{kind:'refused',name,who:'control'}:{kind:'control',name,arg};
  // What it repeats is run with nobody asked again, so it is asked for now, and refused with that command's own answer.
  const inner=repeats.has(name)?repeated(arg):null;
  const repeatedAs=inner===null?null:typedCommand(role,inner,catalogue,{...place,alias:resolves});
  if(repeatedAs?.kind==='control') return {kind:'refused',name:repeatedAs.name,who:'control'};
  // The Engine would run its own /pause there, which stops every Company on it.
  if(repeatedAs?.kind==='pause') return {kind:'refused',name:'/pause',who:'nobody'};
  return repeatedAs?.kind==='refused'?repeatedAs:{kind:ownAnswers[name]??'command',name,arg};
 }
 // A profile's quick command runs a shell command of its configuration: never from here, nor a Skill's or a plugin's of
 // its name, which the Engine could run as the quick command (and which "/" does not list).
 if(catalogue.quick?.includes(name)) return {kind:'refused',name,who:'hidden'};
 // A Viewer writes nothing: a Skill or a plugin's command is whoever writes'.
 const skill=catalogue.skills.find(each=>each.name.toLowerCase()===name);
 if(skill) return reaches(role,writer)?{kind:'skill',name:skill.name,arg}:{kind:'refused',name,who:'writer'};
 const plugin=catalogue.plugins.find(each=>each.name.toLowerCase()===name);
 if(plugin) return reaches(role,writer)?{kind:'plugin',name:plugin.name,arg}:{kind:'refused',name,who:'writer'};
 return {kind:'none'};
}

/** What can follow a command, as the Engine completes it (`complete.slash`, docs/engine-probes/conversation-socket.md
 * part 14, lines 21.x): `text` is the value that takes the place of the words from `from` on, `description` its line.
 * @typedef {{text:string,description:string}} CommandArgument */

/**
 * The arguments a person of `role` is offered after a command they typed at the start of the message (#1509, A38):
 * only after a built-in command their Role runs, and only each argument that, picked, leaves a command they may still
 * run (`/skills ` offers `approve` to a Manager, never to a Contributor). gtmworks's own `/help` and `/whoami` take none.
 * `typed` is the message up to the caret; `from` where the Engine's completion replaces it. A Skill's or a plugin's
 * command gets none: the Engine completes another Skill after a Skill, which "/" already offers.
 * @param {unknown} role @param {string} typed @param {Catalogue} catalogue @param {{items:CommandArgument[],from:number}} completed
 * @param {CommandPlace} [place]
 * @returns {CommandArgument[]}
 */
export function argumentsFor(role,typed,catalogue,{items,from},place={}) {
 const found=/^\/[\w][\w.-]*\s/.exec(String(typed));
 if(!found||from<found[0].length||from>typed.length) return [];
 if(catalogue.quickAliases&&Object.hasOwn(catalogue.quickAliases,canonical(catalogue,`/${/^\/([\w][\w.-]*)/.exec(String(typed))?.[1]??''}`))) return [];
 const head=typedCommand(role,found[0].trim(),catalogue,place);
 if(head.kind!=='command') return [];
 const seen=new Set();
 return items.filter(item=>{
  const text=String(item.text).trim();
  if(!text||/\s/.test(text)||seen.has(text)) return false;
  seen.add(text);
  const kept=typedCommand(role,`${typed.slice(0,from)}${text}`,catalogue,place);
  return kept.kind==='command'&&kept.name===head.name;
 });
}
