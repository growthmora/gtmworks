// The Engine's built-in personalities (#3707), the names `display.personality` takes (hermes_cli/personality.py
// BUILTIN_PERSONALITIES on the pinned Engine; NEUTRAL_PERSONALITY_NAMES: an empty name is none). No Engine route lists
// them, so the list is kept here and checked again at a pin bump: docs/engine-probes/models.md M1 prints the release's
// own names. A personality the Engine keeps under `agent.personalities` is a dict gtmworks does not write.
const enginePersonalities=Object.freeze(['helpful','concise','technical','creative','teacher','kawaii','catgirl','pirate',
 'shakespeare','surfer','noir','uwu','philosopher','hype']);

// The ones an Agent's Settings tab offers (design-reference-layout/app/agents-data.js GW.PERSONALITIES): none, and the
// presets fit for work. One the Agent was given another way (its chat's /personality) is drawn as its own choice.
export const offeredPersonalities=Object.freeze(['','helpful','concise','technical','creative','teacher','philosopher']);

// The names a profile's `display.personality` takes, as the Engine resolves them (hermes_cli/personality.py
// available_personalities): none, the built-ins, and those the profile's own config defines under `personalities` or
// `agent.personalities`, each kept by its lower-case name. gtmworks writes only the name, never the definitions.
/** @param {any} config the profile's config @returns {Set<string>} */
export function personalityNames(config) {
 const names=new Set(['',...enginePersonalities]);
 for(const own of [config?.personalities,config?.agent?.personalities]) {
  if(own&&typeof own==='object'&&!Array.isArray(own)) for(const name of Object.keys(own)) { const key=name.trim().toLowerCase(); if(key) names.add(key); }
 }
 return names;
}
