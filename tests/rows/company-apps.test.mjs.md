file: `company-apps.test.mjs`
promise: Only the Owner connects, follows or disconnects a Company's app, checked for every step; a Member reads the states; the browser gets the vendor's page and states, never the Engine's flow; the way back is handed on only for the person's own open sign-in, and each connect and disconnect is logged once.
promise: (#1133)
promise: A sign-in Hermes's own connections tool started in a Conversation is kept once, for that App and the Agent whose profile the tool ran in, the latest sign-in per App from its own turn — a second authorization of the same App replacing the first — none of an earlier one, and never one older than a sign-in of that App already open — the database refusing a replace whose observed sign-in another start replaced meanwhile (#2193) — and only when the App is one gtmworks gave its own way back and the person is an Administrator; a sign-in already kept is never opened again; a Conversation's Turns on the Engine's socket name their messages' rows, and each Turn's sign-in is read from its own message, though a queued Turn began before it was read, the later of one App's two kept, and a Turn not named never read (#1473)
promise; the Engine's own callback knows no such flow, so the person's answer finishes it through the plugin's relay, a wrong state is refused, the App reads connected, and the Activity log names the person and the Agent.
promise: (#30)
promise: Per Agent (#30): each Agent's state is read from its own profile with the fake Engine (connected, needing attention, off, unreadable)
promise, each profile once, and an app connected in the Company's profile is the main Agent's; the card's state is the Agents' merged, a refusal outranking a test that did not run and unchecked never reading off; connecting and disconnecting for one Agent asks the Engine at that Agent's profile only and leaves the other profile's servers as they were, and a disconnect with no Agent turns it off for every Agent that has it, each logged with its Agent; an Agent on the main profile, one not listed, a bad id or a Member is refused before the Engine is asked.
promise: (#32)
promise: An Owner and a Manager read each Agent's token use from its own profile with its per-model rows, a profile two Agents share is one row, a profile the Engine cannot answer for is unknown, and anyone else reads none.
promise: (#459)
promise: A command server is added for one Agent as ssh into the work sandbox from that Agent's own folder, reads back as its card's command, is turned on for another Agent from its command (each copy in its own Agent's folder)
promise, is probed by Test without staying, and is replaced when its command changes; a command beside an address, or one that is not one program, is refused before the Engine is asked.
promise: A command server's keys are saved in the Agent's profile and referenced by name, a bad or non-string name, a duplicate or a NUL is refused before the Engine is asked, turning it on for another Agent asks for the values again, no response, log row or tool name holds a value, a long value with spaces is redacted before the reason is cut, and Remove deletes its keys from every profile it was on (#1021)
promise; a Test of one server never touches the keys of another whose name reads the same (`odoo-probe` and a probe `odoo_probe_…`)
promise, or a real key named like the probe's prefix (#1037).
promise: A key is replaced for one Agent by name, keeping its other keys and another Agent's copy, logged by key name with no value in any database call, and a reason that could echo a kept key is left out; a name the server does not read, no key or no Agent is refused, and a server turned off for one Agent loses that Agent's keys only, logged by name, and asks for every value again (#1023)
promise; a Test of one server never touches the keys of another whose name reads the same (`odoo-probe` and a probe `odoo_probe_…`)
promise: (#1037).
promise: Listed without the tests an app that is on reads checking, and its own test answers its state, with the Engine's own short reason beside each Agent it refused (#770, #947, #1025)
promise; the Apps an Agent was once asked for are not listed from a copy of the request (#1058)
promise; a failed read names its cause (#770).
promise: Settings, Apps lists without a test (#898): each app that is on reads checking for its Agents, and its own test gives its state and each Agent's.
promise: (#914)
promise: Meta Ads without the install's own Meta app reads as needing it, with its steps, and its connect is refused before the Engine is asked; with it, the sign-in goes to Meta with its ID and its secret reaches no answer or database call; a refused sign-in answers its reason (the install's ID, or nothing to connect it with yet) and writes one log line with the app and Hermes's words.
promise: A key given as a file stays a file when the server is turned on for another Agent, from the entry and not the request (#1022).
promise: Two Tests of one name for one Agent started together each stage a server under a key of their own, test and remove only that one, answer with no tool name carrying their own token, and leave nothing staged; a leftover from a Test that could not clean up is a card the Owner Removes; an own server added or connected has its Activity log line before its test, kept when the test does not pass or never comes back, naming keys and never a value, and one refused before it is on has none (#1448).
promise: (#2908) Removing or testing a Token App takes its token off the Engine; a Token App's new token, an Administrator's own or a catalogue one's, is replaced for one Agent at a time and logged by key name, never undoing an Off made meanwhile; a new token or a Remove that fails half-way leaves the App for a retry, and a token another server still reads stays; an Add never replaces a server of that name with another (a catalogue name or another address or command is refused, naming that App), an Agent that has it keeps it and writes no line, and a switch-on of a name two servers share is refused as split; the Activity log line says what the profile held before and after, and a removal or switch-off of what is already gone writes none; an Add whose test the Engine did not answer is added, unchecked; an Arabic-only name is refused as a name; one App's test is asked of the Engine once for every reader for a while.
runtime: 0.3 s
also guarded by: settings-apps.spec.ts
also guarded by; supabase/tests/company_apps.sql (every Role, per Agent, the log)
decision: new
decision, extended (#2908)
