// What a Step's tool is called on the page (#1453, #4665, #5660): the keys of its words (lib/messages/conversation.en.json), as the
// call runs (`now`), once it ended (`done`) and, where several are worth counting, for more than one (`many`); undefined for a
// tool read by Hermes's own name for it. A person reads words, never a name, for the tools an Agent uses most, for Hermes's
// tool search (v0.23.0 tools/tool_labels.py _bridge_labels), for a tool that waits on a person, and for every tool of gtmworks's own
// plugin (lib/engine/gtmworks-plugin/): one with no words of its own here reads as its family's, so a new tool is never a raw name.
/** @typedef {{now:string,done:string,many?:string}} StepWords */
// Hermes's own question tool. Its call is drawn as the question's card, live and stored, and is no Step (#2834, #5523).
export const questionTool='clarify';
/** @type {Record<string,string>} */
const words={
 terminal:'stepCommand',process:'stepProcess',execute_code:'stepCode',read_file:'stepFile',write_file:'stepWrite',patch:'stepEdit',search_files:'stepFiles',
 web_search:'stepWeb',web_extract:'stepPage',skill_view:'stepSkill',skills_list:'stepSkills',skill_manage:'stepSkillWork',vision_analyze:'stepImage',image_generate:'stepImageMade',
 todo:'stepTodo',memory:'stepMemory',session_search:'stepEarlierChats',delegate_task:'stepSubagent',cronjob:'stepSchedule',cronjob_manage:'stepSchedule',
 tool_search:'stepSearchingTools',tool_describe:'stepReadingTools',
 clarify:'stepAsking',manage_connections:'stepConnectingApp',browser_vault:'stepSigningIn',
 gtmworks_offer_skill:'stepFindingSkill',gtmworks_offer_plugin:'stepFindingPlugin',gtmworks_voice_note:'stepVoiceNote',gtmworks_react:'stepReacting',gtmworks_read_zip:'stepReadingZip',gtmworks_listen:'stepListening',
 gtmworks_read_team:'stepReadingTeam',gtmworks_make_agent:'stepMakingAgent',gtmworks_change_agent_setting:'stepChangingAgent',
 whiteboard_list:'stepReadingBoard',whiteboard_read:'stepReadingBoard',whiteboard_make:'stepDrawingBoard',whiteboard_change:'stepDrawingBoard',gtmworks_question:'stepLeavingQuestion',gtmworks_figures:'stepReadingFigures',
 gtmworks_give_apps:'stepGivingApps',gtmworks_add_routine:'stepAddingRoutine',gtmworks_manage_webhook:'stepManagingWebhook',gtmworks_start_after:'stepStartingAfter',gtmworks_remove_agent:'stepRemovingAgent',gtmworks_pause_agents:'stepPausingAgents',
};
const families=/** @type {[RegExp,string][]} */([[/^(gtmworks_)?plan_/,'stepPlanBoard'],[/^gtmworks_/,'stepGtmworks'],[/^browser_/,'stepBrowser'],[/^kanban_/,'stepKanban']]);
const counts=new Set(['stepCommand','stepFile','stepWrite','stepEdit','stepPage','stepSkill','stepImage','stepImageMade']);
/** @param {string} tool @returns {StepWords|undefined} */
export function stepWords(tool) {
 const now=Object.hasOwn(words,tool)?words[tool]:families.find(([family])=>family.test(tool))?.[1];
 return now?{now,done:`${now}Done`,...(counts.has(now)?{many:`${now}Many`}:{})}:undefined;
}
/** Whether a call's subject is code: read left to right, in the mono font. @param {string} tool */
export const saysCode=tool=>['terminal','process','execute_code'].includes(tool);
// The tools whose subject is one path to a file.
export const saysFile=tool=>['read_file','write_file','patch'].includes(tool);
