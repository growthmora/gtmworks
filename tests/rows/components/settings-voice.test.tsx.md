file: `components/settings-voice.test.tsx`
promise: Settings → Voice (#863): the page reads the Company's speech options after it is drawn; the Owner sets the language to Automatic (the providers' choices in Hermes's order, Deepgram's Arabic as Egyptian with its other Arabic variants named in the page's language and no Automatic)
promise, the model from the provider's own list (none on Deepgram)
promise, the vocabulary with its own Save, whose help is Hermes's note on which providers ignore it, and the silence trim as a switch, each saved at once; Transcribe with offers only providers with a key and a switch reads the new provider's models; an Agent a save missed is named with no success toast; with no provider holding a key the Owner is pointed to Providers; a Manager reads every option with no control.
promise: The GPT-Live switch (#1496) is quiet until the Company has a speech-to-text provider and an OpenAI key, says it is billed by the minute on the Company's own OpenAI key, turns on with one save and names the live voice engine, and a switch Off an Agent missed is tried again Off with Try again, also after a reload, from the Agents the read names; a Manager reads it as On.
promise: Leaving Voice while its read's answer is still arriving leaves no unhandled rejection (#2437).
runtime: 2 s
also guarded by: settings-voice.spec.ts (the same on the whole app)
also guarded by; company-speech.test.mjs (the module)
decision: new
decision, extended (#2437)
