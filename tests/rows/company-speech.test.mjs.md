file: `company-speech.test.mjs`
promise: The Company's speech-to-text provider (#430): an Owner sets Deepgram with a key and every profile of the Company (its space, its own profile and each Agent's) holds the key in its .env and the Engine's command provider in its config (Nova-3, Arabic sent as Egyptian `ar-EG`, the key passed through and never in the config)
promise; ElevenLabs, OpenAI and Groq each write their own variable and the Engine's own provider; no other Company's profile is touched.
promise: A switch keeps every other provider's key (#862)
promise, a provider whose key is held is chosen again with no new key, a profile lacking it keeping its own provider and named as waiting, and one with none is refused, and an Arabic variant only Deepgram has goes back to Arabic; removing a provider takes only its key, from every profile, removed Agents' included, and turns off only the profiles using it, while removing Groq keeps its key, which its models share; an Agent a set missed is named.
promise: Only an Owner changes it; an unknown provider or a bad key reaches no profile.
promise: The route never answers the key back and removes it.
promise: The Voice options (#863): the Owner sets the language once, Automatic a blank `stt.language` and Arabic `ar` on every profile; the model (each provider's own key and list, none for Deepgram)
promise, the vocabulary and the silence trim reach every profile of the Company and no other Company's; a choice Hermes does not offer the provider and a non-Owner change nothing, a language save blanks a provider's own language so the Company's wins, and an Agent a write missed is named; an Agent made after the save is given the Company's speech key and its whole `stt` section.
promise: GPT-Live (#1496): off by default and refused with `liveVoiceNotReady` until the Company has a speech-to-text provider and an OpenAI key the Engine finds; an Administrator's switch writes Hermes's own `voice.voice_chat_mode` (`gpt-live` or `chained`) to every profile of the Company and no other Company's, logs each change once (`log_live_voice`) and not a switch to what it already was, and opens no session with OpenAI; a Manager and a value that is not on or off change nothing; two switches sent at once are made one after the other, so every profile ends on the last; an Agent whose profile does not hold the switch once written is named, from what the Engine reads back, and a later read (after a reload) names it until a switch reaches it; a GPT-Live open waits for a switch under way and reads the Company after it, and a switch waits for an open under way.
promise: A provider whose key was given elsewhere is shown as the one in use when the Engine would transcribe with it, is turned on and off, and keeps its key.
runtime: 0.5 s
also guarded by: tests/components/settings-models.test.tsx (the section)
also guarded by, tests/components/settings-voice.test.tsx and settings-voice.spec.ts (the Voice page)
also guarded by, tests/components/message-box.test.tsx (the unavailable line per role)
decision: new
