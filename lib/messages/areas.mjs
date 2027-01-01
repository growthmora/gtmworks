// The interface text every route loads, one file per area (#2523), in English only (ADR 0070): `areas/<area>.en.json`,
// the area named after the screen or feature that shows the words. A ticket adds its words to its area's file, and starts
// a new file, with its line here, rather than growing another area's: two tickets on different areas then never edit one
// file. `scripts/check-i18n.mjs` fails a key two areas define, a file without its line here or a line without its file,
// and a word in `common` that every screen does not say. The catalogues beside this folder (`apps`, `conversation`, ...)
// are a component's own, kept out of the catalogue every route loads, and are not listed here.
import activityLines from './areas/activity-lines.en.json' with { type: 'json' };
import activityLog from './areas/activity-log.en.json' with { type: 'json' };
import agent from './areas/agent.en.json' with { type: 'json' };
import agentAdvanced from './areas/agent-advanced.en.json' with { type: 'json' };
import agentDetails from './areas/agent-details.en.json' with { type: 'json' };
import agentEmptyChat from './areas/agent-empty-chat.en.json' with { type: 'json' };
import agentLibrary from './areas/agent-library.en.json' with { type: 'json' };
import agentLook from './areas/agent-look.en.json' with { type: 'json' };
import agentMemory from './areas/agent-memory.en.json' with { type: 'json' };
import agentMadePage from './areas/agent-made-page.en.json' with { type: 'json' };
import agentScreen from './areas/agent-screen.en.json' with { type: 'json' };
import agentToolsets from './areas/agent-toolsets.en.json' with { type: 'json' };
import agentsOlder from './areas/agents-older.en.json' with { type: 'json' };
import allConversations from './areas/all-conversations.en.json' with { type: 'json' };
import beside from './areas/beside.en.json' with { type: 'json' };
import board from './areas/board.en.json' with { type: 'json' };
import boardArchive from './areas/board-archive.en.json' with { type: 'json' };
import boardCard from './areas/board-card.en.json' with { type: 'json' };
import boardOrchestration from './areas/board-orchestration.en.json' with { type: 'json' };
import businessLines from './areas/business-lines.en.json' with { type: 'json' };
import chats from './areas/chats.en.json' with { type: 'json' };
import commandLine from './areas/command-line.en.json' with { type: 'json' };
import commandSearch from './areas/command-search.en.json' with { type: 'json' };
import common from './areas/common.en.json' with { type: 'json' };
import companyHermesAgents from './areas/company-hermes-agents.en.json' with { type: 'json' };
import companyKnowledge from './areas/company-knowledge.en.json' with { type: 'json' };
import composer from './areas/composer.en.json' with { type: 'json' };
import composerAttachments from './areas/composer-attachments.en.json' with { type: 'json' };
import connectedTools from './areas/connected-tools.en.json' with { type: 'json' };
import conversationImport from './areas/conversation-import.en.json' with { type: 'json' };
import conversationList from './areas/conversation-list.en.json' with { type: 'json' };
import engineDashboard from './areas/engine-dashboard.en.json' with { type: 'json' };
import firstRun from './areas/first-run.en.json' with { type: 'json' };
import floatingBox from './areas/floating-box.en.json' with { type: 'json' };
import installUpdate from './areas/install-update.en.json' with { type: 'json' };
import inviteLink from './areas/invite-link.en.json' with { type: 'json' };
import newCard from './areas/new-card.en.json' with { type: 'json' };
import numbers from './areas/numbers.en.json' with { type: 'json' };
import oauthConsent from './areas/oauth-consent.en.json' with { type: 'json' };
import passwordLink from './areas/password-link.en.json' with { type: 'json' };
import permissionCard from './areas/permission-card.en.json' with { type: 'json' };
import planBoard from './areas/plan-board.en.json' with { type: 'json' };
import projects from './areas/projects.en.json' with { type: 'json' };
import questionCard from './areas/question-card.en.json' with { type: 'json' };
import quickHelp from './areas/quick-help.en.json' with { type: 'json' };
import settings from './areas/settings.en.json' with { type: 'json' };
import settingsAbout from './areas/settings-about.en.json' with { type: 'json' };
import session from './areas/session.en.json' with { type: 'json' };
import settingsAddons from './areas/settings-addons.en.json' with { type: 'json' };
import settingsAgent from './areas/settings-agent.en.json' with { type: 'json' };
import settingsAssistants from './areas/settings-assistants.en.json' with { type: 'json' };
import settingsBackup from './areas/settings-backup.en.json' with { type: 'json' };
import settingsImages from './areas/settings-images.en.json' with { type: 'json' };
import settingsLearning from './areas/settings-learning.en.json' with { type: 'json' };
import settingsModels from './areas/settings-models.en.json' with { type: 'json' };
import settingsPage from './areas/settings-page.en.json' with { type: 'json' };
import settingsProviders from './areas/settings-providers.en.json' with { type: 'json' };
import settingsRoutines from './areas/settings-routines.en.json' with { type: 'json' };
import settingsToolKeys from './areas/settings-tool-keys.en.json' with { type: 'json' };
import settingsVoice from './areas/settings-voice.en.json' with { type: 'json' };
import settingsYourVoice from './areas/settings-your-voice.en.json' with { type: 'json' };
import shell from './areas/shell.en.json' with { type: 'json' };
import signIn from './areas/sign-in.en.json' with { type: 'json' };
import team from './areas/team.en.json' with { type: 'json' };
import teamChat from './areas/team-chat.en.json' with { type: 'json' };
import usage from './areas/usage.en.json' with { type: 'json' };
import work from './areas/work.en.json' with { type: 'json' };
import waiting from './areas/waiting.en.json' with { type: 'json' };
import library from './areas/library.en.json' with { type: 'json' };
import settingsProfile from './areas/settings-profile.en.json' with { type: 'json' };
import settingsAccount from './areas/settings-account.en.json' with { type: 'json' };
import sidebarView from './areas/sidebar-view.en.json' with { type: 'json' };
import settingsList from './areas/settings-list.en.json' with { type: 'json' };
import agentsPlace from './areas/agents-place.en.json' with { type: 'json' };
import engineCapabilities from './areas/engine-capabilities.en.json' with { type: 'json' };
import agentMemorySettings from './areas/agent-memory-settings.en.json' with { type: 'json' };
import agentLearning from './areas/agent-learning.en.json' with { type: 'json' };
import bell from './areas/bell.en.json' with { type: 'json' };
import settingsCompany from './areas/settings-company.en.json' with { type: 'json' };
import agentSafety from './areas/agent-safety.en.json' with { type: 'json' };
import settingsWebSearch from './areas/settings-web-search.en.json' with { type: 'json' };
import agentWorking from './areas/agent-working.en.json' with { type: 'json' };
import settingsVideoBackend from './areas/settings-video-backend.en.json' with { type: 'json' };
import settingsMoa from './areas/settings-moa.en.json' with { type: 'json' };
import conversationLabels from './areas/conversation-labels.en.json' with { type: 'json' };
import failureNotice from './areas/failure-notice.en.json' with { type: 'json' };
import conversationSnooze from './areas/conversation-snooze.en.json' with { type: 'json' };
import settingsEngine from './areas/settings-engine.en.json' with { type: 'json' };
import settingsEditors from './areas/settings-editors.en.json' with { type: 'json' };
import agentWebhooks from './areas/agent-webhooks.en.json' with { type: 'json' };
import agentQuickCommands from './areas/agent-quick-commands.en.json' with { type: 'json' };
import home from './areas/home.en.json' with { type: 'json' };
import screenNotes from './areas/screen-notes.en.json' with { type: 'json' };
import agentPlugins from './areas/agent-plugins.en.json' with { type: 'json' };
import taskNews from './areas/task-news.en.json' with { type: 'json' };
import chatTabs from './areas/chat-tabs.en.json' with { type: 'json' };
import cites from './areas/cites.en.json' with { type: 'json' };
import agentTold from './areas/agent-told.en.json' with { type: 'json' };
import handOver from './areas/hand-over.en.json' with { type: 'json' };
import carriedBoards from './areas/carried-boards.en.json' with { type: 'json' };
import fileSteps from './areas/file-steps.en.json' with { type: 'json' };
import settingsSignIns from './areas/settings-sign-ins.en.json' with { type: 'json' };
import agentPermissions from './areas/agent-permissions.en.json' with { type: 'json' };
import agentQuestions from './areas/agent-questions.en.json' with { type: 'json' };
import connection from './areas/connection.en.json' with { type: 'json' };
import agentPause from './areas/agent-pause.en.json' with { type: 'json' };
export const areas = {
 'activity-lines': activityLines,
 'activity-log': activityLog,
 agent: agent,
 'agent-advanced': agentAdvanced,
 'agent-details': agentDetails,
 'agent-empty-chat': agentEmptyChat,
 'agent-library': agentLibrary,
 'agent-look': agentLook,
 'agent-memory': agentMemory,
 'agent-made-page': agentMadePage,
 'agent-screen': agentScreen,
 'agent-toolsets': agentToolsets,
 'all-conversations': allConversations,
 beside: beside,
 board: board,
 'board-archive': boardArchive,
 'board-card': boardCard,
 'board-orchestration': boardOrchestration,
 'business-lines': businessLines,
 chats: chats,
 'command-line': commandLine,
 'command-search': commandSearch,
 common: common,
 'company-hermes-agents': companyHermesAgents,
 'company-knowledge': companyKnowledge,
 composer: composer,
 'composer-attachments': composerAttachments,
 'connected-tools': connectedTools,
 'conversation-import': conversationImport,
 'conversation-list': conversationList,
 'engine-dashboard': engineDashboard,
 'first-run': firstRun,
 'floating-box': floatingBox,
 'install-update': installUpdate,
 'invite-link': inviteLink,
 'new-card': newCard,
 numbers: numbers,
 'oauth-consent': oauthConsent,
 'password-link': passwordLink,
 'permission-card': permissionCard,
 'plan-board': planBoard,
 projects: projects,
 'question-card': questionCard,
 'quick-help': quickHelp,
 settings: settings,
 'settings-about': settingsAbout,
 session: session,
 'settings-addons': settingsAddons,
 'settings-agent': settingsAgent,
 'settings-assistants': settingsAssistants,
 'settings-backup': settingsBackup,
 'settings-images': settingsImages,
 'settings-learning': settingsLearning,
 'settings-models': settingsModels,
 'settings-page': settingsPage,
 'settings-providers': settingsProviders,
 'settings-routines': settingsRoutines,
 'settings-tool-keys': settingsToolKeys,
 'settings-voice': settingsVoice,
 'settings-your-voice': settingsYourVoice,
 shell: shell,
 'sign-in': signIn,
 team: team,
 'team-chat': teamChat,
 usage: usage,
 waiting: waiting,
 library: library,
 'settings-profile': settingsProfile,
 'settings-account': settingsAccount,
 'sidebar-view': sidebarView,
 'settings-list': settingsList,
 work: work,
 'agents-place': agentsPlace,
 'agents-older': agentsOlder,
 'engine-capabilities': engineCapabilities,
 'agent-memory-settings': agentMemorySettings,
 'agent-learning': agentLearning,
 bell: bell,
 'settings-company': settingsCompany,
 'agent-safety': agentSafety,
 'settings-web-search': settingsWebSearch,
 'agent-working': agentWorking,
 'settings-video-backend': settingsVideoBackend,
 'settings-moa': settingsMoa,
 'conversation-labels': conversationLabels,
 'failure-notice': failureNotice,
 'conversation-snooze': conversationSnooze,
 'settings-engine': settingsEngine,
 'settings-editors': settingsEditors,
 'agent-webhooks': agentWebhooks,
 'agent-quick-commands': agentQuickCommands,
 home: home,
 'screen-notes': screenNotes,
 'agent-plugins': agentPlugins,
 'task-news': taskNews,
 'chat-tabs': chatTabs,
 cites: cites,
 'agent-told': agentTold,
 'hand-over': handOver,
 'carried-boards': carriedBoards,
 'file-steps': fileSteps,
 'settings-sign-ins': settingsSignIns,
 'agent-permissions': agentPermissions,
 'agent-questions': agentQuestions,
 connection: connection,
 'agent-pause': agentPause,
};
