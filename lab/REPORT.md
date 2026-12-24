# Apps, accounts and keys: what broke, and what was done

2026-12-24. Every fix below is on `main`. What is left is listed with its reasons, and four questions are for Omar.

Everything about the Engine was measured on the pinned image, against a stand-in vendor that can behave as each kind of real one does (`docs/engine-probes/app-life.md`). The runs on pasted tokens, on the hanging App and on the long outage used throwaway scripts of the same kind, which are not kept in the repository. The screens were driven in a real browser with demo data. No real vendor was signed in to, registered with or called: of theirs, only public documents were read. A fault is marked fixed only when a test fails without its fix.

## Faults, the costliest first

### An App that worked stops, and nobody pressed anything

| # | What a team met | Now |
|---|---|---|
| 1 | **An App turned off for one Agent was lost by the others.** The running Engine still held the first Agent's copy and renewed it with the token they all share. A vendor whose renewal token works once then ends the sign-in for everyone. | Fixed, #4699 |
| 2 | **A Reconnect left half way took the App from every Agent.** Starting a new sign-in deleted the working one. Closing the vendor's window, or a restart in the middle, was enough. | Fixed, #4714 |
| 3 | **Saving any key moved every Agent onto that key's first model**, those on a subscription included, and nothing said so. | Fixed, #4717 |

### The screen says what is not true

| # | What a person met | Now |
|---|---|---|
| 4 | **Remove said "No agent stops answering" of a key that Agents were answering on**, when the key was switched off. No alert came when such a key ran out. A key's switch hides its models and stops nobody. | Fixed, #4747 |
| 5 | **"The sign-in stopped working" was said of Apps with no sign-in, or whose server was only down.** People were sent to sign in again for nothing. | Fixed, #4738 |
| 6 | **A token the vendor revoked read "It didn't answer".** Fix 5 brought this one: the vendor had answered, and refused the token. A token refused at Connect also left the App shown as off, though it was on. | Fixed, #4753 |
| 7 | **One App whose server hangs kept every other App at "Checking…" for minutes.** A team's own n8n on a sleeping laptop is enough. With five Agents it was 250 seconds, and more with each Agent. It is now 50, however many there are. | Fixed, #4768 |

### Connect leads nowhere

| # | What a person met | Now |
|---|---|---|
| 8 | **Opening Settings › Apps ended the sign-in of whoever was at the vendor.** Every test of an App cut off every open sign-in on the Engine. They came back to "The sign-in didn't finish". | Fixed, #4714 |
| 9 | **A person had five minutes at the vendor** while the page promised fifteen, and a second press was "busy" for as long. | Fixed, #4714 |
| 10 | **A press a few seconds after Cancel was refused**, in the vendor's name ("Vercel refused to start the sign-in"). The Engine was still ending the first one. | Fixed, #4714 |
| 11 | **Asana could never be connected.** The Engine waited for the answer on a port of its own, and the page never showed the address to register at Asana. | Fixed, #4739 |
| 12 | **One lost check ended a sign-in that was still open.** The ChatGPT code vanished, and in a chat the vendor's window was closed. | Fixed, #4722 |
| 13 | **The ninth sign-in window open at once was refused.** | Fixed, #4714 |
| 14 | **A vendor that registers nobody said "Try again in a few minutes"**, for ever. It now says that gtmworks can't be registered there. | Fixed, #4714 |
| 15 | **In a chat and on an Agent's page, every refusal still read "The sign-in didn't finish. Try again."**, and a chat's box for Asana did not name the address to register there. Both now say what Settings › Apps says. | Fixed, #4761 |

### A secret left behind

| # | What was left | Now |
|---|---|---|
| 16 | **A live token came back into the Agent's folder** about two minutes after Remove, written by the copy the Engine still held. | Fixed, #4699 |
| 17 | **A removed key that an Agent still held had no name on the page and no way to remove it.** | Fixed, #4732 |
| 18 | **The Company's own client secret stayed on disk** after its App was removed. | Fixed, #4739 |

