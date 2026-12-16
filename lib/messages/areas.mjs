// The interface text every route loads, one pair of files per area (#2523): `areas/<area>.en.json` and
// `areas/<area>.ar.json`, the area named after the screen or feature that shows the words. A ticket adds its words to
// its area's pair, and starts a new pair, with its two lines here, rather than growing another area's: two tickets on
// different areas then never edit one file. `scripts/check-i18n.mjs` fails a key two areas define, a key one language
// lacks, a pair without this list or a list without its pair, and a word in `common` that every screen does not say.
// The catalogues beside this folder (`apps`, `conversation`, ...) are a component's own, kept out of the catalogue every
// route loads, and are not listed here.
import activityLinesEn from './areas/activity-lines.en.json' with { type: 'json' };
import activityLinesAr from './areas/activity-lines.ar.json' with { type: 'json' };
import activityLogEn from './areas/activity-log.en.json' with { type: 'json' };
import activityLogAr from './areas/activity-log.ar.json' with { type: 'json' };
import agentEn from './areas/agent.en.json' with { type: 'json' };
import agentAr from './areas/agent.ar.json' with { type: 'json' };
import agentAdvancedEn from './areas/agent-advanced.en.json' with { type: 'json' };
import agentAdvancedAr from './areas/agent-advanced.ar.json' with { type: 'json' };
import agentDetailsEn from './areas/agent-details.en.json' with { type: 'json' };
import agentDetailsAr from './areas/agent-details.ar.json' with { type: 'json' };
import agentEmptyChatEn from './areas/agent-empty-chat.en.json' with { type: 'json' };
import agentEmptyChatAr from './areas/agent-empty-chat.ar.json' with { type: 'json' };
import agentLibraryEn from './areas/agent-library.en.json' with { type: 'json' };
import agentLibraryAr from './areas/agent-library.ar.json' with { type: 'json' };
import agentLookEn from './areas/agent-look.en.json' with { type: 'json' };
import agentLookAr from './areas/agent-look.ar.json' with { type: 'json' };
import agentMemoryEn from './areas/agent-memory.en.json' with { type: 'json' };
import agentMemoryAr from './areas/agent-memory.ar.json' with { type: 'json' };
import agentScreenEn from './areas/agent-screen.en.json' with { type: 'json' };
import agentScreenAr from './areas/agent-screen.ar.json' with { type: 'json' };
import agentToolsetsEn from './areas/agent-toolsets.en.json' with { type: 'json' };
import agentToolsetsAr from './areas/agent-toolsets.ar.json' with { type: 'json' };
import allConversationsEn from './areas/all-conversations.en.json' with { type: 'json' };
import allConversationsAr from './areas/all-conversations.ar.json' with { type: 'json' };
import boardEn from './areas/board.en.json' with { type: 'json' };
import boardAr from './areas/board.ar.json' with { type: 'json' };
import boardArchiveEn from './areas/board-archive.en.json' with { type: 'json' };
import boardArchiveAr from './areas/board-archive.ar.json' with { type: 'json' };
import boardCardEn from './areas/board-card.en.json' with { type: 'json' };
import boardCardAr from './areas/board-card.ar.json' with { type: 'json' };
import boardOrchestrationEn from './areas/board-orchestration.en.json' with { type: 'json' };
import boardOrchestrationAr from './areas/board-orchestration.ar.json' with { type: 'json' };
import businessLinesEn from './areas/business-lines.en.json' with { type: 'json' };
import businessLinesAr from './areas/business-lines.ar.json' with { type: 'json' };
import chatsEn from './areas/chats.en.json' with { type: 'json' };
import chatsAr from './areas/chats.ar.json' with { type: 'json' };
import commandLineEn from './areas/command-line.en.json' with { type: 'json' };
import commandLineAr from './areas/command-line.ar.json' with { type: 'json' };
import commandSearchEn from './areas/command-search.en.json' with { type: 'json' };
import commandSearchAr from './areas/command-search.ar.json' with { type: 'json' };
import commonEn from './areas/common.en.json' with { type: 'json' };
import commonAr from './areas/common.ar.json' with { type: 'json' };
import companyHermesAgentsEn from './areas/company-hermes-agents.en.json' with { type: 'json' };
import companyHermesAgentsAr from './areas/company-hermes-agents.ar.json' with { type: 'json' };
import companyKnowledgeEn from './areas/company-knowledge.en.json' with { type: 'json' };
import companyKnowledgeAr from './areas/company-knowledge.ar.json' with { type: 'json' };
import composerEn from './areas/composer.en.json' with { type: 'json' };
import composerAr from './areas/composer.ar.json' with { type: 'json' };
import composerAttachmentsEn from './areas/composer-attachments.en.json' with { type: 'json' };
import composerAttachmentsAr from './areas/composer-attachments.ar.json' with { type: 'json' };
import connectedToolsEn from './areas/connected-tools.en.json' with { type: 'json' };
import connectedToolsAr from './areas/connected-tools.ar.json' with { type: 'json' };
import conversationImportEn from './areas/conversation-import.en.json' with { type: 'json' };
import conversationImportAr from './areas/conversation-import.ar.json' with { type: 'json' };
import conversationListEn from './areas/conversation-list.en.json' with { type: 'json' };
import conversationListAr from './areas/conversation-list.ar.json' with { type: 'json' };
import engineDashboardEn from './areas/engine-dashboard.en.json' with { type: 'json' };
import engineDashboardAr from './areas/engine-dashboard.ar.json' with { type: 'json' };
import firstRunEn from './areas/first-run.en.json' with { type: 'json' };
import firstRunAr from './areas/first-run.ar.json' with { type: 'json' };
import floatingBoxEn from './areas/floating-box.en.json' with { type: 'json' };
import floatingBoxAr from './areas/floating-box.ar.json' with { type: 'json' };
import installUpdateEn from './areas/install-update.en.json' with { type: 'json' };
import installUpdateAr from './areas/install-update.ar.json' with { type: 'json' };
import inviteLinkEn from './areas/invite-link.en.json' with { type: 'json' };
import inviteLinkAr from './areas/invite-link.ar.json' with { type: 'json' };
import newCardEn from './areas/new-card.en.json' with { type: 'json' };
import newCardAr from './areas/new-card.ar.json' with { type: 'json' };
import numbersEn from './areas/numbers.en.json' with { type: 'json' };
import numbersAr from './areas/numbers.ar.json' with { type: 'json' };
import oauthConsentEn from './areas/oauth-consent.en.json' with { type: 'json' };
import oauthConsentAr from './areas/oauth-consent.ar.json' with { type: 'json' };
import passwordLinkEn from './areas/password-link.en.json' with { type: 'json' };
import passwordLinkAr from './areas/password-link.ar.json' with { type: 'json' };
import permissionCardEn from './areas/permission-card.en.json' with { type: 'json' };
import permissionCardAr from './areas/permission-card.ar.json' with { type: 'json' };
import planBoardEn from './areas/plan-board.en.json' with { type: 'json' };
import planBoardAr from './areas/plan-board.ar.json' with { type: 'json' };
import projectsEn from './areas/projects.en.json' with { type: 'json' };
import projectsAr from './areas/projects.ar.json' with { type: 'json' };
import questionCardEn from './areas/question-card.en.json' with { type: 'json' };
import questionCardAr from './areas/question-card.ar.json' with { type: 'json' };
import quickHelpEn from './areas/quick-help.en.json' with { type: 'json' };
import quickHelpAr from './areas/quick-help.ar.json' with { type: 'json' };
import settingsEn from './areas/settings.en.json' with { type: 'json' };
import settingsAr from './areas/settings.ar.json' with { type: 'json' };
import settingsAboutEn from './areas/settings-about.en.json' with { type: 'json' };
import settingsAboutAr from './areas/settings-about.ar.json' with { type: 'json' };
import settingsAddonsEn from './areas/settings-addons.en.json' with { type: 'json' };
import settingsAddonsAr from './areas/settings-addons.ar.json' with { type: 'json' };
import settingsAgentEn from './areas/settings-agent.en.json' with { type: 'json' };
import settingsAgentAr from './areas/settings-agent.ar.json' with { type: 'json' };
import settingsAssistantsEn from './areas/settings-assistants.en.json' with { type: 'json' };
import settingsAssistantsAr from './areas/settings-assistants.ar.json' with { type: 'json' };
import settingsBackupEn from './areas/settings-backup.en.json' with { type: 'json' };
import settingsBackupAr from './areas/settings-backup.ar.json' with { type: 'json' };
import settingsImagesEn from './areas/settings-images.en.json' with { type: 'json' };
import settingsImagesAr from './areas/settings-images.ar.json' with { type: 'json' };
import settingsLearningEn from './areas/settings-learning.en.json' with { type: 'json' };
import settingsLearningAr from './areas/settings-learning.ar.json' with { type: 'json' };
import settingsModelsEn from './areas/settings-models.en.json' with { type: 'json' };
import settingsModelsAr from './areas/settings-models.ar.json' with { type: 'json' };
import settingsOverlayEn from './areas/settings-overlay.en.json' with { type: 'json' };
import settingsOverlayAr from './areas/settings-overlay.ar.json' with { type: 'json' };
import settingsProvidersEn from './areas/settings-providers.en.json' with { type: 'json' };
import settingsProvidersAr from './areas/settings-providers.ar.json' with { type: 'json' };
import settingsRoutinesEn from './areas/settings-routines.en.json' with { type: 'json' };
import settingsRoutinesAr from './areas/settings-routines.ar.json' with { type: 'json' };
import settingsToolKeysEn from './areas/settings-tool-keys.en.json' with { type: 'json' };
import settingsToolKeysAr from './areas/settings-tool-keys.ar.json' with { type: 'json' };
import settingsVoiceEn from './areas/settings-voice.en.json' with { type: 'json' };
import settingsVoiceAr from './areas/settings-voice.ar.json' with { type: 'json' };
import settingsYourVoiceEn from './areas/settings-your-voice.en.json' with { type: 'json' };
import settingsYourVoiceAr from './areas/settings-your-voice.ar.json' with { type: 'json' };
import shellEn from './areas/shell.en.json' with { type: 'json' };
import shellAr from './areas/shell.ar.json' with { type: 'json' };
import signInEn from './areas/sign-in.en.json' with { type: 'json' };
import signInAr from './areas/sign-in.ar.json' with { type: 'json' };
import teamEn from './areas/team.en.json' with { type: 'json' };
import teamAr from './areas/team.ar.json' with { type: 'json' };
import teamChatEn from './areas/team-chat.en.json' with { type: 'json' };
import teamChatAr from './areas/team-chat.ar.json' with { type: 'json' };
import usageEn from './areas/usage.en.json' with { type: 'json' };
import usageAr from './areas/usage.ar.json' with { type: 'json' };
import waitingEn from './areas/waiting.en.json' with { type: 'json' };
import waitingAr from './areas/waiting.ar.json' with { type: 'json' };
import libraryEn from './areas/library.en.json' with { type: 'json' };
import libraryAr from './areas/library.ar.json' with { type: 'json' };
import settingsProfileEn from './areas/settings-profile.en.json' with { type: 'json' };
import settingsProfileAr from './areas/settings-profile.ar.json' with { type: 'json' };
import settingsAccountEn from './areas/settings-account.en.json' with { type: 'json' };
import settingsAccountAr from './areas/settings-account.ar.json' with { type: 'json' };
import sidebarViewEn from './areas/sidebar-view.en.json' with { type: 'json' };
import sidebarViewAr from './areas/sidebar-view.ar.json' with { type: 'json' };
import settingsListEn from './areas/settings-list.en.json' with { type: 'json' };
import settingsListAr from './areas/settings-list.ar.json' with { type: 'json' };
export const areas = {
 'activity-lines': { en: activityLinesEn, ar: activityLinesAr },
 'activity-log': { en: activityLogEn, ar: activityLogAr },
 agent: { en: agentEn, ar: agentAr },
 'agent-advanced': { en: agentAdvancedEn, ar: agentAdvancedAr },
 'agent-details': { en: agentDetailsEn, ar: agentDetailsAr },
 'agent-empty-chat': { en: agentEmptyChatEn, ar: agentEmptyChatAr },
 'agent-library': { en: agentLibraryEn, ar: agentLibraryAr },
 'agent-look': { en: agentLookEn, ar: agentLookAr },
 'agent-memory': { en: agentMemoryEn, ar: agentMemoryAr },
 'agent-screen': { en: agentScreenEn, ar: agentScreenAr },
 'agent-toolsets': { en: agentToolsetsEn, ar: agentToolsetsAr },
 'all-conversations': { en: allConversationsEn, ar: allConversationsAr },
 board: { en: boardEn, ar: boardAr },
 'board-archive': { en: boardArchiveEn, ar: boardArchiveAr },
 'board-card': { en: boardCardEn, ar: boardCardAr },
 'board-orchestration': { en: boardOrchestrationEn, ar: boardOrchestrationAr },
 'business-lines': { en: businessLinesEn, ar: businessLinesAr },
 chats: { en: chatsEn, ar: chatsAr },
 'command-line': { en: commandLineEn, ar: commandLineAr },
 'command-search': { en: commandSearchEn, ar: commandSearchAr },
 common: { en: commonEn, ar: commonAr },
 'company-hermes-agents': { en: companyHermesAgentsEn, ar: companyHermesAgentsAr },
 'company-knowledge': { en: companyKnowledgeEn, ar: companyKnowledgeAr },
 composer: { en: composerEn, ar: composerAr },
 'composer-attachments': { en: composerAttachmentsEn, ar: composerAttachmentsAr },
 'connected-tools': { en: connectedToolsEn, ar: connectedToolsAr },
 'conversation-import': { en: conversationImportEn, ar: conversationImportAr },
 'conversation-list': { en: conversationListEn, ar: conversationListAr },
 'engine-dashboard': { en: engineDashboardEn, ar: engineDashboardAr },
 'first-run': { en: firstRunEn, ar: firstRunAr },
 'floating-box': { en: floatingBoxEn, ar: floatingBoxAr },
 'install-update': { en: installUpdateEn, ar: installUpdateAr },
 'invite-link': { en: inviteLinkEn, ar: inviteLinkAr },
 'new-card': { en: newCardEn, ar: newCardAr },
 numbers: { en: numbersEn, ar: numbersAr },
 'oauth-consent': { en: oauthConsentEn, ar: oauthConsentAr },
 'password-link': { en: passwordLinkEn, ar: passwordLinkAr },
 'permission-card': { en: permissionCardEn, ar: permissionCardAr },
 'plan-board': { en: planBoardEn, ar: planBoardAr },
 projects: { en: projectsEn, ar: projectsAr },
 'question-card': { en: questionCardEn, ar: questionCardAr },
 'quick-help': { en: quickHelpEn, ar: quickHelpAr },
 settings: { en: settingsEn, ar: settingsAr },
 'settings-about': { en: settingsAboutEn, ar: settingsAboutAr },
 'settings-addons': { en: settingsAddonsEn, ar: settingsAddonsAr },
 'settings-agent': { en: settingsAgentEn, ar: settingsAgentAr },
 'settings-assistants': { en: settingsAssistantsEn, ar: settingsAssistantsAr },
 'settings-backup': { en: settingsBackupEn, ar: settingsBackupAr },
 'settings-images': { en: settingsImagesEn, ar: settingsImagesAr },
 'settings-learning': { en: settingsLearningEn, ar: settingsLearningAr },
 'settings-models': { en: settingsModelsEn, ar: settingsModelsAr },
 'settings-overlay': { en: settingsOverlayEn, ar: settingsOverlayAr },
 'settings-providers': { en: settingsProvidersEn, ar: settingsProvidersAr },
 'settings-routines': { en: settingsRoutinesEn, ar: settingsRoutinesAr },
 'settings-tool-keys': { en: settingsToolKeysEn, ar: settingsToolKeysAr },
 'settings-voice': { en: settingsVoiceEn, ar: settingsVoiceAr },
 'settings-your-voice': { en: settingsYourVoiceEn, ar: settingsYourVoiceAr },
 shell: { en: shellEn, ar: shellAr },
 'sign-in': { en: signInEn, ar: signInAr },
 team: { en: teamEn, ar: teamAr },
 'team-chat': { en: teamChatEn, ar: teamChatAr },
 usage: { en: usageEn, ar: usageAr },
 waiting: { en: waitingEn, ar: waitingAr },
 library: { en: libraryEn, ar: libraryAr },
 'settings-profile': { en: settingsProfileEn, ar: settingsProfileAr },
 'settings-account': { en: settingsAccountEn, ar: settingsAccountAr },
 'sidebar-view': { en: sidebarViewEn, ar: sidebarViewAr },
 'settings-list': { en: settingsListEn, ar: settingsListAr },
};
