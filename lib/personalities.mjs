// The Engine's built-in personalities (#3707), the names `display.personality` takes (hermes_cli/personality.py
// BUILTIN_PERSONALITIES on the pinned Engine; NEUTRAL_PERSONALITY_NAMES: an empty name is none). No Engine route lists
// them, so the list is kept here and checked again at a pin bump: docs/engine-probes/models.md M1 prints the release's
// own names. A personality the Engine keeps under `agent.personalities` is a dict gtmworks does not write.
export const enginePersonalities=Object.freeze(['helpful','concise','technical','creative','teacher','kawaii','catgirl','pirate',
 'shakespeare','surfer','noir','uwu','philosopher','hype']);

// The ones an Agent's Settings tab offers (design-reference-layout/app/agents-data.js GW.PERSONALITIES): none, and the
// presets fit for work. One the Agent was given another way (its chat's /personality) is drawn as its own choice.
export const offeredPersonalities=Object.freeze(['','helpful','concise','technical','creative','teacher','philosopher']);
