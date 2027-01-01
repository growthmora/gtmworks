// Which Pause holds an Agent, of those a Member is shown (#5938, ADR 0105): read by the line on every screen and the press beside it.

/** One Pause as a Member reads it: no Agent for the whole team, no person for the main Agent's own, and no `by` for a person whose name is gone.
 * @typedef {{agent:string|null,name:string|null,person:string|null,by:string|null,reason:string,at:string}} Paused */

/** What holds an Agent now: its own Pause before the team's. @template {Pick<Paused,'agent'|'person'>} One
 * @param {One[]|null|undefined} pauses @param {string} agent the Agent as the pauses name it
 * @param {boolean} [main] the main Agent, which its own Pause of the team leaves working @returns {One|undefined} */
export const pauseOf=(pauses,agent,main=false)=>pauses?.find(one=>one.agent===agent)??pauses?.find(one=>one.agent===null&&(!main||one.person!==null));

/** The whole team, where an Agent's profile would stand in what the Engine says (gtmworks-plugin/pause.py). */
export const wholeTeam='team';
