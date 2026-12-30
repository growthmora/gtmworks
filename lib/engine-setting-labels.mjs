// The label of each Engine setting on gtmworks's list (#125), as a message key in both catalogues. Kept apart from the
// list and the Engine driver so the Activity log, which the browser draws, can name a setting without loading the
// driver (lib/engine-settings.mjs keeps the list and the calls).
export const settingLabels=Object.freeze({
 model:'settingModel',
 'delegation.model':'settingSubagentModel',
 'delegation.provider':'settingSubagentProvider',
 'delegation.max_concurrent_children':'settingSubagentLimit',
 'delegation.reasoning_effort':'settingSubagentEffort',
 'delegation.max_spawn_depth':'settingSubagentDepth',
 'memory.memory_enabled':'settingMemoryOn',
 'memory.memory_char_limit':'settingMemorySize',
 'memory.user_profile_enabled':'settingMemoryPeopleOn',
 'memory.user_char_limit':'settingMemoryPeopleSize',
 'memory.nudge_interval':'settingMemoryNudge',
 'memory.provider':'settingMemoryProvider',
 'curator.paused':'settingCuratorPaused',
 'curator.run':'settingCuratorRun',
 'memory.write_approval':'settingMemoryApproval',
 'skills.write_approval':'settingSkillsApproval',
 'display.personality':'settingPersonality',
 timezone:'settingTimezone',
 'agent.reasoning_effort':'settingReasoningEffort',
 'compression.enabled':'settingCompressionOn',
 'compression.threshold':'settingCompressionAt',
 'prompt_caching.cache_ttl':'settingPromptCache',
 'tool_output.max_bytes':'settingToolOutput',
 'tool_loop_guardrails.hard_stop_enabled':'settingLoopStop',
 'tts.speed':'settingVoiceSpeed',
 'stt.language':'settingSpeechLanguage',
 'sessions.auto_archive':'settingArchiveIdle',
 'sessions.auto_archive_days':'settingArchiveDays',
 'sessions.min_interval_hours':'settingArchiveInterval',
 'approvals.mode':'settingApprovalMode',
 'approvals.deny':'settingApprovalNeverRun',
 'approvals.denial_breaker_threshold':'settingApprovalBreaker',
 'security.redact_secrets':'settingRedactSecrets',
 'security.website_blocklist.enabled':'settingBlocklistOn',
 'security.website_blocklist.domains':'settingBlocklistSites',
 // What a Routine did with a risky step, one Agent's choice until every Agent's was held (#5582), named in the log.
 'approvals.cron_mode':'settingApprovalRoutine',
 // Not an Engine setting gtmworks lists: the Fallback model an Administrator applies to every Agent (#937), named in the log.
 fallback_model:'settingFallbackModel',
 // The two write approvals read as one act of the main Agent's settings tool (#1134), named in the log.
 learning_mode:'settingsLearning',
 // The image backend an Administrator applies to every Agent (#1131), named in the log.
 image_provider:'settingImageProvider',
 // The web search an Administrator applies to every Agent (#3707), named in the log.
 web_search:'settingWebSearch',
 // The video backend an Administrator applies to every Agent (#3707), named in the log.
 video_provider:'settingVideoProvider',
 // The Mixture of Agents an Administrator applies to every Agent (#3707), named in the log.
 moa_preset:'settingMoa',
});

/** @param {unknown} key */
export const settingLabelKey=key=>typeof key==='string'&&Object.hasOwn(settingLabels,key)?settingLabels[key]:'settingUnknown';
