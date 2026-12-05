// A Skill run from "/" in a private Conversation (#1490) is stored by the Engine as the Skill's whole expanded message,
// for the model; REST gives that row as it is (docs/engine-probes/conversation-socket.md, 5.9). The socket's history
// shows the invocation the person typed instead (5.10), and Hermes Desktop has the same projection on the client
// (apps/shared/src/skill-scaffold.ts, skillInvocationText), whose markers mirror agent/skill_commands.py byte for byte.
// gtmworks reads the session through REST, so it projects the row the same way: what the person sees is "/skill words".
// The header is the message's first line, whole: a bundle or a single Skill is told by it alone, never by words below it.
const header=/^\[IMPORTANT: The user has invoked the "([^"\n]*)" (?:(skill bundle,)[^\]\n]*|skill,[^\]\n]*The full skill content is loaded below\.)\]/;
const singleInstruction='\n\nThe user has provided the following instruction alongside the skill invocation: ';
const runtimeNote='\n\n[Runtime note:';
const bundleInstruction='\nUser instruction: ';
const bundleSkillBlock='\n\n[Loaded as part of the ';

/** Text after the first (or last) `marker`, up to `end`; '' when the marker is absent. @param {string} text @param {string} marker @param {string} end */
function between(text,marker,end,fromEnd=false) {
 const index=fromEnd?text.lastIndexOf(marker):text.indexOf(marker);
 if(index<0) return '';
 const tail=text.slice(index+marker.length); const stop=tail.indexOf(end);
 return (stop>=0?tail.slice(0,stop):tail).trim();
}

/** The invocation a Skill's stored message came from ("/work fix the leak"), or null for the person's own words. @param {string} text @returns {string|null} */
export function skillInvocationText(text) {
 const found=header.exec(text);
 const name=(found?.[1]??'').trim();
 if(!found||!name) return null;
 const label=name.startsWith('/')?name:`/${name}`;
 const instruction=found[2]?between(text,bundleInstruction,bundleSkillBlock):between(text,singleInstruction,runtimeNote,true);
 return instruction?`${label} ${instruction.replace(/\s+/g,' ')}`:label;
}
