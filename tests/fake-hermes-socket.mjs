import { requestPrefix } from './fake-hermes-socket/words.mjs';
import { sessionsOf, sessionCalls } from './fake-hermes-socket/sessions.mjs';
import { turnsOf, turnCalls } from './fake-hermes-socket/turns.mjs';
import { requestCalls } from './fake-hermes-socket/requests.mjs';
import { commandsOf, commandCalls } from './fake-hermes-socket/commands.mjs';
import { sideCalls } from './fake-hermes-socket/side-tasks.mjs';
import { subagentsOf } from './fake-hermes-socket/subagents.mjs';
import { attachmentCalls } from './fake-hermes-socket/attachments.mjs';
import { rowCalls } from './fake-hermes-socket/rows.mjs';
import { projectsOf, projectCalls } from './fake-hermes-socket/projects.mjs';
import { foreignOf, foreignCalls } from './fake-hermes-socket/foreign.mjs';
import { shelfOf, shelfCalls } from './fake-hermes-socket/shelf.mjs';
import { watchOf } from './fake-hermes-socket/watch.mjs';
import { teamShelfOf } from './fake-hermes-socket/team-shelf.mjs';
import { ownerOf } from './fake-hermes-socket/owner.mjs';

export { labelsOf } from './fake-hermes-socket/model.mjs';

// The Engine's own chat on the management listener's JSON-RPC socket (/api/ws, tui_gateway/ in the pinned v0.23.0), as
// docs/engine-probes/conversation-socket.md recorded it (#1313) and as Hermes Desktop's chat drives it: the wire the
// fake Engine speaks once a socket opened with the Engine key asks for a chat method (#1462). It is the fake's, for tests
// only: gtmworks's own code reaches it through lib/engine/transport.mjs's engineSocket, never through this file.
//
// A turn plays the probe's own fake model (docs/engine-probes/engine-stack/fake-model.mjs): the person's text is read
// line by line, `CALL <tool> <json>` calls that tool, `REPLY <text>` is the answer (default "fake reply"), `LIMIT <seconds>`
// refuses its model calls as a provider's rate limit until that long after the message's first turn (section 15 of the
// probe: the Engine's own waits are not played, the turn ends at once), and `DELAY` holds the turn's first model call. The probe held it for that many seconds; here it is held until the test releases it
// (`release(live id)`), is steered or stopped, so no test waits a fixed time. Its answers and its stored rows are the ones
// the probe's lines print; where a part was read in the Engine's code and not run by the probe, its comment says so.
// `HOLD` holds the model call after the turn's tools the same way (a test's own line, not the probe's model's), so a test
// reads the turn after a Step ended and before its reply. A `SAY <text>` line before a `CALL` is the words the model
// writes in that call's own assistant message (#1637): streamed as `message.delta` and kept as the row's `content`.
// `PARTIAL <text>` streams those words of the reply before that
// hold, so a turn stopped there keeps them on its interrupted row (`display_metadata.interrupted`, as the pinned Engine keeps
// a reply cut mid-stream; read in its code, agent/conversation_loop.py, not run by the probe).
// `HOLD WRITTEN` holds the turn once its whole reply is streamed, before it is stored and the turn ends (#5124).
// Each `THINK <text>` line is the model's reasoning (#1487), read in the Engine's code: streamed before that hold, or after
// it for a line after `DELAY`, as the pinned Engine streams a model's native reasoning (`reasoning.delta`,
// tui_gateway/agent_callbacks.py), and kept on the assistant row of the model call that reasoned: the turn's first, or for a `THINK`
// line after a `CALL` (streamed once that call has its answer, #5523) the row that follows it (`reasoning`, hermes_state.py) unless the text holds an `UNKEPT` line, as for a provider
// whose reasoning the Engine does not keep.
//
// This file puts the socket together. Each family of the Engine's methods it fakes is a file of its own under
// tests/fake-hermes-socket/ (#1753): the sessions and their state (sessions.mjs), a turn (turns.mjs), the Engine's
// requests (requests.mjs), the commands (commands.mjs), the side tasks (side-tasks.mjs), sub-agents (subagents.mjs), files and images
// (attachments.mjs), a session's rows reacted to and branched (rows.mjs), the projects (projects.mjs), a session from
// another app (foreign.mjs), the shelf above the box (shelf.mjs), a Bot Chat's goal and loop (team-shelf.mjs) and the gateway's own Turn a send waits behind (owner.mjs), with the Engine's own words (words.mjs) and the fake model (model.mjs) they share. Each part
// is made from one `ctx`, the socket's parts made before it, and each method is answered by one part, named here.

