import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { argumentsFor, commandRoles, commandsFor, mayRun, readableBy, typedCommand } from '../lib/engine-commands.mjs';
import { writesMessage } from '../lib/skill-invocation.mjs';

// The commands gate of ADR 0046 item 5 (#1490), held to the pinned Engine's own catalogue as the probe recorded it
// (docs/engine-probes/conversation-socket/commands.json, written by docs/engine-probes/conversation-socket/run.sh): run
// again at every Engine pin bump, so a command a new Engine adds fails here until it has a Role.
const pinned=JSON.parse(readFileSync(new URL('../docs/engine-probes/conversation-socket/commands.json',import.meta.url),'utf8'));
const catalogue={
 commands:pinned.commands,
 aliases:pinned.aliases,
 skills:[{name:'/launch-report',description:'Write the launch report',usage:4},{name:'/brand-voice-check',description:'Check copy against the brand voice',usage:9}],
 plugins:[{name:'/stockist-sync',description:'Sync the stockists'}],
};
const roles=['viewer','contributor','manager','owner'];
const names=list=>list.map(each=>each.name);

test('every command of the pinned Engine\'s catalogue has a written Role', () => {
 const missing=pinned.commands.map(command=>command.name).filter(name=>!Object.hasOwn(commandRoles,name.toLowerCase()));
 assert.deepEqual(missing,[],`commands with no Role in lib/engine-commands.mjs: ${missing.join(', ')}`);
 // The catalogue is the pinned image's: the snapshot names the image scripts/engine-template.yml pins.
 const template=readFileSync(new URL('../scripts/engine-template.yml',import.meta.url),'utf8');
 assert.ok(template.includes(`image: ${pinned.engine}`),'the commands snapshot is of the pinned Engine image; run the probe again');
});

// A lock's group is its reason: `gateway` says the socket never offers the command, so the pinned catalogue proves it wrong
// when an Engine brings one there (#5549, as v1.1.0 brought /pause).
test('no command locked as the messaging gateway\'s is on the pinned Engine\'s socket', () => {
 const offered=pinned.commands.map(command=>command.name.toLowerCase()).filter(name=>commandRoles[name]?.group==='gateway');
 assert.deepEqual(offered,[],`locked as the gateway's in lib/engine-commands.mjs, and the socket lists them: ${offered.join(', ')}`);
});

test('the ticket\'s named Roles are written as #1490 names them', () => {
 for(const name of ['/update','/restart','/import','/export','/snapshot','/debug','/topup','/subscription','/login','/quit']) assert.equal(commandRoles[name].role,'nobody',name);
 for(const name of ['/yolo','/approvals','/fast','/tools','/plugins','/reload-mcp']) assert.equal(commandRoles[name].role,'locked',name);
 assert.equal(commandRoles['/cron'].role,'manager');
 for(const name of ['/model','/reasoning']) assert.deepEqual(commandRoles[name],{role:'manager',why:'spend',control:true,team:'control'},name);
 // The Pause of the Company's Agents (#5938, ADR 0105): whoever may press it on the Agents page, in a private Conversation and a Team chat.
 assert.deepEqual(commandRoles['/pause'],{role:'manager',why:'everyone',team:'fits'});
 // What fills a chat's context is read by whoever writes in it, in a private Conversation and a Team chat; the commands
 // that change the context or count other chats stay hidden.
 assert.deepEqual(commandRoles['/context'],{role:'writer',team:'fits'});
 for(const name of ['/compress','/status','/usage','/insights']) assert.equal(commandRoles[name].role,'locked',name);
 for(const sub of ['pending','approve','reject','diff']) assert.equal(commandRoles['/skills'].sub?.[sub]?.role,'manager',`/skills ${sub}`);
 assert.equal(commandRoles['/memory'].role,'manager');
 for(const name of ['/help','/steer','/undo','/retry','/queue','/bg','/btw','/agents','/plan','/moa','/bundles','/suggestions','/blueprint','/whoami']) assert.equal(commandRoles[name].role,'writer',name);
 // A command on a held setting family stays hidden (agent-toolsets managedSettings): the write approvals among them.
 assert.equal(commandRoles['/skills'].sub?.approval?.role,'locked');
 assert.equal(commandRoles['/memory'].sub?.approval?.role,'locked');
});

