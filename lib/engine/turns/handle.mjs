import { choose, readChoice, readPicked, beforeTeamMessage, giveTeamSignIn, teamSignIn, attachReference, attachTeamChatFiles, copyFilesToWork, removeWorkCopies, commandsMoved, commandWaits, completeCommand, branchTurns, changeProject, deleteProject, detachImage, generateIdea, importSession, letRetryGo, makeProject, openTurns, reactTurn, rerunTurn, readAgents, readCommands, readProjects, listProjects, readToolsets, recoverTurns, runCommand, runSide, runningSessions, sendTurn, steerTurn, stopTurn, stopTeamChatTurn, answerTeamChatPrompt, teamChatAsk, teamChatAnswered, teamChatUnsettled, runTeamChatCommand, controlTeamChat, stopTeamSubagent, watchTeamChat, followTeamChat, readOptions, setOption } from '../turns.mjs';

// The Conversation's capabilities of a profile's Engine handle (lib/engine/handle.mjs, #1753): its Turns and the Agent's
// projects, both on the Engine's chat socket. They are spread into the handle as `turns` and `projects`, so a Conversation
// ticket that gives a Turn a new act adds it here, not to the handle. Where each concern lives: docs/conversation-code.md.
/** @param {import('../handle.mjs').ProfileConnection} c */
export const conversationCapabilities=c=>({
  // A private Conversation's Turns on the Engine's own chat socket (#1473, ADR 0046), which this process holds
  // (lib/engine/turns.mjs): its session opened for a Turn (resumed, or made where the Engine holds none), a message sent
  // as its next Turn, its running Turn stopped, a reaction on one of its messages, and a new session branched from it. Its events are read by the Conversation's id (`followTurns`).
  // A Turn this process did not see begin (it started again since, #1486) is found by the Engine's stored sessions that
  // run one now (`running`), and followed from its start (`recover`). The Engine's requests a Turn waits on are
  // answered with answerTurn and chooseTurn (#1484, exported below).
  turns:{
   /** @param {{conversation:string,session:string|null,resumeOnly?:boolean,of?:{company:string,agent:string},project?:string|null}} open */ open:open=>openTurns(c,open),
   /** @param {{conversation:string,person?:string,text:string,words?:string,idle?:boolean,rerun?:boolean,offer?:import('./model.mjs').Offer,own?:import('../models.mjs').OwnProfile,key?:string,onRow?:(row:number,uid?:string)=>unknown}} sent */ send:sent=>sendTurn(sent),
   /** @param {{conversation:string,turn?:string}} stop */ stop:stop=>stopTurn(stop),
   // The Conversation run again from one of the person's messages (#1504): Regenerate sends its own words, an edit new
   // ones; the session is cut before it, the Engine's own way, a running Turn stopped first.
   /** @param {{conversation:string,person?:string,row:number,text:string,latest?:boolean,offer?:import('./model.mjs').Offer,key?:string,onRow?:(row:number,uid?:string)=>unknown}} rerun */ rerun:rerun=>rerunTurn(rerun),
   // The person's words sent into the running Turn named (#1499), read by the Agent after its current Step.
   /** @param {{conversation:string,person?:string,turn:string,text:string,words?:string,key?:string}} steer */ steer:steer=>steerTurn(steer),
   // A Claude Code or Codex log a person uploaded, imported by the Engine into this profile as a session (#1498).
   /** @param {{source:'claude'|'codex',data:Uint8Array}} log */ import:log=>importSession(c,log),
   // A person's reaction on a message of the Conversation (#1492), kept by the Engine on the message's row.
   /** @param {{conversation:string,row:number,emoji:string|null}} react */ react:react=>reactTurn(react),
   running:()=>runningSessions(c),
   /** @param {{conversation:string,session:string,of?:{company:string,agent:string}}} held */ recover:held=>recoverTurns(c,held),
   // The commands and Skills "/" offers, read from the Conversation's session (#1490), and one run in it: a built-in with
   // the Engine's command method, a Skill or a plugin's command (`dispatch`) as Hermes Desktop runs them. Only
   // lib/conversation-commands.mjs calls them, after the gate (lib/engine-commands.mjs).
   /** @param {{conversation:string|null}} read */ commands:read=>readCommands(c,read),
   // Whether the catalogue read before (`since`) changed, waited for while a "/" list is open (#5068).
   /** @param {{since:string,signal:AbortSignal,wait?:number}} asked */ commandsMoved:asked=>commandsMoved(c,asked),
   /** @param {{conversation:string,name:string,arg:string,dispatch?:boolean,skill?:boolean}} run */ command:run=>runCommand(run),
   /** @param {{conversation:string,name:string}} run */ commandWaits:run=>commandWaits(run),
   // What can follow a typed command (#1509), the Engine's own completion of it, filtered by the gate before a page gets it.
   /** @param {{conversation:string|null,text:string}} asked */ complete:asked=>completeCommand(c,asked),
   // Hermes's own side tasks and read-outs as Hermes Desktop runs them (#1502): `/btw` and `/bg` on their own methods, and
   // what runs beside the session for `/agents`.
   /** @param {{conversation:string,person?:string,kind:'background'|'btw',text:string,follow?:string|null,wait?:number}} side */ side:side=>runSide(side),
   /** @param {{conversation:string}} read */ agents:read=>readAgents(read),
   // A new session that goes on from a point of the Conversation's (#1491), the Engine's own branch.
   /** @param {{conversation:string,person:string,branch:string,count:number,name?:string}} branch */ branch:branch=>branchTurns(branch),
   // A file or an image a person referenced with "@" (#1501), staged on the Engine for the next Turn, and the toolsets
   // "@" offers. Only lib/conversation-references.mjs's callers use them, after the path was checked and read in the sandbox.
   /** @param {{conversation:string,name:string,type:string,body:Uint8Array,image:boolean}} staged */ attach:staged=>attachReference(staged),
   /** @param {{conversation:string,path:string}} image */ detach:image=>detachImage(image),
   // An image a person attached, also copied into the Agent's own `attachments/` folder of the work folder (#3558), so its
   // tools, which run in the Work sandbox, open the file the model sees (lib/engine/turns/team-files.mjs).
   /** @param {{name:string,body:Uint8Array}[]} files */ copyToWork:files=>copyFilesToWork(c,files),
   // The copies a send wrote, taken back when it did not go (#3612).
   /** @param {{name:string,digest:string,write?:number}[]} copies */ uncopyFromWork:copies=>removeWorkCopies(c,copies),
   /** @param {{conversation:string}} read */ toolsets:read=>readToolsets(read),
   /** @param {{conversation:string}} held */ letRetryGo:held=>letRetryGo(held),
   // A Conversation's own options and context gauge (#3707 closing slice): its session's model, fast mode, reasoning
   // display and usage, and the changes kept on that session alone.
   /** @param {{conversation:string,session:string|null,of?:{company:string,agent:string},models?:boolean,offered?:import('../models.mjs').Offered}} asked */ options:asked=>readOptions(c,asked),
   /** @param {{conversation:string,session:string|null,of?:{company:string,agent:string},key:'fast'|'reasoning',value:unknown}} change */ option:change=>setOption(c,change),
   // Its model and its thinking level (#5604): read from the stored session, picked on it alone, and the models a pick may name.
   /** @param {{conversation:string,session:string,agent?:boolean,tell?:boolean}} asked */ choice:asked=>readChoice(c,asked),
   /** @param {{conversation:string}} asked */ picked:asked=>readPicked(c,asked),
   /** @param {Parameters<typeof choose>[1]} pick */ choose:pick=>choose(c,pick),
  },
  // An Agent's Team chat watched while a Member has it open (#2081, ADR 0041): one connection to the plugin's route inside
  // this Engine, which carries the Bot Chat's frames here; its Turn is read by its key (`teamChatKey`) as a Conversation's is.
  teamChat:{
   // Each call names this Engine and the Agent's profile on it, where the Agent is now: a watch held on a chat the Agent has
   // left is opened again here (#2844), and a prompt read there is told gone.
   /** @param {{agent:string,company:string}} of @param {()=>void} [attached] @param {Parameters<typeof watchTeamChat>[3]} [shelf] */ watch:(of,attached,shelf)=>watchTeamChat(c,of,attached,shelf),
   /** @param {string} agent */ follow:agent=>followTeamChat(c,agent),
   // The Turn the watch follows stopped (#2082, ADR 0041 item 5): the Engine's own `session.interrupt` through the plugin's
   // route, with the Turn's execution generation. Never the Run's own stop, which cannot end a Bot Chat's Turn.
   /** @param {string} agent */ stop:agent=>stopTeamChatTurn(agent,c),
   // A question or a Permission request the Turn waits on answered (#2083, ADR 0041 item 6): the session's own reply method
   // through the plugin's route, by the prompt's id; the first answer settles it.
   /** @param {string} agent @param {Parameters<typeof answerTeamChatPrompt>[1]} given */ answer:(agent,given)=>answerTeamChatPrompt(agent,given,c),
   /** @param {string} agent @param {string} prompt */ asked:(agent,prompt)=>teamChatAsk(agent,prompt,c),
   /** @param {string} agent @param {string} prompt */ answered:(agent,prompt)=>teamChatAnswered(agent,prompt,c),
   // The box for a sign-in or a one-time code (#5402): what it asks for, and what a person typed given to the Engine.
   /** @param {string} agent @param {string} request */ signIn:(agent,request)=>teamSignIn(agent,request,c),
   /** @param {string} agent @param {Parameters<typeof giveTeamSignIn>[1]} given */ giveSignIn:(agent,given)=>giveTeamSignIn(agent,given,c),
   // A command or a Skill run on the chat (#4476, ADR 0090): the route's `command`, by its name and its words alone. The gate
   // (lib/engine-commands.mjs) decides who may run which before this is asked.
   /** @param {Parameters<typeof runTeamChatCommand>[1]} run */ command:run=>runTeamChatCommand(c,run),
   // The goal and the loop of the chat (#5069, ADR 0097): read, or one of the six acts on them (turns/team-shelf.mjs).
   /** @param {Parameters<typeof controlTeamChat>[1]} asked */ control:asked=>controlTeamChat(c,asked),
   // A gate the chat's goal holds removed before a message begins a Turn (#5553, turns/goal-gates.mjs).
   /** @param {Parameters<typeof beforeTeamMessage>[1]} of */ beforeMessage:of=>beforeTeamMessage(c,of),
   // One working sub-agent of the chat stopped (#5412): the route's `stop_subagent` (turns/team-shelf.mjs).
   /** @param {Parameters<typeof stopTeamSubagent>[1]} asked */ stopSubagent:asked=>stopTeamSubagent(c,asked),
   // Whether the Agent's place read here and the watch's own latest read overlap without agreeing: a Stop or an answer is
   // then declined, never sent to a chat the Agent may have left (#3156).
   /** @param {string} agent */ unsettled:agent=>teamChatUnsettled(agent,c),
   // A message's files put on the Engine for the Bot Chat (#2084): `file.attach` on the chat resumed on this process's socket,
   // each answering the `@file:` line the Run's words open with. Nothing of them is kept here.
   /** @param {{session:string,files:{name:string,type:string,body:Uint8Array}[]}} staged */ attach:staged=>attachTeamChatFiles(c,staged),
  },
  // The Agent's projects (#1497): the Engine's own, kept in the profile's store and driven over the socket this process
  // holds (lib/engine/turns.mjs), each a folder of the Agent's own work folder. gtmworks stores none of it.
  projects:{
   /** @param {Parameters<typeof readProjects>[1]} [given] */ read:given=>readProjects(c,given),
   // The projects alone, without the sessions in each: the poll's cheap read of whether they changed (#1692).
   list:()=>listProjects(c),
   /** @param {{folder:string,name?:string,color?:string}} made */ make:made=>makeProject(c,made),
   /** @param {{id:string,name?:string,color?:string,active?:boolean,hidden?:boolean}} change */ change:change=>changeProject(c,change),
   /** @param {{id:string}} gone */ delete:gone=>deleteProject(c,gone),
   /** @param {{name:string,files:string[]}} asked */ idea:asked=>generateIdea(c,asked),
  },
});
