file: `settings-voice.spec.ts`
promise: Settings → Voice on the whole app (#863): the Owner sets the language to Automatic once and every profile of the Company (its shared space, Lead's and an Agent's own) holds a blank `stt.language`, then Arabic, the model, the vocabulary and the silence trim, and a reload reads them back; the Agent's own page has no language row; a Manager reads the page with no control and the server refuses their save; a Contributor has no Voice page and the read is refused; each row keeps its words beside its control on a desktop and under them on a phone, in English and Arabic (#2500).
runtime: —
also guarded by: company-speech.test.mjs (the module)
also guarded by; components/settings-voice.test.tsx (the page)
decision: new

## Cases

| `settings-voice.spec.ts` "the Owner sets the language to Automatic once and every profile of the Company holds it; Arabic, the model and the vocabulary too" | stays | A real save through the page and the route onto every Engine profile of the Company (#863): each option reaches the space, Lead's profile and the Writer's, a reload reads them back from the Engine, and the Writer's page keeps no listening language. The module: `company-speech.test.mjs`; the page without the app: `components/settings-voice.test.tsx`. |
| `settings-voice.spec.ts` "a Manager reads the Voice page with no control and the server refuses their save; a Contributor has no Voice page" | stays | Permissions through the page and the server (#863): `lib/route-permissions.mjs` gives the read to a Manager and the save to the Owner, and `changeCompanyVoice` checks the Owner again. |
| `settings-voice.spec.ts` "on Settings → Voice each row keeps its words beside its control on a desktop and puts the control under them on a phone" | stays | The page's layout in the browser, which a component test cannot measure (#2500): the selects and the vocabulary box take their own width, so a row's words keep their column (1280px and 1920px) and the control sits under them at the row's width on a phone. Since #3700 one English, dark test (ADR 0070). |
| `settings-voice.spec.ts` "on Settings → Voice (ar) each row keeps its words beside its control on a desktop and puts the control under them on a phone" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `settings-voice.spec.ts` "on Settings → Voice each row keeps its words beside its control on a desktop and puts the control under them on a phone" keeps the proof. |