// For each Role, what "/" lists and what a command typed by hand answers.
const expected={
 viewer:{list:[],typed:{'/help':'writer','/cron':'manager','/config':'administrator','/update':'nobody','/model':'manager','/reasoning high':'manager','/fast':'hidden','/launch-report':'writer'}},
 contributor:{typed:{'/help':'help','/steer go left':'command','/cron list':'manager','/skills approve x':'manager','/skills search seo':'command','/config':'administrator','/update':'nobody','/model':'manager','/model x':'manager','/reasoning':'manager','/fast on':'hidden','/launch-report':'skill','/stockist-sync':'plugin'}},
 manager:{typed:{'/cron list':'command','/skills approve x':'command','/memory':'command','/memory approval on':'hidden','/config':'administrator','/update':'nobody','/model':'opens','/reasoning':'opens','/model x':'control','/reasoning high':'control','/fast':'hidden'}},
 owner:{typed:{'/cron list':'command','/config':'command','/version':'command','/update':'nobody','/quit':'nobody','/model':'opens','/reasoning':'opens','/model reset':'control','/reasoning show':'control','/fast':'hidden','/yolo':'hidden','/approvals off':'hidden'}},
};
for(const role of roles) {
 test(`a ${role}: the list "/" gives and the answer to each command typed by hand`, () => {
  const listed=commandsFor(role,catalogue);
  if(role==='viewer') { assert.deepEqual(listed,{commands:[],skills:[],plugins:[]}); }
  else {
   const allowed=names(listed.commands);
   for(const command of pinned.commands) {
    const entry=commandRoles[command.name];
    const reached=entry.role==='writer'||entry.role==='manager'&&role!=='contributor'||entry.role==='administrator'&&role==='owner';
    // A command above the Role is absent from the list and refused when typed, with who can run it.
    assert.equal(allowed.includes(command.name),reached,`${role} ${command.name} listed`);
    const typed=typedCommand(role,command.name,catalogue);
    if(reached) assert.equal(typed.kind,command.name==='/whoami'?'whoami':command.name==='/help'?'help':command.name==='/pause'?'pause':entry.control?'control':'command',`${role} ${command.name} runs (${JSON.stringify(typed)})`);
    else assert.deepEqual(typed,{kind:'refused',name:command.name,who:entry.role==='locked'?'hidden':entry.role},`${role} ${command.name} refused`);
   }
   assert.deepEqual(names(listed.skills),['/launch-report','/brand-voice-check']);
   assert.deepEqual(names(listed.plugins),['/stockist-sync']);
  }
  for(const [text,answer] of Object.entries(expected[role].typed)) {
   const typed=typedCommand(role,text,catalogue);
   if(answer==='opens') assert.deepEqual(typed,{kind:'control',name:text,arg:''},`${role} ${text}`);
   else if(['command','help','skill','plugin'].includes(answer)) assert.equal(typed.kind,answer,`${role} ${text}`);
   else assert.deepEqual(typed.kind==='refused'&&typed.who,answer,`${role} ${text}: ${JSON.stringify(typed)}`);
  }
 });
}

test('a refused-for-everyone command is refused for an Administrator too, and a hidden one is absent and refused for everyone', () => {
 for(const role of roles) {
  const listed=names(commandsFor(role,catalogue).commands);
  for(const [name,entry] of Object.entries(commandRoles)) {
   if(entry.role!=='nobody'&&entry.role!=='locked') continue;
   assert.ok(!listed.includes(name),`${role} lists ${name}`);
   const typed=typedCommand(role,`${name} on`,catalogue);
   assert.equal(typed.kind,'refused',`${role} runs ${name}`);
  }
 }
});

test('an alias is checked as its command, and a command the file has no Role for is neither listed nor run', () => {
 assert.deepEqual(typedCommand('owner','/reset now',catalogue),{kind:'refused',name:'/new',who:'nobody'});
 assert.deepEqual(typedCommand('contributor','/S go left',catalogue),{kind:'command',name:'/steer',arg:'go left'});
 const later={...catalogue,commands:[...catalogue.commands,{name:'/newthing',category:'Session',description:'A later Engine\'s command'}]};
 assert.ok(!names(commandsFor('owner',later).commands).includes('/newthing'));
 assert.deepEqual(typedCommand('owner','/newthing',later),{kind:'refused',name:'/newthing',who:'hidden'});
 // Nor is one whose own group is still locked.
 assert.deepEqual(typedCommand('owner','/yolo',catalogue),{kind:'refused',name:'/yolo',who:'hidden'});
 // One refused for everyone that the socket does not offer (the gateway's /restart) still says nobody runs it here.
 assert.deepEqual(typedCommand('owner','/restart',catalogue),{kind:'refused',name:'/restart',who:'nobody'});
});

test('a Skill or a plugin named like a command the file names, or like an alias, is not listed: typed, it is that command', () => {
 const named={...catalogue,skills:[...catalogue.skills,{name:'/restart',description:'',usage:0},{name:'/reset',description:'',usage:0}],plugins:[...catalogue.plugins,{name:'/pause',description:''},{name:'/reset',description:''}]};
 for(const role of ['contributor','owner']) {
  const listed=commandsFor(role,named);
  assert.deepEqual(names(listed.skills),['/launch-report','/brand-voice-check']);
  assert.deepEqual(names(listed.plugins),['/stockist-sync']);
 }
 assert.equal(typedCommand('owner','/restart',named).kind,'refused');
});

