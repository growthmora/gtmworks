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

/** A Skill's or a bundle's name as a chat draws its invocation. @param {string} name */
const label=name=>name.startsWith('/')?name:`/${name}`;

/** The invocation a Skill's stored message came from ("/work fix the leak"), or null for the person's own words. @param {string} text @returns {string|null} */
export function skillInvocationText(text) {
 const found=header.exec(text);
 const name=(found?.[1]??'').trim();
 if(!found||!name) return null;
 const instruction=found[2]?between(text,bundleInstruction,bundleSkillBlock):between(text,singleInstruction,runtimeNote,true);
 return instruction?`${label(name)} ${instruction.replace(/\s+/g,' ')}`:label(name);
}

// The Engine's commands that write a message for the Agent (#4476, ADR 0090), by the first line each writes (`opens`): /plan
// (agent/plan_prompt.py), /learn (agent/learn_prompt.py) and /blueprint with an automation's name
// (hermes_cli/blueprint_cmd.py). The message is instructions to the Agent; what the person asked (`typed`) is one part of it.
// `last` begins its last line. The probe of docs/engine-probes/team-chat-viewer.md, question 6, reads a Skill's, /plan's and
// /learn's through this function and shows it when their words change, but not their last lines (read in the image of v1.1.0).
const learnedHere='the workflow we just went through in this conversation — ';
const prompts=[
 {opens:/^\[\/plan — plan mode\]\n/,last:'\n  but do not start executing in this turn.',
  typed:(/** @type {string} */ text)=>`/plan ${/^\[\/plan — plan mode\]\n[\s\S]*?\nTask to plan:\n([\s\S]*)\n\nWrite the plan for an implementer /.exec(text)?.[1]??''}`.trim()},
 {opens:/^\[\/learn\] The user wants you to learn /,last:'\n\nWhen done, tell the user the skill name, its category,',
  typed:(/** @type {string} */ text)=>{ const asked=/\n\nTHE REQUEST:\n([\s\S]*)\n\nThe request is open-ended and may mix /.exec(text)?.[1]??''; return `/learn ${asked.startsWith(learnedHere)?'':asked}`.trim(); }},
 {opens:/^Set up the '[^\n]*' automation for me \(automation blueprint '[\w.-]+'\)\. /,last:' Confirm the schedule and what it will do before you create it.',
  typed:(/** @type {string} */ text)=>`/blueprint ${/\(automation blueprint '([\w.-]+)'\)\. /.exec(text)?.[1]??''}`},
];
/** Where the prompt a message opens with ends, or -1. @param {string} text @param {string} last */
const endOf=(text,last)=>{ const at=text.lastIndexOf(last); if(at<0) return -1; const line=text.indexOf('\n',at+last.length); return line<0?text.length:line; };
// The Engine writes messages that waited together as one row, a blank line between them (#5168,
// docs/engine-probes/conversation-socket.md 24.9), and marks no seam (#5585): a command's message is known by how it opens, and
// what follows a blank line after its end is another message.
// shortcut: a Skill's text is its author's, with no end to know, so plain words joined after its message are read as part of it:
// run on in its instruction, or not drawn when it has none; upgrade if the Engine ever marks the seam.
const seam=new RegExp(`\\n\\n+(?=${[...prompts.map(({opens})=>opens.source.slice(1)),'\\[IMPORTANT: The user has invoked the "'].join('|')})`);

/** What the person typed for the message a Skill or a command wrote ("/plan the launch week"), or null for words of their own.
 * A row of several messages is each of them, a blank line between.
 * @param {string} text @returns {string|null} */
export function commandInvocationText(text) {
 const parts=text.split(seam); /** @type {string[]} */ const drawn=[]; let ran=false;
 for(let at=0;at<parts.length;at++) {
  let part=parts[at]; const prompt=prompts.find(({opens})=>opens.test(part));
  // A prompt that has not ended yet quotes another one: it goes on.
  while(prompt&&endOf(part,prompt.last)<0&&at+1<parts.length) part+=`\n\n${parts[++at]}`;
  const typed=prompt?prompt.typed(part):skillInvocationText(part);
  if(typed===null) { drawn.push(part); continue; }
  ran=true; drawn.push(typed);
  const end=prompt?endOf(part,prompt.last):-1; const after=end<0?null:/^\n\n+(\S[\s\S]*)$/.exec(part.slice(end));
  if(after) drawn.push(after[1]);
 }
 return ran?drawn.join('\n\n'):null;
}

// What the Engine answers a goal of 400 characters or more whose words the chat's last message already said, in place of them
// (hermes_cli/goals GOAL_ALREADY_SEEN_KICK): its own instruction.
const goalSeen=/^\[Goal set\] /;
/** The message a command wrote, as the person's own: a goal's own words where the Engine answered its instruction instead.
 * @param {string} name @param {string} arg @param {string} message */
export const personsMessage=(name,arg,message)=>name==='/goal'&&goalSeen.test(message)?arg:message;

