import { readPath as at } from './engine/handle.mjs';
import { servedEnvs } from './served-models.mjs';

// What each Settings part reads of the Engine, per profile, as the Engine's own read routes (#2478). A part names it
// before it reads, and gtmworks's plugin answers the whole list in one call (lib/engine/read-batch.mjs), so a Company of
// 20 Agents is as many calls as a Company of 2: the part's own code then reads as it always did, and each read it makes
// is answered from what the Engine said. A path a plan lacks is only a call as before, never a wrong answer; the plan
// tests (tests/engine-read-plans.test.mjs) read each part of a Company of 20 Agents and fail on any call outside the one.

// The Company's shared space, named from its id as the Engine names it (ADR 0016; lib/engine-settings.mjs spaceOf).
/** @param {string} company */
export const spaceOfCompany=company=>`cs-${company.replaceAll('-','')}`;

// The sign-in reads (lib/company-sign-in.mjs): the root's statuses, its credential pool, the pool's accounts and what each
// can do now (#4488), and each
// of the Company's profiles' own status (an older version's sign-in, kept so the Owner can remove it), all in one call
// (ADR 0065). The profiles' answers are used only when the root lacks a provider, but asking them in a second call once the
// root had answered (#3227) cost a Company with one provider on the root a whole round trip on the path a person waits on
// (#3274), while a few more routes in the same call cost none.
/** @param {{profile:string|null,profiles:string[]}|null|undefined} engine the Company's Engine handle, which names its profiles */
export const signInPlan=engine=>[at.oauth(),at.pool(),at.pool('default'),at.accountStates('default'),...profilesOf(engine?[engine.profile,...engine.profiles]:[]).map(profile=>at.oauth(profile))];
// The variables tables of the space and of the profiles whose keys are read (lib/provider-keys.mjs, lib/company-speech.mjs).
/** @param {string[]} profiles */
export const envPaths=profiles=>profiles.map(profile=>at.env(profile));
// The models each profile's Engine lists (lib/engine/models.mjs readModels).
/** @param {string[]} profiles */
export const modelOptionPaths=profiles=>profiles.map(profile=>at.modelOptions(profile));
// The key and the address each profile holds for a provider that lists its own models, which the models read above checks
// the list against (lib/engine/providers.mjs servedModels, #2499). Asked with the model lists, so the served lists of a
// Company of 20 Agents are as many calls to the Engine as of 2: the provider's own list is read once for a key they share.
/** @param {string[]} profiles */
export const servedKeyPaths=profiles=>profiles.flatMap(profile=>servedEnvs().map(key=>at.reveal(profile,key)));
// A profile's listed settings (lib/engine-settings.mjs readSettings): its config, the Engine's defaults, which are no
// profile's, the root's config for a setting the install holds, and the Engine's description of its settings, the same for
// every profile and 118 KB each, so read once, of `described` (#2997).
/** @param {string} described @param {string[]} profiles */
const settingPaths=(described,profiles)=>[at.defaults,at.config('default'),at.schema(described),...profiles.map(profile=>at.config(profile))];
// What each profile saved by itself (its Fallback model, its speech options, its apps).
/** @param {string[]} profiles */
export const savedConfigPaths=profiles=>profiles.map(profile=>at.savedConfig(profile));
// What each profile makes images with.
/** @param {string[]} profiles */
const imagePaths=profiles=>profiles.map(profile=>at.imageBackend(profile));
// What each profile makes videos with, and what it searches the web with (Settings › Tools).
/** @param {string[]} profiles */
export const videoPaths=profiles=>profilesOf(profiles).map(profile=>at.videoBackend(profile));
/** @param {string[]} profiles */
export const webPaths=profiles=>profilesOf(profiles).map(profile=>at.webBackend(profile));
// The Mixture of Agents each profile holds (lib/moa-preset.mjs).
/** @param {string[]} profiles */
export const moaPaths=profiles=>profilesOf(profiles).map(profile=>at.moa(profile));
// The apps each profile is offered and has (lib/engine/apps.mjs readApps): one profile's catalogue, which is the same list
// for every profile, and each profile's saved settings, which say which of its servers the profile has on (#2478). No
// catalogue is named (null) while the one last read is kept (lib/settings-part-kept.mjs keptCatalogue).
/** @param {string|null} catalogOf @param {string[]} profiles */
export const appPaths=(catalogOf,profiles)=>[...(catalogOf===null?[]:[at.catalog(catalogOf)]),...profiles.map(profile=>at.savedConfig(profile))];