Links missing after a restored backup were found here too, and another session had already fixed them (#4707).

## All Apps, by kind of sign-in

"Stays" is what the stand-in vendor of that kind did on the pinned Engine, left idle through three renewals. Which real App belongs to which kind is read from its public documents, so the lines marked † still need one real press.

| Kind | Apps | At Connect today | Stays connected? |
|---|---|---|---|
| **Signs in at the vendor, renewal on offer** (38) | Algolia, Better Stack, Buildkite, Canva, Clay, Comfy Cloud, Craft, Datadog, Dropbox, Fireflies, Gamma, Globalping, Grafana, Hootsuite content, inbox and listening, Intercom, Klaviyo, Linear, Mixpanel, monday.com, MotherDuck, Neon, Notion, PayPal, Postman, RentAHuman, Robinhood, Sentry, Square, Strava †, Stripe, TikTok Ads, Todoist, Twelve Data, Webflow, WordPress.com, Zapier | The vendor's window opens, the person agrees, done | Yes, idle or in use, through an Engine restart and a restored backup |
| **The same, renewal only if asked for** (16) | Amplitude, Apollo, Atlassian, Attio, Buffer, Close, Cloudflare, Cloudinary, Indeed, Netlify, Prisma Postgres, Railway, Semgrep, Semrush, Supermetrics, Typeform | The same. gtmworks asks for the renewal, checked against each one's documents | Yes |
| **The same, renewal not stated** (3) | Airtable, Calendly, Plaid | The same | Yes if the vendor gives a renewal token †. Its document does not say |
| **No renewal on offer** (4) | Ahrefs, CircleCI, ClickUp, Meta Ads | The same. Meta Ads first says it needs the install's own client | **No.** It ends on the day the vendor set. The page then says so and the bell rings. Nothing says it beforehand (question 2) |
| **Wants a client with a secret** (7) | Figma, GitLab, Hugging Face, Lusha, Make, Miro, Supabase | The window opens if the vendor registers gtmworks anyway †. If not, the page says gtmworks can't be registered there | Yes, once connected |
| **Company's own client** (1) | Asana | The page asks for the client ID and secret and shows the address to register, before the press (#4739) | Yes, while every Agent holds the same ID and secret |
| **Answer pasted by hand** (1) | Vercel | The window opens, its last page does not load, and the person pastes its address (#4621) † | Yes |
| **Address typed first** (1) | n8n | The page asks for the team's own n8n address, then the window opens | Depends on that n8n † |
| **A token pasted** (5) | Brevo, GitHub, Mailchimp Transactional, Similarweb, X | The page asks for the token | Yes, until the vendor ends the token. A new one works at once, in the Agent that is running too |
| **No sign-in** (10) | AllTrails, AWS knowledge, Context7, DeepWiki, Kiwi.com, Microsoft Learn, trivago, Twilio docs, Unreal Engine, Wolfram | On with one press | Yes, whenever its server is up |
| **A command in the sandbox** (4) | Google Analytics, Meta Page, Odoo, Open Design | The form asks for its keys and links its guide | Yes by its tests; not run here against a real account |
| **Your own tool (MCP)** | any server | The form asks for address and kind, and Test tries it first | As its kind above |

## Left, and why

- **A vendor that gives a renewal token but never says when the access token ends.** The Engine then never renews, and the App ends with its first token. This is the Engine's, which is not patched. Hermes can see whether any App is like this (step 8 below).
- **A vendor that answers in the old form encoding** instead of JSON cannot be signed in to. The Engine's.
- **A renewal whose answer is lost on the way**, where the renewal token works once: the sign-in is gone. Only the vendor could forgive it.
- **An App that reads Connected while some of its tools always fail.** The vendor's first page asks for few rights, a tool needs more, and Reconnect asks for the same few. Seen with a stand-in. By their documents it could happen at Cloudflare, Comfy Cloud, Railway, Todoist and Typeform. It may be the "lost the right to use the tools it was approved for" case. Question 4.
- **One wrong client secret breaks a shared App for all.** Where the Company's own client is used (Asana), an Agent given a different ID or secret loses the App for the others after the next restart. Saving the right one again repairs it.
- **The vendor sends the person back in a browser where they are signed out of gtmworks.** They sign in, and the answer is lost by then. Pressing Connect again works.
- **An App with no sign-in is retried every five minutes and logged.** That noise is the Engine's. The screens say "Waits for a sign-in" on the App, in the list and in the Agent's Tools. The bell stays quiet, as nothing broke.

Read in the code, not tried: a ChatGPT sign-in that finishes after its window is closed may miss its line in Activity, and removing the Groq key also takes the key voice transcription uses, with no warning.

## Questions for Omar

1. **Should a Connect left half way leave the App on?** Today it stays on and waits, by decision (#1362, #4621), and the Engine retries it every five minutes.
2. **Should a person be told before a sign-in that cannot be renewed ends?** That is a new notice, so it was not built. It concerns Ahrefs, CircleCI, ClickUp and Meta Ads.
3. **Should a switched-off key stop its Agents?** Today only a subscription's switch does. A key's switch only hides its models.
4. **Should a sign-in ask for every right the vendor lists?** It would end the "Connected, but a tool always fails" case, and people would agree to more at the vendor.

## Tried and found sound

**Staying connected**
- Three renewals in a row for each kind of vendor that offers them, and two renewals at the same moment.
- A vendor's token service, server or documents down for a while, and an access token revoked early: the App comes back by itself within about six minutes.
- A vendor away for eight minutes, longer than the Engine's own five tries: the App was back within four minutes of the vendor, in chats that were already open too.
- An Engine restart in the middle of use, a restored Engine, and an Agent deleted beside another that shares its App.
- A token App with two Agents: a token replaced while the old one was revoked, both revoked for six minutes, a refused token followed by a right one. Each running Agent used the new token at once.

**Connecting**
- Twelve sign-ins open at once, one person pressing Connect in two tabs, Cancel and press again, a refusal at the vendor.

**Tools' keys**
- A tool's key given or removed reaches the Agents without a restart, a removal about a minute later (measured before this hunt, `docs/engine-probes/tool-keys.md`).
- If the key of the service chosen for web search is removed, the Engine searches with a free one instead. Read in the Engine's code, not run.

**Who may do what**
- A Manager who sends the change directly is refused. Another person who opens the way back gets nothing. The Administrator is checked again on every change.
- No key or token reaches the browser, by reading the routes that answer it.

**What is said**
- An Agent whose App lost its sign-in loses that App's tools and is told to put the App's box in the chat.
- A replaced spent key loses its old mark, and a removed key leaves no entry behind. Read in the code.

## What only a real vendor can show

Short steps for Hermes on the live install, once these are released. Use a test Agent where one is there.

1. **Reconnect, then leave.** Press Reconnect on an App two Agents use, and close the vendor's window. Both should still be able to use it.
2. **Cancel, then press again.** Press Sign in on Vercel, cancel, and press again after four seconds. The window should open.
3. **Settings open during a sign-in.** Press Connect, stay at the vendor, open Settings › Apps in another tab, then agree. It should connect.
4. **Turn an App off for one Agent.** Look at the other Agent the next day. It should still be connected.
5. **Asana.** Register the address the App's page shows, type the client ID and secret, and connect.
6. **One press each on Figma, GitLab, Hugging Face, Lusha, Make, Miro and Supabase.** Write down which open the vendor's window and which say gtmworks can't be registered.
7. **Cloudflare.** Connect it, then ask the Agent for something that changes a setting. Write down whether the tool is refused.
8. **Sign-ins that will not renew.** On the Engine, look under `mcp-tokens` for token files that have a `refresh_token` and no `expires_at`. Name only the Apps, never the contents.
9. **Vercel's pasted address.** Finish one sign-in by pasting the last page's address.
10. **Save a key.** Every Agent should keep the model it had.