/**
 * The chat half of the fake Engine's /api/ws.
 * @param {any} settings the fake's settings: `sessions` (the profiles' session store), `profiles`
 * @param {{skillsOf:(profile:string)=>string[],modelOf:(profile:string)=>string,hasProfile:(profile:string)=>boolean,botChats:()=>Map<string,{id:string,title:string}>,readFile:(path:string)=>string|null,writeFile:(path:string,text:string)=>void,pluginTool?:(name:string,args:any,session:{profile:string,stored:string,asked?:any})=>any,addSkill?:(profile:string,name:string,content:string)=>void}} engine
 */
export function chatSocket(settings,engine) {
 const ctx=/** @type {any} */({settings,engine});
 const sessions=sessionsOf(ctx);
 Object.assign(ctx,sessions);
 Object.assign(ctx,ownerOf(ctx),subagentsOf(ctx),turnsOf(ctx),commandsOf(ctx),projectsOf(ctx),foreignOf(ctx),shelfOf(ctx));
 const {state,findRequest}=sessions;
 // The Bot Chat's watch (#2079): a viewer's calls on a Bot Chat's stored id, and the turn a Run of it plays.
 const watch=watchOf(ctx);
 // The goal and the loop of a Bot Chat (#5069), which begin Turns of their own there.
 ctx.teamShelf=teamShelfOf(ctx,watch); state.team=ctx.teamShelf.state;
 const viewerCalls=new Map(watch.calls().flatMap(([names,answer])=>names.map(name=>[name,answer])));
 state.watch={...watch.state,turn:watch.turn,delegate:watch.delegate};
 state.teamShelf=ctx.teamShelf;
 // A Bot Chat Run's words read as a gateway turn reads them (#2084): its `@file:` lines expanded from the files staged.
 state.expand=ctx.expanded;
 // A failure the Engine says of a session outside any turn (#4183): one `error` event with its words.
 state.error=(/** @type {any} */ chat,/** @type {string} */ message)=>ctx.emit(chat,'error',{message});

 // Each socket's number, by which `heard` names it.
 const numbers=new WeakMap(); let opened=0;
 // One call on a socket opened with the Engine key. Answers false when the method is not the chat's, for the Screen's
 // and the Bots editor's methods beside it.
 async function call(ws,method,params,ok,fail) {
  if(numbers.has(ws)) state.heard.push({socket:numbers.get(ws),method,params});
  const chatOf=()=>{ const chat=state.live.get(String(params.session_id??'')); if(!chat) fail(4001,'session not found'); return chat; };
  // A call about a Bot Chat's stored id is the viewer's: the same method names as a private Conversation's, another wire.
  // A resume that names the profile is the management socket's (#2084): the Bot Chat resumed there answers a socket session
  // of its own, which `file.attach` takes (docs/engine-probes/team-chat-file.md, question 2); the viewer's names none.
  const managed=method==='session.resume'&&typeof params.profile==='string'&&params.profile!=='';
  const viewer=watch.isBotChat(params.session_id)&&!managed?viewerCalls.get(method):undefined;
  if(viewer) return viewer({ws,method,params,ok,fail});
  const answer=methods.get(method);
  return answer?answer({ws,method,params,ok,fail,chatOf}):false;
 }
 ctx.call=call;
 // Each method by its name, from the part that answers it: a name two parts answer is a mistake, said at once.
 const methods=new Map();
 for(const family of [sessionCalls,turnCalls,requestCalls,commandCalls,sideCalls,attachmentCalls,rowCalls,projectCalls,foreignCalls,shelfCalls]) {
  for(const [names,answer] of family(ctx)) for(const name of names) {
   if(methods.has(name)) throw new Error(`two parts of the fake chat socket answer ${name}`);
   methods.set(name,answer);
  }
 }

 return {
  state,
  // A socket opened with the Engine key: it answers no request until it says so, and its live sessions stay with the
  // Engine, their turns running on, when it closes (section 8).
  opened(ws) {
   state.sockets.add(ws); numbers.set(ws,++opened);
   ws.on('close',()=>{ state.sockets.delete(ws); for(const chat of state.live.values()) chat.sockets.delete(ws); });
  },
  call,
  // A frame that is the client's answer to one of the Engine's requests (by its srq- id): its result settles it, and an
  // error (a client with no handler) withdraws it. Answers false for any other frame.
  answered(frame,ws=null) {
   if(typeof frame?.id!=='string'||frame.method!==undefined||!frame.id.startsWith(requestPrefix)) return false;
   if(numbers.has(ws)) state.heard.push({socket:numbers.get(ws),method:'answer',params:{request_id:frame.id}});
   const found=findRequest(frame.id);
   if(found) {
    const result=frame.error?{withdrawn:true}:frame.result&&typeof frame.result==='object'?frame.result:{};
    // A clarify's closing reply lays its answers over the ones locked (tools/clarify_batch.py settle_batch).
    found.settle(found.qids&&!frame.error?{answers:{...found.locked,...(result.answers&&typeof result.answers==='object'?result.answers:{})},outcome:result.answers?'submitted':'cancelled'}:result,null);
   }
   return true;
  },
 };
}
