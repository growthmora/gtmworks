import { companyEngine } from '../engine/handle.mjs';
import { channelLimits } from './check.mjs';
import { cleanKit } from './brand.mjs';

// The Brand as the Agents read it (lab): the kit in words, kept as the shared Skill "gtmworks-brand" of the Company's shared space,
// beside Company knowledge (lib/company-knowledge-skill.mjs), so every Agent of the Company loads it by itself and no
// message has to repeat it. gtmworks writes it whole from the kit in force at every save; a person never edits the Skill.
const skill = 'gtmworks-brand';
const spaceOf = (/** @type {string} */ company) => `cs-${String(company).replaceAll('-', '')}`;
const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const bullets = (/** @type {string[]} */ lines) => lines.map(line => `- ${line.replace(/\s*\n\s*/g, ' ')}`).join('\n');

/** The kit in plain words, for an Agent or an outside assistant. @param {unknown} value */
export function brandText(value) {
 const kit = cleanKit(value), parts = [];
 const add = (/** @type {string} */ name, /** @type {string} */ body) => { if (body.trim()) parts.push(`## ${name}\n${body.trim()}`); };
 add('Who it speaks to', kit.audience);
 add('Voice', [kit.tone, kit.dialect && `Language and dialect: ${kit.dialect}`].filter(Boolean).join('\n'));
 add('Posts that sound right', kit.examples.map(one => `> ${one.replace(/\n/g, '\n> ')}`).join('\n\n'));
 add('Words', bullets(kit.words.map(({ avoid, use }) => use ? `Never write "${avoid}". Write "${use}".` : `Never write "${avoid}".`)));
 add('Rules of every post', bullets([
  ...(kit.rules.prices ? [] : ['Never put a price in a post.']),
  ...(kit.rules.promises ? ['Never promise a result ("guaranteed", "100%", "the best").'] : []),
  ...(kit.rules.call ? ['End with one thing to do next.'] : []),
  `At most ${kit.rules.hashtags} hashtags and ${kit.rules.emoji} emoji.`,
  ...(kit.rules.shouting ? ['No capitals for emphasis, one exclamation mark at most in a row.'] : []),
 ]));
 add('What a post of ours never does. Each line below is forbidden', bullets(kit.never.map(line => `NEVER: ${line}`)));
 add('Calls to action to use', bullets(kit.calls));
 add('Hashtags to use', kit.hashtags.map(tag => `#${tag}`).join(' '));
 add('Pillars: every post belongs to one, and a month keeps to these shares', bullets(kit.pillars.map(one => `${one.name} (key \`${one.key}\`): ${one.share}%`)));
 add('What the company sells', bullets(kit.offerings.map(one => `${one.name}${one.line ? `: ${one.line}` : ''} (key \`${one.key}\`)`)));
 add('Key dates', bullets(kit.dates.map(one => `${one.date}: ${one.name}`)));
 add('Rhythm', `${kit.rhythm.perWeek} posts a week, on ${kit.rhythm.days.map(day => days[day]).join(', ')}, at ${kit.rhythm.times.join(' or ')}, to ${kit.rhythm.channels.join(', ')}.`);
 add('What each channel takes', bullets(kit.rhythm.channels.map(channel => `${channel}: at most ${channelLimits[channel].most} characters${channelLimits[channel].fold ? `, folded after ${channelLimits[channel].fold}` : ''}${channelLimits[channel].links ? '' : ', and a link in the caption cannot be pressed'}`)));
 return parts.join('\n\n');
}
/** @param {unknown} kit */
export const brandSkill = kit => `---\nname: ${skill}\ndescription: How the company's marketing sounds and looks, what a post may say, and its content pillars. Read before writing anything the public will see.\n---\nThe company's people keep this in gtmworks, under Studio, Brand; it is rewritten there at every save, so do not edit this Skill or save it to your memory. Follow it in everything you write for the public. Keep a post you write in the Studio with your studio_ tools, which check it against these rules and tell you what to change.\n\n${brandText(kit)}\n`;

/**
 * The Skill written for a Company's Agents from the kit in force, and their open Conversations asked to read it again.
 * True once the Engine holds it; false where it has no shared space yet or did not answer: the kit is kept either way.
 * @param {any} db the person's own session @param {string} company @param {unknown} kit
 */
export async function writeBrandSkill(db, company, kit) {
 try {
  const engine = await companyEngine(company, { reader: db });
  const skills = engine?.on(engine.profile ?? 'default')?.skills;
  if (!skills) return false;
  const written = await skills.writeShared({ space: spaceOf(company), name: skill, content: brandSkill(kit) });
  if (written.state !== 'written' && written.state !== 'unchanged') return false;
  if (written.state === 'written') await skills.refreshPrompts().catch(() => null);
  return true;
 } catch { return false; }
}
