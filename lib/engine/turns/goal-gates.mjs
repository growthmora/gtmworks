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

/** What the Engine said stands on a chat, looked at for a gate: one is removed, else the goal is paused. With no `control` it is
 * read first. `held` is the chat's or the watch's record: `gating` is the look on its way, waited for before a Turn is begun, and
 * a gate told of meanwhile (`gateAgain`) is looked at after it with a fresh read, inside the same promise; `gateKept` names the
 * goal whose gate would not go, left alone while it is paused and tried again once someone resumes it. Each of `ask` rejects
 * when the Engine did not do it; an Engine that answers nothing holds up no message, which goes to that same Engine.
 * @param {{gating?:Promise<void>|null,gateAgain?:boolean,gateKept?:unknown}} held @param {any} control
 * @param {{clear:()=>Promise<unknown>,read:()=>Promise<any>,pause:()=>Promise<unknown>}} ask @returns {Promise<void>} */
export function withoutGates(held,control,ask) {
 if(control!==undefined&&!gated(control)) return Promise.resolve();
 if(held.gating) { held.gateAgain=true; return held.gating; }
 const look=async(/** @type {any} */ told)=>{
  let now=told??await ask.read().catch(()=>null);
  if(!gated(now)||now.goal.status!=='active'&&held.gateKept===now.goal.created_at) return;
  const cleared=now.goal.created_at;
  await ask.clear().catch(()=>{});
  now=await ask.read().catch(()=>now);
  if(!gated(now)) return;
  // Another goal took its place meanwhile: its gate was not asked to go yet.
  if(now.goal.created_at!==cleared) { held.gateAgain=true; return; }
  held.gateKept=now.goal.created_at;
  console.error('A goal\'s gate could not be removed; pausing the goal');
  if(now.goal.status==='active') await ask.pause().catch(()=>{});
 };
 held.gating=(async()=>{
  try {
   held.gateAgain=false; await look(control);
   while(held.gateAgain) { held.gateAgain=false; await look(undefined); }
  } finally { held.gating=null; }
 })();
 return held.gating;
}
