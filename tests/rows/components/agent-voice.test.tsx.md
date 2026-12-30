file: `components/agent-voice.test.tsx`
promise: An Agent's Voice is a draft: Listen plays the sound the Engine makes with the saved voice, reads Stop and stays pressed while it plays, a second press stops it, and the sound ending puts Listen back; changing the voice stops the sound and waits for a save, and the section has no listening language (the Company's, #863)
promise; while the section differs Listen is off with the line to save first, and saving brings it back; a provider without a list shows the saved voice, says what is missing and offers nothing to pick; the arrow keys move the speed, left for faster in Arabic and right in English; and the line beside Listen says the sample text goes to Microsoft to be spoken, in English and in Arabic.
promise: (#162)
promise: A save sends only what was changed, so a speed set elsewhere is said beside the steps and stays.
runtime: 3 s
also guarded by: agent-voice.spec.ts (the same on the whole app)
decision: new
