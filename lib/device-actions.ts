import 'server-only';

type Act<Name extends string>=()=>Promise<{[name in Name]:(...given:never[])=>Promise<unknown>}>;
const named=<Name extends string>(actions:{[name in Name]:Act<name>})=>actions;

/** The server actions the Device app may call, each by its own name at `POST /api/actions/<name>` (#5783, ADR 0115): the
 * function the server's pages call, loaded once it is asked for. A name that is not here is "not found". Who may run one is
 * its own line in `actionPermissions` (lib/route-permissions.mjs), which each asks first. */
export const deviceActions=named({
 addMemberFromCompany:()=>import('@/app/add-member-actions'),
 archiveConversations:()=>import('@/app/conversation-archive-actions'),
 cancelInviteLink:()=>import('@/app/invite-link-actions'),
 changeAgentLook:()=>import('@/app/agent-look-actions'),
 changeMember:()=>import('@/app/member-actions'),
 // The frame's own question, first run's (#9): the one form here, since the frame asks it over any screen.
 chooseWorkMode:()=>import('@/app/work-mode-actions'),
 conversationListPage:()=>import('@/app/all-conversations-actions'),
 conversationSessionId:()=>import('@/app/conversation-archive-actions'),
 countBusinessLineCards:()=>import('@/app/business-lines-actions'),
 deleteAddonData:()=>import('@/app/addons-actions'),
 deleteConversation:()=>import('@/app/conversation-archive-actions'),
 editBusinessLine:()=>import('@/app/business-lines-actions'),
 installAddon:()=>import('@/app/addons-actions'),
 leaveCompany:()=>import('@/app/member-actions'),
 makeBusinessLine:()=>import('@/app/business-lines-actions'),
 makeInviteLink:()=>import('@/app/invite-link-actions'),
 makePasswordLink:()=>import('@/app/password-link-actions'),
 markConversations:()=>import('@/app/conversation-archive-actions'),
 readAgentSeers:()=>import('@/app/agent-visibility-actions'),
 readAgentSeersPage:()=>import('@/app/agent-visibility-actions'),
 removeAddon:()=>import('@/app/addons-actions'),
 removeBusinessLine:()=>import('@/app/business-lines-actions'),
 renameConversation:()=>import('@/app/conversation-archive-actions'),
 resetAgentLook:()=>import('@/app/agent-look-actions'),
 revokeCompanyOutsideAssistant:()=>import('@/app/outside-assistant-actions'),
 revokeOutsideAssistant:()=>import('@/app/outside-assistant-actions'),
 saveCompanyKnowledge:()=>import('@/app/company-knowledge-actions'),
 saveMemberNote:()=>import('@/app/member-note-actions'),
 saveVoicePreferences:()=>import('@/app/voice-preferences-actions'),
 searchBoxConversations:()=>import('@/app/all-conversations-actions'),
 searchBoxMessages:()=>import('@/app/all-conversations-actions'),
 searchBoxPeople:()=>import('@/app/search-box-actions'),
 setAgentVisible:()=>import('@/app/agent-visibility-actions'),
 updateAddon:()=>import('@/app/addons-actions'),
 writeSkill:()=>import('@/app/c/[slug]/[[...section]]/skill-actions'),
});

/** The actions JSON cannot carry, each left to the screen that uses it, which gives it its way when it moves; none is answered
 * yet. The first draws what it answers; the last is the browser's own page and stays there. */
export const leftToTheirScreens={
 pickedAgentDetails:'a new chat',
 decideOutsideAssistant:'the consent page of an Outside assistant',
};

/** The actions on the list whose last argument is a form: its fields come as pairs. */
export const formActions:ReadonlySet<string>=new Set<keyof typeof deviceActions>(['chooseWorkMode']);
