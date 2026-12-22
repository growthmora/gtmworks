file: `providers-answering.spec.ts`
promise: Settings › Providers on the app (#2705), with one ChatGPT and one Claude subscription and two Agents on ChatGPT: every account working reads all answering with Check now; ChatGPT out of usage until its reset, from the Engine's pool and model options, reads both stopped with the reason and the back time, Open the ChatGPT account opens its row with the Agents on it, Continue applies a Claude model as every Agent's Fallback model in their Engine profiles, Undo gives them None back, and Let them wait takes it off; the Engine's pool unread reads not sure, and Try again reads it again; a key out in Lead's own profile pool alone, the shared space's unmarked, reads Lead stopped until its reset and the Critic answering (#3406).
promise: Every account's details are inline on the app (#4040), so at 390 px the page fits with nothing running off the side, Remove asks first naming the Agents that stop, and Add an account opens a searchable grid; with DELIVERY_SHOTS=1 a test defined only then writes the delivery screenshots at 390 and 1440, English and Arabic, light and dark.
runtime: 60 s
also guarded by: components/settings-providers-status.test.tsx and agents-answering.test.mjs (the states)
also guarded by; components/company-providers.test.tsx (the account rows)
decision: new

## Cases

| `providers-answering.spec.ts` "every account working: all agents are answering, last check and Check now, each Agent answering" | stays | Providers: the status says all Agents answer from the Engine's own reads (#2705). |
| `providers-answering.spec.ts` "ChatGPT out of usage: both stopped, the reason and the back time; Continue applies the Fallback model and Undo takes it back; Let them wait takes it off" | stays | Providers: a limit stops the Agents with its reset, and Continue and Undo write every Agent's Fallback model in the Engine (#2705). |
| `providers-answering.spec.ts` "the Engine's pool unread: not sure the agents are answering, the last answer, and Try again reads it again" | stays | Providers: an unread account is never read as answering or stopped (#2705). |
| `providers-answering.spec.ts` "on a phone every account shows its inline details, the page fits, and Remove names the Agents that stop" | stays | Providers: every account's details are inline (#4040), the page fits a phone, and Remove asks first naming the Agents (#2705). |
| `providers-answering.spec.ts` "a key out in Lead's own pool alone: Lead stopped until its reset, the Critic answering, not "all answering"" | stays | Providers: a key is judged for each Agent from its own profile's pool, so one stopped Agent is never read as all answering (#3406). |
