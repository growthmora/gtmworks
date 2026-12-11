// An Agent's own saves reaching the Conversations already open (#2538, the class of #1923).
// Hermes builds a session's system prompt once, its Agent's SOUL.md and its Skill index in it, and replays the stored
// prompt on every later turn: a save of the instructions, or of which Skills are on, written or installed, reaches an
// open Conversation only once its prompt is rebuilt. The Engine's own profile-wide refresh is asked through gtmworks's
// plugin (lib/engine/plugin.mjs refreshPrompts); every session adopts it at its next turn. Called once the Engine holds the
// save: the save stands whatever this answers, and a refresh that cannot be asked is told to the person, who is then
// told the change reaches new Conversations only (`openKept` on the save's answer).
/** @param {{skills:{refreshPrompts:()=>Promise<{state:string}>}}} on an Engine handle of any profile
 * @returns {Promise<boolean>} whether the open Conversations were asked to rebuild their prompt */
export async function openConversationsRefreshed(on) {
 try { return (await on.skills.refreshPrompts()).state==='refreshed'; } catch { return false; }
}
