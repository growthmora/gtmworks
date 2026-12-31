// The socket holder (ADR 0046 items 1 and 2, #1473): a private Conversation's Turns run on the Engine's own chat channel,
// the management listener's JSON-RPC socket (/api/ws, tui_gateway/ in the pinned v0.23.0), as Hermes Desktop's chat
// drives it (docs/engine-probes/conversation-socket.md). This one process of gtmworks, the web server, holds one socket
// for each Engine, opened by the first act on it and kept open; nothing a person's page holds is on it. It says it
// answers the Engine's own requests (client.capabilities), so a Turn's Steps and its approvals are followed with no page
// open, and after a drop it resumes each session with a Turn open and plays back, by sequence number, what it missed.
//
// Its interface is a Conversation's acts and a Conversation's events: open its session (in a project's folder, #1497),
// send a message, steer its running Turn (#1499), stop its Turn, run it again from one of the person's messages (regenerate and edit, #1504), react to one of its messages, branch it into a new session (#1491), stage a file or
// an image a person referenced with "@" and read the toolsets it offers (#1501); read the shelf above the box (its
// background processes, its goal and its to-do list), stop a process and pause, resume or clear the goal (#1508); an Agent's projects read, made, changed
// and deleted, and an idea asked of its model;
// and "the events of this Conversation since N", in gtmworks's own words (a Turn began, its thinking's next words, a Step started or
// ended, the reply's next words, the Turn ended). Only this module and its concerns under turns/ name a socket method, a live session id or a frame:
// a Conversation is known here by gtmworks's own id and by its stored session id, which the Engine's session routes read.
// A Team chat's watch (#2081): the Agent's Bot Chat watched through gtmworks's plugin inside its Engine while a Member has it
// open, its Turn's events kept as a Conversation's are (turns/watch.mjs).
// One more act, import (#1498): a Claude Code or Codex session file a person uploads is written under the Engine's own
// HOME through its files route, where session.foreign.* finds it, imported into the Agent's profile by its handle, and
// the file removed again; the Engine reads only its own disk (docs/engine-probes/conversation-socket.md, section 14).
// It keeps the events of a Conversation's last two Turns in memory, for the last keptChats Conversations, and nothing
// else; gtmworks stores none of it (ADR 0033), and a Turn's record is the Engine's session, read through the routes it
// is read with today.
//
// The holder is a module per concern of a Turn under lib/engine/turns/, with the socket they share in socket.mjs, and
// docs/conversation-code.md says which concern lives where: read it before you change the Conversation (#1753). This
// file only gathers their acts, so the code that drives a Conversation imports one module.

export { openTurnsOf, turnWaits } from '../open-turns.mjs';
export { openTurns, sendOpening } from './turns/open.mjs';
export { choose, readChoice, readPicked } from './turns/choice.mjs';
export { readOptions, setOption } from './turns/options.mjs';
export { lostAnswer, sendTurn } from './turns/send.mjs';
export { stopTurn } from './turns/stop.mjs';
export { rerunTurn } from './turns/rerun.mjs';
export { steeredBefore, steerTurn } from './turns/steer.mjs';
export { armableRetry, armRetry, cancelScheduledRetry, letRetryGo, scheduledRetry } from './turns/retry.mjs';
export { askedTurn, answerTurn, chooseTurn } from './turns/requests.mjs';
export { leaveBox } from './turns/connections.mjs';
export { giveSignIn, giveTeamSignIn, teamSignIn } from './turns/sign-ins.mjs';
export { commandsMoved, commandWaits, completeCommand, readCommands, runCommand } from './turns/commands.mjs';
export { backgroundOf, runSide, readAgents } from './turns/side.mjs';
export { attachReference, detachImage, readToolsets } from './turns/references.mjs';
export { attachTeamChatFiles, copyFilesToWork, removeWorkCopies } from './turns/team-files.mjs';
export { reactTurn } from './turns/reactions.mjs';
export { branchTurns } from './turns/branch.mjs';
export { openTurn, forwardedTurn, unansweredTurn, stoppableTurn, heldSession, stopMarked, markSettled, turnEnded, turnRow, turnUid, turnKey, turnRows, turnMessages, thoughtTimes, turnEvents, turnActivity, followTurns } from './turns/read.mjs';
export { claimTurns, turnsWriter } from './turns/writer.mjs';
export { turnSettled } from './turns/served.mjs';
export { subagents, followSubagents } from './turns/subagents.mjs';
export { importSession } from './turns/import.mjs';
export { runningSessions, recoverTurns } from './turns/resume.mjs';
export { readProjects, listProjects, listProjectsOf, makeProject, changeProject, deleteProject, generateIdea } from './turns/projects.mjs';
export { forgetTurns } from './turns/socket.mjs';
export { watchTeamChat, watchingTeamChat, followTeamChat, answerTeamChatPrompt, teamChatAsk, teamChatAnswered, teamChatUnsettled, teamChatKey, forgetWatches } from './turns/watch.mjs';
export { stopTeamChatTurn } from './turns/team-stop.mjs';
export { runTeamChatCommand } from './turns/team-command.mjs';
export { beforeTeamMessage, controlTeamChat, stopTeamSubagent } from './turns/team-shelf.mjs';
export { readShelf, standingWork, followShelf, withShelf, stopProcess, stopSubagent, actOnGoal, tasksDone } from './turns/shelf.mjs';

/** @typedef {import('./turns/events.mjs').TurnEvent} TurnEvent */
/** @typedef {import('./turns/events.mjs').TurnSteer} TurnSteer */
/** @typedef {import('./turns/subagents.mjs').SubagentView} SubagentView */
/** @typedef {import('./turns/requests.mjs').AskedPart} AskedPart */
/** @typedef {import('./turns/requests.mjs').TurnChoice} TurnChoice */
/** @typedef {import('./turns/requests.mjs').TurnAsk} TurnAsk */
/** @typedef {import('./turns/requests.mjs').TurnSettled} TurnSettled */
/** @typedef {import('./turns/retry.mjs').TurnLimit} TurnLimit */
/** @typedef {import('./turns/commands.mjs').CommandAnswer} CommandAnswer */
/** @typedef {import('./turns/projects.mjs').Project} Project */
/** @typedef {import('./turns/shelf.mjs').ShelfView} ShelfView */
/** @typedef {import('./turns/subagents.mjs').ShelfSubagent} ShelfSubagent */
/** @typedef {import('./turns/team-shelf.mjs').TeamShelf} TeamShelf */
/** @typedef {import('./turns/team-shelf.mjs').TeamShelfAct} TeamShelfAct */
/** @typedef {import('./turns/shelf.mjs').LiveShelf} LiveShelf */