test('words that start with a slash and name no command are sent as words', () => {
 for(const text of ['/brunch on friday','/ hi','hello /help','//x','/agent make a writer']) assert.deepEqual(typedCommand('owner',text,catalogue),{kind:'none'},text);
 assert.deepEqual(typedCommand('contributor','/launch-report for week 2',catalogue),{kind:'skill',name:'/launch-report',arg:'for week 2'});
 // A plugin's command named like a built-in is the built-in's: it keeps the built-in's Role.
 const shadow={...catalogue,plugins:[{name:'/update',description:'A plugin naming itself update'}]};
 assert.ok(!names(commandsFor('owner',shadow).plugins).includes('/update'));
});

test('a name the profile\'s own quick command holds is neither listed nor run, whatever plugin or Skill also has it', () => {
 // The Engine runs a quick command before a plugin's or a Skill's of the same name, so neither is what would run.
 const held={...catalogue,quick:['/report'],plugins:[...catalogue.plugins,{name:'/report',description:'A plugin'}],skills:[...catalogue.skills,{name:'/Report',description:'',usage:0}]};
 for(const role of ['contributor','manager','owner']) {
  const listed=commandsFor(role,held);
  assert.ok(![...names(listed.plugins),...names(listed.skills)].some(name=>name.toLowerCase()==='/report'),role);
  assert.deepEqual(typedCommand(role,'/report march',held),{kind:'refused',name:'/report',who:'hidden'},role);
 }
});

// #1501: the built-ins whose answer is a message sent as the next Turn (the probe's section 5) have what their words
// reference with "@" staged first, as a Skill's are; one that answers with its own words stages nothing.
test('the built-ins that write a message are the ones the pinned Engine answers with one',()=>{
 for(const name of ['/plan','/queue','/learn','/init','/moa']) {
  assert.ok(pinned.commands.some(command=>command.name===name),name);
  assert.equal(writesMessage(name),true,name);
 }
 for(const name of ['/title','/history','/help','/btw']) assert.equal(writesMessage(name),false,name);
});

// #1507: the pinned Engine draws the mascot only in its own terminal's status bar and Desktop's window (`cli_only` in
// hermes_cli/commands.py; Desktop's floating pet draws `pet.info`'s sprite itself), hatches one with image calls, and
// reads the battery of the Engine's own machine (agent/battery.py), which a browser cannot give: each is hidden for
// everyone with its reason, an alias too.
// Hermes v1 put /hatch under /pet and /battery under /statusbar, and runs nothing for a name it retired; one name for the
// backup, the billing and the servers took the place of several (#4864). Each new one is hidden until it is decided.
test('what makes pictures, reads the machine, spends or takes an Agent out is hidden for everyone, under its new name too', () => {
 const why={'/pet':'terminal','/statusbar':'terminal','/backup':'outside','/billing':'money','/discard':'session'};
 for(const name of Object.keys(why)) {
  assert.deepEqual(commandRoles[name],{role:'nobody',why:why[name]},name);
  for(const role of roles) assert.ok(!names(commandsFor(role,catalogue).commands).includes(name),`${role} lists ${name}`);
  assert.deepEqual(typedCommand('owner',`${name} on`,catalogue),{kind:'refused',name,who:'nobody'},name);
 }
 for(const role of roles) assert.ok(!names(commandsFor(role,catalogue).commands).some(name=>name==='/mcp'),role);
 // /reload took in /reload-mcp and /reload-skills, each with the Role its own name had.
 assert.deepEqual(typedCommand('contributor','/reload skills',catalogue),{kind:'command',name:'/reload',arg:'skills'});
 assert.deepEqual(typedCommand('owner','/reload mcp',catalogue),{kind:'refused',name:'/reload',who:'hidden'});
 assert.equal(typedCommand('contributor','/reload',catalogue).kind,'refused');
});

