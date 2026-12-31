// The section of Settings each part read by GET /api/settings-parts is drawn in (#791, ADR 0030): the route reads a part
// only for a Role that section opens for (lib/settings-sections.mjs), the web process keeps its last good read under it, and
// a page is drawn with the kept reads of its own section's parts (lib/settings-kept-section.mjs). The browser asks it too
// (#3216): a part of the section the page was drawn for that the page brought no kept read of had none kept when the page
// was drawn, so it asks the Engine at once instead of first asking the web process for one (app/settings-part-read.tsx).
// `hasModel` and `providerLimits` are drawn in an Agent's new chat (#4909), `hasModel` in an empty Conversation too (#4942): they are named under Subscription and models, whose
// saves drop what is kept of them, and whose Roles are the ones that write to an Agent. `roleMarks` is drawn in the ready-made gallery over that chat (#5784).
/** @type {Readonly<Record<string,string>>} */
export const partSections = Object.freeze({
  signIns: 'models', keysOut: 'models', models: 'models', images: 'models', keys: 'models', providers: 'models', speech: 'models',
  hasModel: 'models', providerLimits: 'models', roleMarks: 'agents',
  sandbox: 'company', companyArchive: 'company',
  presence: 'agents', abouts: 'agents', appSkills: 'agents', about: 'agents', skills: 'agents', toolsets: 'agents', how: 'agents',
  voice: 'agents', archive: 'agents', permissions: 'agents', agentModel: 'agents', agentUsage: 'agents', agentConversations: 'agents',
  usage: 'usage',
  savedSignIns: 'sign-ins',
  toolKeys: 'tools', webSearch: 'tools', videoBackend: 'tools',
  learning: 'learning', skillPage: 'learning',
  routines: 'routines',
  knowledge: 'knowledge', knowledgePages: 'knowledge',
  lines: 'lines',
});

/** The section a part is drawn in, or null for a name no part has. @param {string|null|undefined} part @returns {string|null} */
export const sectionOfPart = part => (typeof part === 'string' && Object.hasOwn(partSections, part) ? partSections[part] : null);
