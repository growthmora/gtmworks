file: `dictation.spec.ts`
promise: Voice dictation on the whole stack (#160): a fake microphone device records on a hold, the route sends that one recording to the Engine for the Agent's own profile, and its words land in the composer, and the same by Ctrl+Shift+Space with the route answering the profile's longest recording, and a Member's own longest recording from Your voice governing their dictation alone while another person keeps the profile's and the profile is untouched (#1481)
promise; a Contributor is answered not found for a hidden Agent and for another Company, and for the language read too.
runtime: 4 s
also guarded by: components/message-box.test.tsx (hold, click, the shortcut, Escape, the cross, the longest recording, send, the waveform, reduced motion)
also guarded by; dictation.test.mjs (the driver)
also guarded by; supabase/tests/member_agent_visibility.sql (who reads which Agent)
decision: new

## Cases

| `dictation.spec.ts` "a Member holds the microphone and the Engine's words land in the composer" | stays | A real browser recording and a real request through the server (#160): a fake microphone device and a hold on the button make a recording, the route sends it to the fake Engine, and its words land in the composer. The component tests cover hold, click, Escape, the cross, the longest recording, send, the waveform and reduced motion. |
| `dictation.spec.ts` "a Member starts and stops dictation with Ctrl+Shift+Space, and the route answers the profile's longest recording" | stays | The shortcut through the real app (#1481): pressed in the box it records, the hint names it, pressed again the recording goes to the fake Engine and its words land in the box, focused; the route answers the Agent profile's own `voice.max_recording_seconds`. |
| `dictation.spec.ts` "a Contributor cannot transcribe for a hidden Agent or in another Company" | stays | Company isolation (#160, ADR 0004): the route answers not found for an Agent hidden from the Contributor and for another Company, and the language read follows the same rule; the Agent's row-level policies decide. |
| `dictation.spec.ts` "a Member's own longest recording governs their dictation alone, and never reaches the Agent's profile" | stays | Your voice through the real app and the route (#1481): the Member chooses 30 seconds and a 1.5s pause, a reload reads them back, their dictation's read answers 30 while a Manager's answers the profile's 45, the fake Engine's profile still holds 45, the person's row holds both, and choosing Each Agent's own again clears the pause's row (#1580). |
