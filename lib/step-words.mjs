// What a Step's tool is called on the page (#1453, #4665): the key of its words (lib/messages/conversation.en.json), or
// undefined for a tool read by Hermes's own name for it. A person reads words, never a name, for Hermes's tool search (v0.23.0
// tools/tool_labels.py _bridge_labels), for a tool that waits on a person, and for every tool of gtmworks's own plugin
// (lib/engine/gtmworks-plugin/): one with no words of its own here reads as its family's, so a new tool is never a raw name.
// Hermes's own question tool. Its call is drawn as the question's card, live and stored, and is no Step (#2834, #5523).
export const questionTool='clarify';
/** @type {Record<string,string>} */
const words={
 tool_search:'stepSearchingTools',tool_describe:'stepReadingTools',
 clarify:'stepAsking',manage_connections:'stepConnectingApp',browser_vault:'stepSigningIn',
 gtmworks_offer_skill:'stepFindingSkill',gtmworks_offer_plugin:'stepFindingPlugin',gtmworks_voice_note:'stepVoiceNote',gtmworks_react:'stepReacting',gtmworks_read_zip:'stepReadingZip',gtmworks_listen:'stepListening',
 gtmworks_read_team:'stepReadingTeam',gtmworks_make_agent:'stepMakingAgent',gtmworks_change_agent_setting:'stepChangingAgent',
 whiteboard_list:'stepReadingBoard',whiteboard_read:'stepReadingBoard',whiteboard_make:'stepDrawingBoard',whiteboard_change:'stepDrawingBoard',gtmworks_question:'stepLeavingQuestion',
 gtmworks_give_apps:'stepGivingApps',gtmworks_add_routine:'stepAddingRoutine',gtmworks_manage_webhook:'stepManagingWebhook',gtmworks_start_after:'stepStartingAfter',gtmworks_remove_agent:'stepRemovingAgent',
};
/** @param {string} tool @returns {string|undefined} */
export const stepWords=tool=>Object.hasOwn(words,tool)?words[tool]:/^(gtmworks_)?plan_/.test(tool)?'stepPlanBoard':tool.startsWith('gtmworks_')?'stepGtmworks':undefined;
