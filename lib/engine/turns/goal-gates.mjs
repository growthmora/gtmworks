// A goal's gates (#5553): command lines the Engine runs on its own machine after each Turn of the goal. No Role adds one
// (lib/engine-commands.mjs), and a goal that holds one from before has it removed here as soon as the Engine says so, with the
// Engine's own `/goal gate clear`, sent by the server and through no person's Role: `session.control` takes no act on a gate.
// A goal whose gates stay is paused, so no Turn of it goes on to run them. A private Conversation's (shelf.mjs) and a Team
// chat's (team-shelf.mjs) alike, each by its own way to the Engine.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** The Engine's `/goal` words that remove every gate. */
export const clearGates={name:'goal',arg:'gate clear'};

/** @param {any} control */
const gated=control=>Array.isArray(control?.goal?.gates)&&control.goal.gates.length>0;

/** The `/goal` words that begin the goal's next Turn at once (hermes_cli/goal_command.py `_RESUME_VERBS`). @param {string} name @param {string} arg */
export const resumesGoal=(name,arg)=>name.replace(/^\//,'')==='goal'&&/^\s*(?:resume|continue|unpause)(?!\S)/i.test(arg);

/** What the Engine said stands on a chat, looked at for a gate: one is removed, else the goal is paused. Answers whether a gate
 * stays, so nothing resumes that goal. With no `control` the goal is read first and its gate always asked to go: before a Turn or
 * a Resume. `held` is the chat's or the watch's record: `gating` is the look on its way, waited for before a Turn is begun, and
 * a gate told of meanwhile (`gateAgain`) is looked at after it with a fresh read, inside the same promise; `gateKept` names the
 * goal whose gate would not go, whose own updates while it is paused ask for nothing more. Each of `ask` rejects when the
 * Engine did not do it; an Engine that answers nothing holds up no message, which goes to that same Engine.
 * @param {{gating?:Promise<boolean>|null,gateAgain?:'told'|'asked'|null,gateKept?:unknown}} held @param {any} control
 * @param {{clear:()=>Promise<unknown>,read:()=>Promise<any>,pause:()=>Promise<unknown>}} ask @returns {Promise<boolean>} */
export function withoutGates(held,control,ask) {
 const why=control===undefined?'asked':'told';
 if(why==='told'&&!gated(control)) return Promise.resolve(false);
 if(held.gating) { if(held.gateAgain!=='asked') held.gateAgain=why; return held.gating; }
 const look=async(/** @type {any} */ told,/** @type {'told'|'asked'} */ why)=>{
  let now=told??await ask.read().catch(()=>null);
  if(!gated(now)) return false;
  if(why==='told'&&now.goal.status!=='active'&&held.gateKept===now.goal.created_at) return true;
  const cleared=now.goal.created_at;
  await ask.clear().catch(()=>{});
  now=await ask.read().catch(()=>now);
  if(!gated(now)) return false;
  // Another goal took its place meanwhile: its gate was not asked to go yet.
  if(now.goal.created_at!==cleared) { held.gateAgain='asked'; return true; }
  held.gateKept=now.goal.created_at;
  console.error('A goal\'s gate could not be removed; pausing the goal');
  if(now.goal.status==='active') await ask.pause().catch(()=>{});
  return true;
 };
 held.gating=(async()=>{
  try {
   held.gateAgain=null; let stays=await look(control,why);
   while(held.gateAgain) { const again=held.gateAgain; held.gateAgain=null; stays=await look(undefined,again); }
   return stays;
  } finally { held.gating=null; }
 })();
 return held.gating;
}
