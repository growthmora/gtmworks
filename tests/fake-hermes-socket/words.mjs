import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Part of the fake Engine's chat socket (tests/fake-hermes-socket.mjs, #1462), a file per concern since #1753: the
// Engine's own words, numbers and commands catalogue, as docs/engine-probes/conversation-socket.md recorded them.

// The requests a client that answers them is told the Engine may send (the probe's line 1.3).
export const serverRequests=['approval','clarify','device.authorize','device.cancel','device.exec','device.release','display.install.sudo','plugin.request',
 'preview.act','preview.read','secret','setup_beat','sudo','terminal.read','theme.apply','theme.pick','tour','vault.code','vault.save_login','vault.unlock_prompt','window.read'];
// The plugin gate's refusals of an action, worded as tools/approval.py's _ACTION_GATE words them (lines 4.4 and 4.7).
const stopAction=' The user has NOT consented to this action. Do NOT retry it, do NOT rephrase it, and do NOT attempt the same outcome via a different path.';
export const approvalDenied=`BLOCKED: Action denied by user.${stopAction}`;
export const approvalWithdrawn=`BLOCKED: Action approval was withdrawn before the user answered (the attached client cannot answer approval requests (update the Hermes app)).${stopAction}`;
// Read in code, not run: an approval nobody answers within its time limit (approvals.timeout, 300 s by default).
export const approvalTimedOut=`BLOCKED: Action timed out without user response.${stopAction} Silence is not consent.`;
// A turn stopped before any step leaves this row (line 2.6, docs/engine-probes/stopped-turn.md), and so does a turn the
// model's rate limit ended (15.3).
export const failedTurnText='Your request was not processed. Send it again if you still want me to carry it out.';
export const rateLimited='HTTP 429: Rate limit reached for requests';
// Read in code, not run by the probe (tui_gateway/session_auto_continue.py, session_history.py): the note a turn the
// Engine's process death cut is sent again with, when a resume finds its crash marker fresh.
export const autoContinueNote=prompt=>`[System note: Your previous turn was interrupted mid-run — the app or its backend process stopped before the turn could finish. Some of the work may already be complete; check the current state before redoing anything, then finish the task. The interrupted request was:]\n\n${prompt}`;
// The seventeen fields of a session's usage (lines 1.9 and 6.1).
export const usageFields=['model','input','output','reasoning','prompt','completion','total','calls','context_used','context_max','context_percent',
 'context_source','context_estimated','compressions','avg_latency_s','avg_tps','active_subagents'];
// The pinned Engine's built-in commands, their categories, words and aliases, as the probe recorded the whole catalogue
// (line 5.6, docs/engine-probes/conversation-socket/commands.json, #1490).
export const recordedCatalogue=JSON.parse(readFileSync('docs/engine-probes/conversation-socket/commands.json','utf8'));
export const knownCommands=recordedCatalogue.commands.map(command=>command.name.slice(1));
// The built-ins that write a message the client sends as its next turn (_SLASH_BUILTINS' `send`, lines 5.12): slash.exec
// answers them as command.dispatch does. Read in code: /queue with no prompt is refused with its usage.
// /plan and /learn write the Engine's own prompts, the same on every session (agent/plan_prompt.py, agent/learn_prompt.py; #5068).
export const sendingCommands={plan:arg=>planMessage(arg),queue:arg=>arg,learn:arg=>learnMessage(arg),moa:arg=>arg,blueprint:arg=>blueprintMessage(arg)};
// The notice a built-in's `send` comes with (line 17.17: /moa's model for this one turn).
export const sendingNotices={moa:'MoA one-shot queued with preset default; previous model will be restored after this turn.'};
// What /goal answers for a goal the last message already said (hermes_cli/goals/manager.py GOAL_ALREADY_SEEN_KICK, v1.1.0; #5574).
export const goalSeenKick='[Goal set] Continue with the goal you were just given; there is no need to re-read it.';
// The slash worker's progress line before a /skills answer (lines 17.25 to 17.34), and the write-approval review's words
// (hermes_cli/write_approval_commands.py, lines 17.25 to 17.34).
export const skillsProgress='⏳ Processing skills command...\n';
// A Skill's message as build_skill_invocation_message writes it (line 5.7, 5.9): the Engine's header, the Skill, the request.
export const skillMessage=(name,content,arg)=>`[IMPORTANT: The user has invoked the "${name}" skill, indicating they want you to follow its instructions. The full skill content is loaded below.]\n\n${content}${arg?`\n\nThe user has provided the following instruction alongside the skill invocation: ${arg}`:''}`;

