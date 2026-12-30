import { query } from './wire.mjs';
import { revealRead } from './read-scope.mjs';

// The Engine's read routes a Settings part asks per profile (#2478), each as the one place that spells its path for a
// part's plan (lib/engine-read-plans.mjs): the plan names the paths a part will read, gtmworks's plugin answers them in one
// call (read-batch.mjs), and the driver's own read of the same path is then answered from it (read-scope.mjs). The drivers
// spell the same strings through `query`; tests/engine-read-plans.test.mjs fails on any read a plan did not name. gtmworks's
// plugin answers only the paths it lists (gtmworks-plugin/profile_reads.py ALLOWED): a path built here that it does not
// list is refused for the whole call, which tests/plugin-profile-reads.test.mjs holds for each one of these.
export const readPath=Object.freeze({
 /** The profile's settings with the Engine's defaults merged in. @param {string} profile */
 config:profile=>`/api/config${query(profile)}`,
 /** Only what the profile saved. @param {string} profile */
 savedConfig:profile=>`/api/config${query(profile)}&include_defaults=false`,
 /** @param {string} profile */
 schema:profile=>`/api/config/schema${query(profile)}`,
 defaults:'/api/config/defaults',
 /** The profile's variables table, a key's redacted preview and whether it is set. @param {string} profile */
 env:profile=>`/api/env${query(profile)}`,
 /** @param {string} profile */
 modelOptions:profile=>`/api/model/options${query(profile)}`,
 /** The Mixture of Agents a profile holds (lib/engine/moa.mjs). @param {string} profile */
 moa:profile=>`/api/model/moa${query(profile)}`,
 /** @param {string} profile */
 imageBackend:profile=>`/api/tools/toolsets/image_gen/config${query(profile)}`,
 /** @param {string} profile */
 videoBackend:profile=>`/api/tools/toolsets/video_gen/config${query(profile)}`,
 /** @param {string} profile */
 webBackend:profile=>`/api/tools/toolsets/web/config${query(profile)}`,
 /** A profile's sign-in statuses; no profile is the root's. @param {string} [profile] */
 oauth:profile=>profile?`/api/providers/oauth${query(profile)}`:'/api/providers/oauth',
 /** The root's credential pool, asked with no profile or named. @param {string} [profile] */
 pool:profile=>profile?`/api/credentials/pool${query(profile)}`:'/api/credentials/pool',
 /** @param {string} profile */
 skills:profile=>`/api/skills${query(profile)}`,
 /** One Skill's SKILL.md on a profile (#2039, the Skills page's titles). @param {string} profile @param {string} name */
 skillContent:(profile,name)=>`/api/skills/content${query(profile)}&name=${encodeURIComponent(name)}`,
 /** @param {string} profile */
 learningGraph:profile=>`/api/learning/graph${query(profile)}`,
 /** @param {string} profile */
 routines:profile=>`/api/cron/jobs${query(profile)}`,
 /** What a profile's Routines did since a moment (epoch seconds), asked from the start of its UTC day, so the plugin's answer
  * is the same one all day (gtmworks-plugin/routine_week.py). @param {string} profile @param {number} since */
 routineWeek:(profile,since)=>`/api/plugins/gtmworks/routine-week${query(profile)}&since=${Math.floor(since/86400)*86400}`,
 profiles:'/api/profiles',
 /** The Engine's own count of a profile's tokens, sessions, Skills and tools over 7, 30 or 90 days. @param {string} profile @param {number} days */
 usage:(profile,days)=>`/api/analytics/usage${query(profile)}&days=${days}`,
 /** The sessions of that period, only what Usage counts by (gtmworks's plugin, usage_outcomes.py). @param {string} profile @param {number} days */
 usageSessions:(profile,days)=>`/api/plugins/gtmworks/usage-sessions${query(profile)}&days=${days}`,
 /** Its latest failed turn (gtmworks's plugin, usage_outcomes.py). @param {string} profile */
 usageOutcomes:profile=>`/api/plugins/gtmworks/usage-outcomes${query(profile)}`,
 /** A profile's key or address for a provider that lists its own models, revealed (#2499). @param {string} profile @param {string} key */
 reveal:revealRead,
 /** The root profile's subscription accounts with their emails and usage ownership, through gtmworks's plugin (#4163). @param {string} profile */
 subscriptionAccounts:profile=>`/api/plugins/gtmworks/subscription-accounts${query(profile)}`,
 /** What each AI account a profile runs on can do now, through gtmworks's plugin (#4438, account_states.py). @param {string} profile */
 accountStates:profile=>`/api/plugins/gtmworks/account-states${query(profile)}`,
 /** The side jobs of a profile whose chosen model was refused, another doing the work, through gtmworks's plugin (#5481). @param {string} profile */
 sideJobRefusals:profile=>`/api/plugins/gtmworks/side-job-refusals${query(profile)}`,
});
