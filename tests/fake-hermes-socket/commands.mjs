import { botChatRefuses, commandArguments, planMessage, learnMessage, recordedCatalogue, runsWhileWorking, sendingCommands, sendingNotices, skillsProgress, skillMessage } from './words.mjs';

// Part of the fake Engine's chat socket (tests/fake-hermes-socket.mjs, #1462), a file per concern since #1753: the
// commands and Skills of a session (#1490, the probe's section 5): the catalogue, completion, and a command run.

/**
 * The write approvals' review a /skills or /memory command reads.
 * @param {any} ctx the fake chat socket's parts, which tests/fake-hermes-socket.mjs puts together
 */
export function commandsOf(ctx) {
 const {engine,state}=ctx;
 // The write approvals' review in a chat (/skills pending|approve|reject|diff, /memory pending; lines 17.25 to 17.34), as
 // hermes_cli/write_approval_commands.py answers it for the session's profile. A Skill approved is the profile's from
 // then on (17.29); one rejected is gone (17.31). Any other /skills word is the slash worker's: null.
 function pendingReview(chat,name,words) {
  const [sub='',target='']=words.map(word=>word.toLowerCase());
  if(name==='memory') return ['','pending'].includes(sub)?'No pending memory writes.':null;
  if(!['pending','approve','reject','diff'].includes(sub)) return null;
  const held=[...state.pendingSkills].filter(([,write])=>write.profile===chat.profile);
  const listed=()=>held.length?[`Pending skills writes (${held.length}):`,...held.map(([id,write])=>`  ${id}  ${write.summary}`),'',
   'Apply: /skills approve <id>   Reject: /skills reject <id>','Review full diff: /skills diff <id>'].join('\n'):'No pending skills writes.';
  const found=held.find(([id])=>id===target)?.[1];
  if(sub==='pending') return skillsProgress+listed();
  if(sub==='diff') return skillsProgress+(found?`# Pending skill write ${target}: ${found.summary}\n\n${found.content}`:`No pending skill write with id '${target}'.`);
  if(!target) return `${skillsProgress}Usage: /skills ${sub}|reject <id>  (or 'all')`;
  if(sub==='reject') return skillsProgress+(found&&state.pendingSkills.delete(target)?`Rejected pending skills write '${target}'.`:`No pending skills write with id '${target}'.`);
  if(!held.length) return `${skillsProgress}No pending skills writes.`;
  if(!found) return `${skillsProgress}No pending skills write with id '${target}'.`;
  engine.addSkill?.(chat.profile,found.name,found.content);
  state.pendingSkills.delete(target);
  return `${skillsProgress}Approved 1 skills write(s).`;
 }
 // A command or a Skill on a Bot Chat (#4476, docs/engine-probes/team-chat-viewer.md question 6): one method runs a Skill, a
 // plugin's command and a built-in alike. A built-in the gateway keeps for its own clients is `unsupported_command`, and most
 // others say in words that they do not run while a turn does.
 /** @param {any} call @param {boolean} running */
 function botChatCommand({ws,params,ok,fail},running) {
  const profile=[...engine.botChats()].find(([,chat])=>chat.id===params.session_id)?.[0]??'';
  const name=String(params.name??'').toLowerCase(); const arg=typeof params.arg==='string'?params.arg:'';
  state.ran.push({method:'command.dispatch',name,arg,chat:params.session_id});
  if(state.dropOnCommand) { state.dropOnCommand=false; ws.terminate(); return true; }
  const skill=engine.skillsOf(profile).find((/** @type {string} */ each)=>each.toLowerCase()===name);
  if(skill&&!state.commands.includes(name)) {
   state.skillUsage.set(skill,(state.skillUsage.get(skill)??0)+1);
   return ok({type:'skill',message:skillMessage(skill,engine.skillContent?.(profile,skill)??'',arg),name:skill,display:`/${skill}${arg?` ${arg}`:''}`}),true;
  }
  if(!state.commands.includes(name)||botChatRefuses.includes(name)) return fail(4001,'unsupported_command'),true;
  if(running&&!runsWhileWorking.includes(name)) return ok({type:'exec',output:`⏳ Agent is running — \`/${name}\` can't run mid-turn. Wait for the current response or \`/stop\` first.`}),true;
  if(Object.hasOwn(ctx.teamShelf.commands,name)) return ok(ctx.teamShelf.commands[name](params.session_id,arg)),true;
  if(name==='plan') return ok({type:'send',message:planMessage(arg)}),true;
  if(name==='learn') return ok({type:'send',message:learnMessage(arg)}),true;
  return ok({type:'exec',output:state.outputs.get(name)??''}),true;
 }
 return {pendingReview,botChatCommand};
}