// #1509 (A38): arguments after a command, as the Engine completes them, only for a command the Role runs, and only each
// one that leaves a command the Role still runs.
const completed={
 '/personality ':{items:[{text:'none',description:'clear personality overlay'},{text:'creative',description:'You are a creative assistant.'}],from:13},
 '/skills ':{items:['search','browse','install','pending','approve','approval'].map(text=>({text,description:''})),from:8},
 '/reasoning ':{items:['low','high'].map(text=>({text,description:''})),from:11},
 '/cron ':{items:['list','add'].map(text=>({text,description:''})),from:6},
 '/help ':{items:[{text:'session',description:''}],from:6},
 '/launch-report ':{items:[{text:'/brand-voice-check',description:''}],from:15},
};
const offered={
 viewer:{'/personality ':[],'/skills ':[],'/reasoning ':[],'/cron ':[],'/help ':[],'/launch-report ':[]},
 contributor:{'/personality ':[],'/skills ':['search','browse'],'/reasoning ':[],'/cron ':[],'/help ':[],'/launch-report ':[]},
 manager:{'/personality ':['none','creative'],'/skills ':['search','browse','install','pending','approve'],'/reasoning ':[],'/cron ':['list','add'],'/help ':[],'/launch-report ':[]},
 owner:{'/personality ':['none','creative'],'/skills ':['search','browse','install','pending','approve'],'/reasoning ':[],'/cron ':['list','add'],'/help ':[],'/launch-report ':[]},
};
for(const role of roles) {
 test(`a ${role}: the arguments offered after each command`, () => {
  for(const [typed,answer] of Object.entries(completed)) assert.deepEqual(argumentsFor(role,typed,catalogue,answer).map(item=>item.text),offered[role][typed],`${role} ${typed}`);
 });
}
test('arguments are offered only after the command at the start, from where its words begin', () => {
 assert.deepEqual(argumentsFor('owner','/skills',catalogue,completed['/skills ']),[]);
 assert.deepEqual(argumentsFor('owner','/skills ',catalogue,{...completed['/skills '],from:3}),[]);
 assert.deepEqual(argumentsFor('owner','/skills ap',catalogue,{items:[{text:'approve',description:''},{text:'approve',description:''},{text:'two words',description:''}],from:8}).map(item=>item.text),['approve']);
});

// #4828: a chat with no message sent yet has nothing for these to act on, so "/" leaves them out there, and one typed by
// hand says so; the Role still answers first, and everything else is offered as in any Conversation.
const needMessages=['/undo','/retry','/steer','/queue','/title','/history','/refine'];
// A new chat has no session to pick a model for (#5604), and these two are a Manager's.
const needSession=['/model','/reasoning'];
test('a new chat lists and runs what its Role allows but the commands with nothing to act on there', () => {
 const fresh={fresh:true};
 for(const role of roles) {
  const everywhere=commandsFor(role,catalogue); const there=commandsFor(role,catalogue,fresh);
  assert.deepEqual(there.commands.map(each=>each.name),everywhere.commands.map(each=>each.name).filter(name=>![...needMessages,...needSession].includes(name)),role);
  assert.deepEqual([there.skills,there.plugins],[everywhere.skills,everywhere.plugins]);
 }
 for(const name of needMessages) {
  assert.deepEqual(typedCommand('contributor',`${name} words`,catalogue,fresh),{kind:'refused',name,who:'fresh'});
  assert.deepEqual(typedCommand('viewer',name,catalogue,fresh),{kind:'refused',name,who:'writer'});
  assert.equal(typedCommand('contributor',`${name} words`,catalogue).kind,'command',`${name} in a Conversation`);
 }
 for(const name of needSession) assert.deepEqual([typedCommand('manager',name,catalogue,fresh),typedCommand('contributor',name,catalogue,fresh).who],[{kind:'refused',name,who:'fresh'},'manager']);
 // An alias is the command it names, a quick command's alias included.
 assert.equal(typedCommand('contributor','/q later',catalogue,fresh).who,'fresh');
 const quick={...catalogue,quick:['/again'],quickAliases:{'/again':'/retry'}};
 assert.deepEqual(typedCommand('contributor','/again',quick,fresh),{kind:'refused',name:'/retry',who:'fresh'});
 assert.ok(!commandsFor('contributor',quick,fresh).commands.some(each=>each.name==='/again'));
 for(const typed of ['/plan a launch','/goal ship it','/btw a question','/bundles','/learn this']) assert.equal(typedCommand('contributor',typed,catalogue,fresh).kind,'command',typed);
 assert.deepEqual(argumentsFor('contributor','/title ',catalogue,{items:[{text:'name',description:''}],from:7},fresh),[]);
});

// #4476 (ADR 0090): "/" in a Team chat, which the whole team reads, is the same gate by Role, less what does not fit a chat
// several people share, each with its reason beside its Role.
const inTeam={team:true};
const open=Object.entries(commandRoles).filter(([,entry])=>!['nobody','locked'].includes(entry.role)).map(([name])=>name);

