// What the driver knows that is no call to a Company's Engine: names, limits and shapes the library reads beside the handle,
// and the Turns this process holds. They come through lib/engine/handle.mjs, so nothing outside the handle imports the
// driver (ADR 0009, #784). Kept apart from it, as surfaces.mjs is, so its table stays under the Conversation shape's
// 600-line bound: one more name goes here.
export { signInProviders } from '../providers.mjs';
export { essentialSkill, reviewSkill } from '../skills.mjs';
// What a hub Skill's identifier and name may be (#1259), checked before the Engine is asked.
export { hubIdentifier, hubSkillName } from '../skill-hub.mjs';
// What a catalogue plugin's name, commit and keys may be (#4564), checked before the Engine is asked.
export { catalogPluginName, pluginCommit, pluginKeyName } from '../agent-plugins.mjs';
export { speakLimit, speechEnvs } from '../speech.mjs';
export { listedBotChat, agentTurn, handleOfProfile, isWakeTurn } from '../bot-chat.mjs';
export { holdsStarts, sourceKey } from '../routine-after.mjs';
export { holdsLook, isRoutineLook } from '../routine-looks.mjs';
export { isRoutineSchedule, isRoutineSkills, isRoutineOptions, holdsOptions, isBlueprintKey, runningSince } from '../routines.mjs';
export { attachedFile, generatedFolder, libraryRoot, workSegments, isSharedSpace, looksBinary, previewLimit } from '../files.mjs';
// The Engine's own cap for a Card's file (#843), for a check before anything is sent.
export { cardFileLimit } from '../board.mjs';
// The Engine's read routes one Settings read asks together, kept for that read alone (#2478).
export { inReadScope, readScope, readStats } from '../read-scope.mjs';
export { readPath } from '../read-paths.mjs';
// A turn's tool calls as a reply's steps (#875), read beside the messages of the same page; the driver's own reading.
export { stepsBetween, stepsOfRow } from '../sessions.mjs';
// The Engine's rule for a scheduled run that sends nothing (#1825), read with a run's own messages.
export { isSilentReply } from '../sessions.mjs';
// The calls the Engine's bridge carries inside its own (#1453), read for what a refused one asked (#5057).
export { bridgeCall, callsInside } from '../sessions.mjs';
// A question's words and choices without the Engine's own hint and mark (#1328), as the live card reads them.
export { askedChoices, askedText } from '../runs.mjs';
// What a webhook may be called (#4203), checked before an Engine is asked.
export { isWebhookName } from '../webhooks.mjs';
// The Engine's own limit on one wake.feed (#1506).
export { feedLimit as wakeFeedLimit } from '../wake.mjs';
// The management listener's address of a connection, built where its port is known; the install checks name it (#1080).
export { managementAddress, nothingConnected } from '../transport.mjs';
// A Conversation's Turns as the socket holder follows them (#1473): read by the Conversation's own id, with no Engine call.
export { backgroundOf, followSubagents, followTurns, heldSession, stopMarked, markSettled, armableRetry, armRetry, cancelScheduledRetry, openTurn, forwardedTurn, unansweredTurn, sendOpening, scheduledRetry, steeredBefore, stoppableTurn, thoughtTimes, turnActivity, turnEnded, turnEvents, turnKey, turnMessages, turnRow, turnUid, turnSettled, turnWaits, turnsWriter, claimTurns, teamChatKey } from '../turns.mjs';
// The Engine's requests a Turn waits on (#1484), read and answered by the Conversation's id in this process, which holds
// the socket they came on: no Engine call is made to read one.
export { askedTurn, answerTurn, chooseTurn, giveSignIn, leaveBox } from '../turns.mjs';
// The shelf above the box (#1508): its background processes, goal and to-do list read and acted on by the Conversation's
// id, on the socket this process holds; whether the Agent finished its to-do list, with no Engine call.
export { readShelf, standingWork, withShelf, stopProcess, stopSubagent, actOnGoal, tasksDone } from '../turns.mjs';