// On a Bot Chat (#4476, docs/engine-probes/team-chat-viewer.md question 6): the built-ins the Engine's gateway refuses as
// `unsupported_command`, the ones it runs while a turn does, and the messages /plan and /learn write (agent/plan_prompt.py,
// agent/learn_prompt.py), their rules cut to a line and each ended as the
// Engine ends it, which is where a message joined after it begins (#5585).
export const botChatRefuses=['history','retry','undo','bg','btw','agents','journey','queue','steer','config','reload','logs','stop','egress'];
export const runsWhileWorking=['goal','loop','cron','version','profile','platforms','autoprune','whoami','help'];
export const planMessage=arg=>`[/plan — plan mode]\n\nFor this turn, you are in PLAN MODE — planning only.\n\n${arg?`Task to plan:\n${arg}\n`:'No explicit task was given with /plan — infer the task from the current conversation context.\n'}\nWrite the plan for an implementer with zero context for the codebase and\nquestionable taste.

- After saving the plan, reply briefly with what you planned and the saved
  path, and offer to execute it —
  but do not start executing in this turn.
`;
// /blueprint with an automation's name (hermes_cli/blueprint_cmd.py), as commandInvocationText reads it; without one it answers words.
export const blueprintMessage=arg=>`Set up the '${arg}' automation for me (automation blueprint '${arg.split(/\s/)[0]}'). Ask me for each detail you need.

Once you have my answers, create the job by calling the cronjob tool. Confirm the schedule and what it will do before you create it.`;
export const learnMessage=arg=>`[/learn] The user wants you to learn a reusable skill from the request below, and save it.\n\nTHE REQUEST:\n${arg||'the workflow we just went through in this conversation — review the steps taken and distill them into a reusable skill'}\n\nThe request is open-ended and may mix two kinds of content, in any order.

When done, tell the user the skill name, its category, a one-line summary of what it captured, and — for a knowledge-base skill — the list of reference files it can load on demand.`;

// The largest image image.attach_bytes takes (line 18.17).
export const attachImageMost=25*1024*1024;
// The Engine's own requests are numbered srq-<12 hex> (server_requests.py), never like a client's integer ids.
export const requestPrefix='srq-';
export const hex=length=>randomUUID().replaceAll('-','').slice(0,length);
// A tool's answer as the Engine stores it: Python's json.dumps, a space after each colon and comma.
export function pythonJson(value) {
 if(Array.isArray(value)) return `[${value.map(pythonJson).join(', ')}]`;
 if(value&&typeof value==='object') return `{${Object.entries(value).map(([key,item])=>`${JSON.stringify(key)}: ${pythonJson(item)}`).join(', ')}}`;
 return JSON.stringify(value??null);
}
// The Engine's file tools write only under its safe root (line 16.6's probe was refused elsewhere).
export const safeRoot='/work';

// What follows a command, as the Engine completes it (#1509, lines 21.1 to 21.8): a profile's personalities (with the
// first words of each), a command's subcommands (hermes_cli/commands.py `subcommands`), and nothing for most commands.
export const commandArguments={
 personality:[['none','clear personality overlay'],['helpful','You are a helpful, friendly AI assistant…'],['concise','You are a concise assistant. Keep respon…'],['technical','You are a technical expert. Provide deta…'],['creative','You are a creative assistant. Think outs…']],
 skills:['search','browse','inspect','install','audit','pending','approve','reject','diff','approval'].map(sub=>[sub,'']),
 reasoning:['none','minimal','low','medium','high','xhigh','max','ultra','show','hide','on','off','full','clamp','--global'].map(sub=>[sub,'']),
 cron:['list','add','create','edit','pause','resume','run','remove'].map(sub=>[sub,'']),
};