// What each profile learned: its Skills and the Engine's learning graph (lib/company-learning.mjs).
/** @param {string[]} profiles */
export const learningPaths=profiles=>profiles.flatMap(profile=>[at.skills(profile),at.learningGraph(profile)]);
// Each profile's Routines (lib/agent-routines.mjs), and what it saved, whose time zone one with none of its own runs by.
/** @param {string[]} profiles */
export const routinePaths=profiles=>profiles.flatMap(profile=>[at.routines(profile),at.savedConfig(profile)]);
// What each profile's Routines did since a time (Numbers).
/** @param {string[]} profiles @param {number} since epoch seconds */
export const routineWeekPaths=(profiles,since)=>profilesOf(profiles).map(profile=>at.routineWeek(profile,since));

// What each profile spent over the last `days` (lib/engine/sessions.mjs readUsage).
/** @param {string[]} profiles @param {number} days */
export const usagePaths=(profiles,days)=>profiles.flatMap(profile=>[at.usage(profile,days),at.usageSessions(profile,days),at.usageOutcomes(profile)]);

/** The distinct profiles of a list, none empty. @param {(string|null|undefined)[]} profiles @returns {string[]} */
export const profilesOf=profiles=>[...new Set(profiles.filter((/** @type {unknown} */ name)=>typeof name==='string'&&!!name))];

// The Models part's plan (lib/engine-settings.mjs readCompanyModels): every wanted Agent's thinking level and sub-agent
// settings, its Fallback model, and on the Company's screen its image backend and side jobs' models; for an Owner the
// shared space's choices, with the Providers they are checked against, and on one Agent's page (not `companyWide`) the
// choices its own profile lists. The Company's screen asks no Agent's own list (#2997): each is the Engine's own work in its
// one Python process, 19 of them held its first read seconds, and each Agent's picker reads its own when reached for.
// For an Owner it also holds what the Providers' own reads need (lib/provider-models.mjs eligible): the sign-ins of the root
// and of every one of the Company's profiles (`signedOn`, its Engine handle), and the shared space's keys.
/** @param {{company:string,main:string|null,profiles:string[],signedOn:{profile:string|null,profiles:string[]},choosable:string[],owner:boolean,companyWide:boolean}} part */
export const modelsPlan=({company,main,profiles,signedOn,choosable,owner,companyWide})=>{
 const root=main??'default';
 const space=spaceOfCompany(company);
 const listed=profilesOf([...(companyWide?[]:choosable),space]);
 return [at.profiles,...settingPaths(root,profilesOf([...profiles,...(companyWide?[root]:[])])),...savedConfigPaths(profiles),
  ...(companyWide?imagePaths(profilesOf([...profiles,root])):[]),
  // When each provider whose accounts are all out is back (#2705), read from the shared space's model list by every Role.
  // How much of each subscription is spent (#3707), from the same list, its accounts named by the root's pool, and
  // whether the one-account slot belongs to the listed account (#4163), from the plugin.
  ...(companyWide&&!owner?[...modelOptionPaths([space]),at.pool('default'),at.subscriptionAccounts(space)]:[]),
  ...(owner?[...modelOptionPaths(listed),...servedKeyPaths(listed),...signInPlan(signedOn),...envPaths([space]),...(companyWide?[at.subscriptionAccounts(space)]:[])]:[])];
};
