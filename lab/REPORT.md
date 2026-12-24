# Apps, accounts and keys: what breaks, and what was done

2026-12-24. The work goes on; this page is kept current. Everything about the Engine was measured on the pinned image, against a stand-in vendor that can behave as each kind of real one does (`docs/engine-probes/app-life.md`). No real vendor was signed in to or registered with.

## Faults, the costliest first

| # | What a team met | Now |
|---|---|---|
| 1 | **An App turned off for one Agent was lost by the others**, where the vendor ends a sign-in whose renewal token comes twice. | Fixed, #4699 |
| 2 | **A Reconnect left half way took the App from every Agent.** Closing the vendor's window, or a restart in the middle, was enough. | Fixed, #4714, being merged |
| 3 | **Opening Settings › Apps ended the sign-in of whoever was at the vendor.** Every test of an App cuts off every open sign-in in the Company. They came back to "The sign-in didn't finish". | Fixed, #4714 |
| 4 | **Saving any key moved every Agent onto that key's first model**, those on a subscription included, and nothing said so. | Fixed, #4717, being merged |
| 5 | **A live token came back into the Agent's folder** two minutes after Remove. | Fixed, #4699 |
| 6 | **One lost check ended a sign-in that was still open**: the ChatGPT code vanished, and in a chat the vendor's window was closed. | Fixed, #4722, being merged |
| 7 | **A press a few seconds after Cancel was refused**, in the vendor's name. | Fixed, #4714 |
| 8 | **A person had five minutes at the vendor** while the page promised fifteen, and a second press was "busy" for as long. | Fixed, #4714 |
| 9 | **An App that can never be connected said "Try again in a few minutes"** (a vendor that registers nobody, as Asana's public document says). | Fixed, #4714 |