/**
 * The commands catalogue, its completion, and a command or a Skill run (#1490).
 * @param {any} ctx the fake chat socket's parts, which tests/fake-hermes-socket.mjs puts together
 * @returns {[string[],(call:any)=>any][]} each method this part answers, by its names
 */
export function commandCalls(ctx) {
 const {engine,state,pendingReview,call,store,broadcast}=ctx;
 return [
  // A draft with no session yet is read on the profile it names; an unknown profile is 4064 (methods_tools.py, #1490).
  [['commands.catalog'],({params,ok,fail,chatOf})=>{
   if(state.failCatalog>0) { state.failCatalog--; return fail(-32603,'catalogue failed'),true; }
   const sessionless=params.session_id===undefined&&typeof params.profile==='string';
   if(sessionless&&!engine.hasProfile(params.profile)) return fail(4064,`profile not found: ${params.profile}`),true;
   const chat=sessionless?{profile:params.profile}:chatOf(); if(!chat) return true;
   const described=new Map(recordedCatalogue.commands.map(command=>[command.name,command]));
   const commandPairs=state.commands.map(name=>[`/${name}`,described.get(`/${name}`)?.description??'']);
   const categories=[...new Set(state.commands.map(name=>described.get(`/${name}`)?.category??'Session'))]
    .map(category=>({name:category,pairs:commandPairs.filter(([name])=>(described.get(name)?.category??'Session')===category)}));
   if(state.quick.size) categories.push({name:'User commands',pairs:[...state.quick].map(([name,description])=>[`/${name}`,description])});
   const older=state.oldCatalog; state.oldCatalog=null;
   if(older) setTimeout(()=>broadcast('skills.changed',{}),50);
   const skillNames=engine.skillsOf(chat.profile).filter((/** @type {string} */ name)=>!older||older.includes(name));
   const skills=Object.fromEntries(skillNames.map(name=>[`/${name}`,{usage:state.skillUsage.get(name)??0,origin:'local'}]));
   const pairs=[...commandPairs,...skillNames.map(name=>[`/${name}`,engine.skillDescription?.(chat.profile,name)??'Skill'])];
   const canon={...Object.fromEntries(commandPairs.map(([name])=>[name.toLowerCase(),name])),...recordedCatalogue.aliases};
   return ok({pairs,sub:recordedCatalogue.sub,canon,commands:{},categories,skills,skill_count:skillNames.length,
    warning:'',plugin_discovery_error:'',plugin_commands:{},plugin_busy_commands:[],retired:{}}),true;
  }],
  // "/" alone completes the commands only; a word after it completes the commands and the Skills it begins (5.2, 5.4).
  // The words after a command complete its first argument (21.1 to 21.8): an item's text takes the place of the typed
  // words from `replace_from` on, the last space's next character.
  [['complete.slash'],({params,ok})=>{
   const text=typeof params.text==='string'?params.text:'';
   const chat=state.live.get(String(params.session_id??''));
   const word=text.startsWith('/')?text.slice(1):null;
   if(word===null) return ok({items:[]}),true;
   const spaced=/^([^\s]+)\s+(\S*)$/.exec(word);
   if(/\s/.test(word)) {
    state.completed.push(text);
    const offered=spaced?(commandArguments[spaced[1].toLowerCase()]??[]).filter(([value])=>value.startsWith(spaced[2].toLowerCase())):[];
    return ok({items:offered.map(([value,meta])=>({text:value,display:value,meta,kind:'command'})),replace_from:text.lastIndexOf(' ')+1}),true;
   }
   const item=(name,kind)=>({text:`/${name}`,display:`/${name}`,meta:'',kind});
   const items=[...state.commands.filter(name=>name.startsWith(word)).map(name=>item(name,'command')),
    ...(word&&chat?engine.skillsOf(chat.profile).filter(name=>name.startsWith(word)).map(name=>item(name,'skill')):[])];
   return ok({items}),true;
  }],
  // /help lists the commands (5.3); a Skill is refused here, sent with command.dispatch (5.5); a built-in that writes a
  // message answers as command.dispatch does (5.12); /whoami says what the socket's client may run (5.13).
  [['slash.exec'],({ws,method,params,ok,fail,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   // The name, then the rest as typed, its lines kept (`split(maxsplit=1)`, tui_gateway/methods_tools.py slash.exec).
   const [, name='', arg='']=/^(\S*)\s*([\s\S]*)$/.exec(String(params.command??'').trim().replace(/^\//,''))??[];
   state.ran.push({method,name,arg});
   if(state.dropOnCommand) { state.dropOnCommand=false; ws.terminate(); return true; }
   if(engine.skillsOf(chat.profile).includes(name)&&!state.commands.includes(name)) return fail(4018,`skill command: use command.dispatch for /${name}`),true;
   if(Object.hasOwn(sendingCommands,name)&&(arg||name!=='blueprint')||name==='goal') return call(ws,'command.dispatch',{session_id:params.session_id,name,arg},ok,fail);
   if(name==='help') return ok({output:`Available Commands\n${state.commands.map(each=>`/${each}`).join('\n')}`}),true;
   if(name==='whoami') return ok({output:'You: cli (local terminal) User: hermes Tier: unrestricted Slash commands: all available'}),true;
   // /undo [N] (21.10, 21.18, 21.26 to 21.30): refused while a turn runs, or with no message of the person's; else the
   // session loses its last N turns, and the earliest message taken back is put back in the box, with the Engine's notice.
   if(name==='undo') {
    if(arg&&!/^\d+$/.test(arg)) return fail(4004,`undo: invalid count '${arg}' — use /undo or /undo N`),true;
    if(chat.running) return fail(4009,'session busy — Hermes is still replying. Stop the current reply first (Stop button, or Ctrl+C in a terminal), then run /undo.'),true;
    const rows=store(chat)?.messages??[];
    const users=rows.flatMap((row,at)=>row.role==='user'?[at]:[]);
    if(!users.length) return fail(4018,'no user messages to undo'),true;
    const turns=Math.min(Math.max(Number(arg)||1,1),users.length);
    const at=users[users.length-turns]; const taken=rows.splice(at);
    return ok({type:'prefill',message:String(taken[0].content),notice:`↶ Undid ${turns} ${turns===1?'turn':'turns'} (${taken.length} message(s)). Edit and resubmit, or send a new message.`}),true;
   }
   // The whole Engine's emergency stop is a command of the socket's since v1 (17.22 to 17.24); gtmworks runs it for nobody.
   if(name==='pause') return ok({output:arg.trim()==='off'?'▶️ Resumed — new work is accepted again.':'⏸️ Paused. New cron/kanban/gateway work is on hold; in-flight work finishes normally. Use `/pause off` to resume.'}),true;
   if(!state.commands.includes(name)) return ok({output:`Unknown command /${name} — nothing was sent. Did you mean /paste?\nType /help for the full list.`}),true;
   if(name==='skills'||name==='memory') { const review=pendingReview(chat,name,arg.split(/\s+/).filter(Boolean)); if(review!==null) return ok({output:review}),true; }
   if(name==='loop') return ok({output:ctx.loopCommand(chat,arg)}),true;
   return ok({output:state.outputs.get(name)??''}),true;
  }],
  // A Skill (5.7) or a built-in that writes a message; any other built-in is not this method's (5.11).
  [['command.dispatch'],({method,params,ok,fail,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   const name=String(params.name??'').replace(/^\//,''); const arg=typeof params.arg==='string'?params.arg:'';
   state.ran.push({method,name,arg});
   if(engine.skillsOf(chat.profile).includes(name)) {
    state.skillUsage.set(name,(state.skillUsage.get(name)??0)+1);
    return ok({type:'skill',message:skillMessage(name,engine.skillContent?.(chat.profile,name)??'',arg),name,display:`/${name}${arg?` ${arg}`:''}`}),true;
   }
   if(name==='goal') return ctx.goalCommand(chat,arg,ok,fail),true;
   if(Object.hasOwn(sendingCommands,name)) return arg?ok({type:'send',...(sendingNotices[name]?{notice:sendingNotices[name]}:{}),message:sendingCommands[name](arg)}):fail(4004,`usage: /${name} <prompt>`),true;
   return fail(4018,`not a quick/plugin/bundle/skill command: ${name}`),true;
  }],
 ];
}