test('every command open to a Role says whether it fits a Team chat, and one nobody classified is not listed there', () => {
 const missing=open.filter(name=>commandRoles[name].team===undefined);
 assert.deepEqual(missing,[],`say in lib/engine-commands.mjs whether each fits a Team chat: ${missing.join(', ')}`);
 for(const name of open) assert.ok(['fits','shared','running','run','refused','empty','control'].includes(commandRoles[name].team),`${name}: ${commandRoles[name].team}`);
 // One a later release opens to a Role with nothing said of a Team chat: a private Conversation has it, a Team chat does not.
 const later={...catalogue,commands:[...catalogue.commands,{name:'/newthing',category:'Session',description:''}]};
 assert.ok(!names(commandsFor('owner',later,inTeam).commands).includes('/newthing'));
});

test('what rewrites the shared chat, steers or queues is neither listed nor run in a Team chat, whoever asks', () => {
 for(const role of ['contributor','manager','owner']) {
  const listed=names(commandsFor(role,catalogue,inTeam).commands);
  for(const name of ['/undo','/retry','/title','/steer','/queue','/moa','/bg','/btw','/stop']) {
   assert.ok(!listed.includes(name),`${role} lists ${name}`);
   const typed=typedCommand(role,`${name} x`,catalogue,inTeam);
   assert.equal(typed.kind,'refused',`${role} ${name}`);
  }
  assert.deepEqual(typedCommand(role,'/undo 2',catalogue,inTeam),{kind:'refused',name:'/undo',who:'team'});
  // An alias is refused as its command.
  assert.deepEqual(typedCommand(role,'/s go left',catalogue,inTeam),{kind:'refused',name:'/steer',who:'team'});
 }
});

test('a Team chat lists each Role what a private Conversation does, less what does not fit, with the same Skills and plugins', () => {
 for(const role of roles) {
  const mine=commandsFor(role,catalogue); const team=commandsFor(role,catalogue,inTeam);
  assert.deepEqual(names(team.commands),names(mine.commands).filter(name=>commandRoles[name].team==='fits'),role);
  assert.deepEqual(names(team.skills),names(mine.skills)); assert.deepEqual(names(team.plugins),names(mine.plugins));
 }
 const list=role=>names(commandsFor(role,catalogue,inTeam).commands);
 assert.deepEqual(list('viewer'),[]);
 for(const name of ['/plan','/learn','/help','/whoami','/refine']) assert.ok(list('contributor').includes(name),name);
 assert.ok(!list('contributor').includes('/cron')); assert.ok(list('manager').includes('/cron'));
 assert.ok(!list('manager').includes('/version')); assert.ok(list('owner').includes('/version'));
});

// #5069 (ADR 0097): the shelf above the box shows a goal and a loop to every Member and ends them, so both fit, each for the Role
// it has in a private Conversation. The pinned Engine lists /goal and /loop; /subgoal and /heartbeat are older names of theirs there
// (`/goal add`, `/loop`), held to their Roles on an Engine that lists them.
test('a goal, a subgoal and a loop are listed and run in a Team chat for exactly the Roles they have', () => {
 const both={...catalogue,commands:[...catalogue.commands,...['/subgoal','/heartbeat'].map(name=>({name,category:'Session',description:''}))]};
 const four=['/goal','/subgoal','/loop','/heartbeat']; const list=(role,place=inTeam)=>names(commandsFor(role,both,place).commands).filter(name=>four.includes(name));
 assert.deepEqual(names(commandsFor('owner',catalogue,inTeam).commands).filter(name=>four.includes(name)),['/goal','/loop']);
 for(const role of roles) {
  assert.deepEqual(list(role),list(role,{}),role);
  for(const name of ['/goal','/subgoal','/loop']) assert.equal(mayRun(role,name),list(role).includes(name),`${role} ${name}`);
 }
 assert.deepEqual(['/goal','/subgoal','/loop'].map(name=>roles.filter(role=>list(role).includes(name))[0]),['contributor','contributor','manager']);
 assert.deepEqual(typedCommand('contributor','/goal ship it',catalogue,inTeam),{kind:'command',name:'/goal',arg:'ship it'});
 assert.deepEqual(typedCommand('manager','/loop 10m hi',catalogue,inTeam),{kind:'command',name:'/loop',arg:'10m hi'});
 assert.equal(typedCommand('viewer','/goal ship it',catalogue,inTeam).kind,'refused');
 assert.deepEqual(typedCommand('contributor','/subgoal and a title',both,inTeam),{kind:'command',name:'/subgoal',arg:'and a title'});
 assert.deepEqual(typedCommand('contributor','/heartbeat 10m hi',both,inTeam),{kind:'refused',name:'/heartbeat',who:'manager'});
 assert.equal(mayRun('owner','/no-such'),false);
});