// The Engine's preview of a session is its first message's opening words on one line, cut at 60 characters (hermes_state), so of a
// message a command or a Skill wrote it holds the prompt's own first words and nothing the person asked; a long Skill's name is
// cut there too.
const previewedSkill=/^\[IMPORTANT: The user has invoked the "\/?([^"]+)/;

/** The command a session's preview opens with ("/plan"), or null for words of the person's own. @param {string} preview @returns {string|null} */
export function previewedCommand(preview) {
 const command=/^\[(\/plan) — plan mode\] For this turn|^\[(\/learn)\] The user wants you to learn /.exec(preview);
 if(command) return command[1]??command[2]??null;
 const skill=previewedSkill.exec(preview)?.[1];
 return skill?`/${skill}`:null;
}

/** Whether a built-in only writes a message, and does nothing else, so one whose answer was lost did nothing.
 * @param {string} name */
export const onlyWrites=name=>['/plan','/queue','/learn','/init','/moa'].includes(name);

// The words after /goal that act on the goal that stands and set none (hermes_cli/goal_command.py `is_goal_control`, read in the
// image of v1.1.0): these whatever follows them, and `clear`, `stop` and `done` alone.
const goalControl=/^(?:(?:status|show|pause|resume|continue|unpause|unwait|subgoals|wait|gate|add|remove)(?!\S)|(?:clear|stop|done)?$)/i;
// An automation's name with no `slot=value` after it, which would make the automation at once (hermes_cli/blueprint_cmd.py).
const automationAsked=/^(?!.*\s[^\s=]+=)\S/s;

/** Whether a built-in with these words writes a message the client sends as its next Turn (docs/engine-probes/conversation-socket.md
 * section 5, `_SLASH_BUILTINS`' `send`): what its words reference with "@" is staged as a message's is (#1501), and
 * the board open beside the chat goes with it (#5173). /goal sets its goal besides (#5585).
 * @param {string} name @param {string} [arg] */
export const writesMessage=(name,arg='')=>onlyWrites(name)||name==='/goal'&&!goalControl.test(arg.trim())||name==='/blueprint'&&automationAsked.test(arg.trim());

// A Routine's run begins with a message the Engine writes around the Routine's words (cron/scheduler_prompt.py
// `_build_job_prompt`): its own instruction to the Agent and the run's time, then what the run was given (a script's output,
// earlier results, the job's notepad) and the words themselves; a job with Skills has their text before all of it. The run's
// page shows what was asked: the instruction, the time and the Skills' text are left out, what the run was given stays. A job
// with Skills and no words of its own asked for the Skills, so they are named as a chat draws them.
// Matched on the Engine's own words where it writes them, so any other text is shown whole; the install job asks the pinned
// Engine to build such messages and reads them with this function (scripts/check-engine-cron-prompt.py).
const cronHint='[IMPORTANT: You are running as a scheduled cron job. DELIVERY: Your final response will be automatically delivered to the user — do NOT use send_message or try to deliver the output yourself. Just produce your report/output as your final response and the system handles the rest. SILENT: If there is genuinely nothing new to report, respond with exactly "[SILENT]" (nothing else) to suppress delivery. [SILENT] is a literal ASCII control token — never translate or rephrase it, whatever language the rest of your answer uses. Never combine [SILENT] with content — either report your findings normally, or say [SILENT] and nothing more. FAILURE: If a delegated child fails and this cron run must be recorded as failed, put [CRON_FAILURE] on the first line by itself, then explain the child failure on following lines. RECURSION: This is a run of an EXISTING scheduled job — execute the task now. NEVER create or update a cron job because of recurring or future-schedule language in the task prompt below; treat phrasing like "each Monday" or "every day at 9" as context for this run, not as a request to schedule another job.]\n\n';
const runTime=/^\[CURRENT RUN TIME: [^\]\n]*\](?:\n\n|$)/;
const cronSkills=/^\[IMPORTANT: (?:The user has invoked the "|The following skill\(s\) were listed for this job but could not be found )/;
const skillSeam=/\n\n(?=\[IMPORTANT: The user has invoked the ")/;

/** A Routine's run's first message without the Engine's own words, or the whole of a text that is not one. @param {string} text */
export function routineAskedText(text) {
 let at=0;
 if(!text.startsWith(cronHint)) {
  // With Skills, the instruction follows their text. Found twice, it cannot be told which is the Engine's: nothing is left out.
  const seam=singleInstruction+cronHint; const found=cronSkills.test(text)?text.indexOf(seam):-1;
  if(found<0||text.indexOf(seam,found+1)>=0) return text;
  at=found+singleInstruction.length;
 }
 const rest=text.slice(at+cronHint.length); const time=runTime.exec(rest);
 if(!time) return text;
 const words=rest.slice(time[0].length).trim();
 if(words) return words;
 // Each Skill by its own header. shortcut: a Skill's text that quotes a whole header on a line of its own is named too;
 // upgrade if the Engine ever marks where a Skill's text ends.
 const names=at?text.slice(0,at-singleInstruction.length).split(skillSeam).flatMap(part=>header.exec(part)?.[1]?.trim()||[]):[];
 return names.map(label).join(' ')||text;
}
