// What each of Hermes's side jobs is called on screen (#2700). The jobs themselves are the ones the Engine's description
// publishes (lib/side-jobs.mjs sideJobsOf); its own name for each is its key title-cased ("Mcp", "Tts Audio Tags", "Moa
// Reference"), which says nothing to a marketer and has no Arabic. So the pinned Engine's 19 side jobs
// (docs/engine-probes/settings-schema.md J1; v0.23.0 hermes_cli/config_defaults.py `auxiliary`) are named here in words,
// in both languages, by what each does; a side job a later Hermes adds keeps the Engine's own name until it is named here.
/** @type {Readonly<Record<string,string>>} */
const messages=Object.freeze({
 vision:'settingsSideJob_vision',compression:'settingsSideJob_compression',approval:'settingsSideJob_approval',
 review:'settingsSideJob_review',mcp:'settingsSideJob_mcp',title_generation:'settingsSideJob_title_generation',
 memory_query_rewrite:'settingsSideJob_memory_query_rewrite',tts_audio_tags:'settingsSideJob_tts_audio_tags',
 voice_chat:'settingsSideJob_voice_chat',triage_specifier:'settingsSideJob_triage_specifier',
 kanban_decomposer:'settingsSideJob_kanban_decomposer',profile_describer:'settingsSideJob_profile_describer',
 goal_judge:'settingsSideJob_goal_judge',group_router:'settingsSideJob_group_router',curator:'settingsSideJob_curator',
 monitor:'settingsSideJob_monitor',background_review:'settingsSideJob_background_review',
 moa_reference:'settingsSideJob_moa_reference',moa_aggregator:'settingsSideJob_moa_aggregator',
});
/** The side job's name in the reader's language, or the Engine's own for one not named here.
 * @param {(key:string)=>string} t @param {{job:string,name:string}} sideJob */
export const sideJobName=(t,{job,name})=>Object.hasOwn(messages,job)?t(messages[job]):name;