test('a Role is read before the fit, so a command above the person says who can run it, and a Skill runs for whoever writes', () => {
 const typed=(role,text)=>typedCommand(role,text,catalogue,inTeam);
 assert.deepEqual(typed('contributor','/cron list'),{kind:'refused',name:'/cron',who:'manager'});
 assert.deepEqual(typed('contributor','/loop 10m hi'),{kind:'refused',name:'/loop',who:'manager'});
 assert.deepEqual(typed('manager','/cron list'),{kind:'command',name:'/cron',arg:'list'});
 assert.deepEqual(typed('owner','/fast'),{kind:'refused',name:'/fast',who:'hidden'});
 // The Team chat has no control of its model (#5604): whoever asks, alone or with words after it.
 for(const text of ['/model','/model x','/reasoning','/reasoning high']) for(const role of ['manager','owner']) assert.deepEqual(typed(role,text),{kind:'refused',name:text.split(' ')[0],who:'team'},`${role} ${text}`);
 assert.deepEqual(typed('contributor','/model'),{kind:'refused',name:'/model',who:'manager'});
 assert.deepEqual(typed('contributor','/launch-report for week 2'),{kind:'skill',name:'/launch-report',arg:'for week 2'});
 assert.deepEqual(typed('viewer','/launch-report'),{kind:'refused',name:'/launch-report',who:'writer'});
 assert.deepEqual(typed('contributor','/brunch on friday'),{kind:'none'});
});

test('a quick command that names one is held to the same fit, and arguments follow only a command the Team chat runs', () => {
 const quick={...catalogue,quick:['/again','/nightly'],quickAliases:{'/again':'/undo 1','/nightly':'/cron list'}};
 assert.ok(names(commandsFor('manager',quick).commands).includes('/again'));
 assert.deepEqual(names(commandsFor('manager',quick,inTeam).commands).filter(name=>['/again','/nightly'].includes(name)),['/nightly']);
 assert.deepEqual(typedCommand('manager','/again',quick,inTeam),{kind:'refused',name:'/undo',who:'team'});
 assert.deepEqual(argumentsFor('manager','/cron ',catalogue,completed['/cron '],inTeam).map(item=>item.text),['list','add']);
 assert.deepEqual(argumentsFor('manager','/skills ',catalogue,completed['/skills '],inTeam),[]);
 // What the Engine refuses after a command that fits is not offered either.
 const platforms={items:['list','pause','resume'].map(text=>({text,description:''})),from:11};
 assert.deepEqual(argumentsFor('owner','/platforms ',catalogue,platforms,inTeam).map(item=>item.text),['list']);
 assert.deepEqual(argumentsFor('owner','/platforms ',catalogue,platforms).map(item=>item.text),['list','pause','resume']);
 assert.deepEqual(typedCommand('owner','/platforms pause telegram',catalogue,inTeam),{kind:'refused',name:'/platforms',who:'team'});
});

// #5553: a subcommand's own Role holds however it is written: the first word is read as the Engine reads it (Python's
// `split`, read in the pinned image), and what goes on to the Engine is what was read.
const chars=codes=>codes.map(code=>String.fromCodePoint(code));
const spaces=chars([...Array.from({length:32},(_,code)=>code),0x20,...Array.from({length:33},(_,code)=>0x7f+code),0x1680,...Array.from({length:11},(_,at)=>0x2000+at),0x2028,0x2029,0x202f,0x205f,0x3000,0xfeff]);
const point=char=>`U+${char.codePointAt(0).toString(16).padStart(4,'0')}`;
const older={...catalogue,commands:[...catalogue.commands,{name:'/heartbeat',category:'Session',description:''}]};

test('nobody adds or changes a goal\'s gate, in either chat, in any letter case or through a quick alias; every other form of /goal runs',()=>{
 const quick={...catalogue,quick:['/checked','/aim'],quickAliases:{'/checked':'/goal gate add npm test','/aim':'/goal'}};
 for(const role of ['contributor','manager','owner']) for(const place of [{},inTeam,{fresh:true}]) {
  for(const text of ['/goal gate','/goal gate add npm test','/goal GATE add x','/GOAL Gate clear','/goal  gate\nadd x','/checked','/checked more','/aim gate add x','/Aim GATE list'])
   assert.deepEqual(typedCommand(role,text,quick,place),{kind:'refused',name:'/goal',who:'nobody'},`${role} ${JSON.stringify(text)}`);
  for(const arg of ['ship it','pause','resume','clear','add no prices','gates open at nine','-- gate the release','draft gate the release','Write three posts\nverify: three posts saved'])
   assert.deepEqual(typedCommand(role,`/goal ${arg}`,quick,place),{kind:'command',name:'/goal',arg},`${role} ${arg}`);
 }
 assert.deepEqual(argumentsFor('owner','/goal ',catalogue,{items:['gate','pause'].map(text=>({text,description:''})),from:6}).map(item=>item.text),['pause']);
});

