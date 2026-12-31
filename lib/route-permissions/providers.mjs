export const providers = {
  routes: {
    'app/api/company-sign-in/route.ts': { POST: 'owner' },
    // A Company's provider key (#124): any Member reads whether one is set; only an Owner sets or removes one.
    'app/api/provider-keys/route.ts': { GET: 'viewer', POST: 'owner' },
    // The name of each of the Company's Providers (#618): only an Administrator gives one, which name_provider checks again.
    'app/api/provider-names/route.ts': { POST: 'owner' },
    // The order of the Company's Providers and each one's switch (#619): only an Owner, which the database checks again.
    'app/api/provider-order/route.ts': { POST: 'owner' },
    // The Fallback model applied to every Agent (#937): only an Administrator, which is_company_owner checks again.
    'app/api/fallback-model/route.ts': { POST: 'owner' },
    // The Company's image backend (#1131): an Administrator applies it to every Agent's Engine profile; nothing is stored.
    'app/api/image-provider/route.ts': { POST: 'owner' },
    // The Company's web search (#3707): an Administrator applies one backend to
    // every Agent's Engine profile, which lib/web-search.mjs and lib/company-apply.mjs check again; nothing is stored.
    'app/api/web-search/route.ts': { POST: 'owner' },
    // The Company's video backend (#3707): the same, for what every Agent makes videos with (lib/video-provider.mjs).
    'app/api/video-provider/route.ts': { POST: 'owner' },
    // The Company's Mixture of Agents (#3707): the same, for every Agent's default preset (lib/moa-preset.mjs).
    'app/api/moa/route.ts': { GET: 'owner', POST: 'owner' },
    // The Company's speech-to-text provider (#430): any Member reads which one is set; an Owner sets or removes it.
    'app/api/speech-provider/route.ts': { GET: 'viewer', POST: 'owner' },
    // Settings → Voice (#863): the Owner and the Managers read the Company's speech options; only the Owner sets them.
    'app/api/voice-settings/route.ts': { GET: 'manager', POST: 'owner' },
  },
};