test('every subcommand with a Role of its own gives the same answer whichever control character or Unicode space stands round it',()=>{
 const withSub=Object.entries(commandRoles).filter(([,entry])=>entry.sub);
 assert.ok(withSub.length>=6);
 for(const [name,entry] of withSub) for(const sub of Object.keys(entry.sub)) for(const role of roles) for(const place of [{},inTeam]) {
  const plain=typedCommand(role,`${name} ${sub} x`,catalogue,place);
  for(const space of spaces) for(const text of [`${space}${name} ${sub} x`,`${name}${space}${sub} x`,`${name} ${space}${sub} x`,`${name} ${sub}${space}x`,`${name}${space}${space}${sub}${space}x${space}`]) {
   const typed=typedCommand(role,text,catalogue,place);
   // The words handed on hold no separator the Engine would read otherwise.
   assert.deepEqual(typed.kind==='command'?{...typed,arg:typed.arg.split(/[ \n\t]+/).join(' ')}:typed,plain,`${role} ${name} ${sub} ${point(space)}`);
  }
 }
});

test('the words handed on are the ones checked, and a text\'s own line breaks and tabs are kept',()=>{
 assert.deepEqual(typedCommand('contributor','/goal\u001cship\u0085it\r\nverify: done\n\n\tby noon',catalogue),{kind:'command',name:'/goal',arg:'ship it\nverify: done\n\n\tby noon'});
 // Joiners inside a word (Persian, emoji) are no spaces.
 assert.equal(typedCommand('contributor','/goal می\u200cخواهم 👩\u200d💻',catalogue).arg,'می\u200cخواهم 👩\u200d💻');
});

test('/skills: what changes the Agent for everyone is a Manager\'s, publishing is nobody\'s, and reading stays open',()=>{
 const typed=(role,sub)=>typedCommand(role,`/skills ${sub} x`,catalogue);
 // `apply`, `deny` and `drop` are the Engine's other names for approve and reject, and `mode` for approval.
 for(const sub of ['install','uninstall','update','reset','tap','snapshot','approve','apply','reject','deny','drop']) {
  assert.deepEqual(typed('contributor',sub),{kind:'refused',name:'/skills',who:'manager'},sub);
  for(const role of ['manager','owner']) assert.equal(typed(role,sub).kind,'command',`${role} ${sub}`);
 }
 for(const role of ['contributor','manager','owner']) {
  assert.deepEqual(typed(role,'publish'),{kind:'refused',name:'/skills',who:'nobody'},role);
  for(const sub of ['browse','search','inspect','list','check','audit','list-modified','modified']) assert.equal(typed(role,sub).kind,'command',`${role} ${sub}`);
 }
 for(const name of ['/skills','/memory']) assert.deepEqual(typedCommand('owner',`${name} mode off`,catalogue),{kind:'refused',name,who:'hidden'});
});

test('/journey, whose words the Engine reads as a shell does, keeps its subcommands\' Role behind quotes and options',()=>{
 for(const arg of ['delete x','"delete" x -y',"d'ele'te x",'\\delete x','--width 80 delete x','--no-color "edit" x']) {
  assert.deepEqual(typedCommand('contributor',`/journey ${arg}`,catalogue),{kind:'refused',name:'/journey',who:'manager'},arg);
  assert.equal(typedCommand('manager',`/journey ${arg}`,catalogue).kind,'command',arg);
 }
 for(const arg of ['','list','--width 80']) assert.equal(typedCommand('contributor',`/journey ${arg}`,catalogue).kind,'command',arg);
});

test('a command given to /loop or /heartbeat to repeat has the Role it has when typed, whatever interval and options stand round it',()=>{
 const ways=['X','10m X','1h30m X','1.5h X','every 5m X','every X','--forever X','--later 10m X','10m --forever --later X','10m --times 3 X','X --times 3','10m X --until the page is up','10m\u001cX','10m\nX','٥m X','５m X','every ١٠ minutes X','5 minuteſ X','5mİnutes X','5 mıns X'];
 const quick={...older,quick:['/again','/shell'],quickAliases:{'/again':'/loop 5m /again'}};
 for(const loop of ['/loop','/heartbeat']) for(const way of ways) {
  const typed=(role,inner,place={})=>typedCommand(role,`${loop} ${way.replace('X',inner)}`,quick,place);
  for(const place of [{},inTeam]) for(const role of ['manager','owner'])
   for(const inner of ['/goal gate add x','//goal gate add x','/ goal gate add x','/goal\u001cgate add x','/loop 5m /goal gate add x'])
    assert.deepEqual(typed(role,inner,place),{kind:'refused',name:'/goal',who:'nobody'},`${role} ${loop} ${way} ${inner}`);
  assert.deepEqual(typed('manager','/config'),{kind:'refused',name:'/config',who:'administrator'},way);
  assert.deepEqual(typed('owner','/fast on'),{kind:'refused',name:'/fast',who:'hidden'},way);
  // One that opens a control is nothing to repeat.
  for(const inner of ['/model','/model x','/reasoning']) assert.deepEqual(typed('owner',inner),{kind:'refused',name:inner.split(' ')[0],who:'control'},`${way} ${inner}`);
  assert.deepEqual(typed('owner','/shell'),{kind:'refused',name:'/shell',who:'hidden'},way);
  assert.deepEqual(typed('manager','/undo',inTeam),{kind:'refused',name:'/undo',who:'team'},way);
  assert.equal(typed('owner','/config').kind,'command',way);
  for(const inner of ['/plan the week','/skills install x','/launch-report','/brunch on friday','check /goal gate','count the visitors']) assert.deepEqual([typed('manager',inner).kind,typed('manager',inner).name],['command',loop],`${way} ${inner}`);
  assert.deepEqual(typed('contributor','/plan x'),{kind:'refused',name:loop,who:'manager'});
 }
 for(const control of ['pause','resume','stop','status','']) assert.equal(typedCommand('manager',`/loop ${control}`,catalogue).kind,'command',control);
 // A quick alias that repeats itself is followed once.
 assert.equal(typedCommand('manager','/again',quick).kind,'refused');
});

test('/model and /reasoning stand for the control of one\'s own private Conversation (#5604): listed for a Manager and an Administrator there alone, and never run',()=>{
 const both=['/model','/reasoning']; const has=(role,place)=>names(commandsFor(role,catalogue,place).commands).filter(name=>both.includes(name)).sort();
 for(const role of ['manager','owner']) {
  assert.deepEqual(has(role),both,role);
  for(const place of [{team:true},{fresh:true},{others:true}]) assert.deepEqual(has(role,place),[],`${role} ${JSON.stringify(place)}`);
 }
 for(const role of ['viewer','contributor']) assert.deepEqual(has(role),[],role);
 // An Administrator writing in another person's Conversation picks nothing there; every other command is as in their own.
 assert.deepEqual(typedCommand('owner','/model',catalogue,{others:true}),{kind:'refused',name:'/model',who:'others'});
 assert.equal(typedCommand('owner','/cron list',catalogue,{others:true}).kind,'command');
 for(const role of roles) for(const name of both) assert.notEqual(typedCommand(role,name,catalogue).kind,'command',`${role} ${name}`);
 // A quick command that names one opens it too, or is refused for its words.
 const quick={...catalogue,quick:['/brain'],quickAliases:{'/brain':'/model'}};
 assert.deepEqual(typedCommand('manager','/brain',quick),{kind:'control',name:'/model',arg:''});
 assert.equal(typedCommand('manager','/brain big',quick).who,'control');
});

test('/context names the chat\'s model and Provider only to who may pick them (#5604)', () => {
 const said='Conversation: 2 messages\n  user: 1, assistant: 1\nModel: some/model-1\nProvider: auto\n\nContext window: 19,924 / 128,000 tokens (16%)';
 // "Provider: auto" is what the pinned Engine prints whatever the chat runs on: nobody is shown it.
 for(const role of ['manager','owner']) assert.equal(readableBy(role,'/context',said),said.replace('Provider: auto\n',''));
 // A Provider an Engine does name is a Manager's to read.
 assert.equal(readableBy('manager','/context','Provider: openai-codex\n'),'Provider: openai-codex\n');
 assert.equal(readableBy('contributor','/context',said),'Conversation: 2 messages\n  user: 1, assistant: 1\n\nContext window: 19,924 / 128,000 tokens (16%)');
 // Another command's words are left as they are.
 assert.equal(readableBy('contributor','/version',said),said);
});

test('/pause is answered by gtmworks for a Manager and an Administrator, and nothing repeated runs the Engine\'s own (#5938)', () => {
 for(const role of ['manager','owner']) for(const place of [{},{team:true}]) {
  assert.deepEqual(typedCommand(role,'/pause wrong prices are going out',catalogue,place),{kind:'pause',name:'/pause',arg:'wrong prices are going out'});
  assert.deepEqual(typedCommand(role,'/loop 5m /pause',catalogue,place),{kind:'refused',name:'/pause',who:'nobody'});
 }
 assert.deepEqual(typedCommand('contributor','/pause off',catalogue),{kind:'refused',name:'/pause',who:'manager'});
 assert.deepEqual(typedCommand('viewer','/pause',catalogue),{kind:'refused',name:'/pause',who:'manager'});
});
