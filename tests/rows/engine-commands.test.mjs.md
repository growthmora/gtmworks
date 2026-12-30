file: `engine-commands.test.mjs`
promise: Every Engine command has a written Role (#1490, lib/engine-commands.mjs): every command of the pinned Engine's catalogue (`docs/engine-probes/conversation-socket/commands.json`, written by the probe, of the image `scripts/engine-template.yml` pins) has an entry, and the check fails naming any without one; the commands the ticket names are written with the Role it names; for each Role (Viewer, Contributor, Manager, Administrator) the list "/" gets and the answer to each command typed by hand, a refused one absent from the list with who can run it; refused-for-everyone and hidden commands refused for an Administrator too; an alias as the command it names, a command the Engine adds later hidden until it has a Role, words that name no command sent as words, and a name the profile's own quick command holds neither listed nor run whatever plugin or Skill also has it; `/pet`, `/hatch` (its alias too) and `/battery` hidden for everyone, each with its reason (#1507)
promise; `/pause`, on the Engine's socket and waiting for the design of a stop, hidden, no command locked as the messaging gateway's listed by the pinned catalogue (#5549), and a typed `/whoami` answered by gtmworks (#1502)
promise; the built-ins the pinned Engine answers with a message (`/plan`, `/queue`, `/learn`, `/init`) are the ones whose "@" references are staged as a message's (#1501)
promise; what the Engine completes after a command kept only where the Role may run the command it makes, and only for words after a command's name and a space (`argumentsFor`, #1509).
promise: (#5553) A subcommand keeps its own Role however it is written: `/goal gate` refused to everyone in both chats, in any letter case and through a quick alias; every `sub` answers the same whichever control character or Unicode space stands round it, and the words handed on are the ones checked; what `/skills` changes is a Manager's and `publish` nobody's; `/journey`'s quotes and options hide no subcommand; what `/loop` and `/heartbeat` repeat has the Role it has when typed.
runtime: 0.1 s
also guarded by: the probe at each Engine pin bump (`docs/engine-probes/conversation-socket/run.sh`) and conversation-commands.spec.ts
decision: new (#1490)
decision; #1507
decision; #1502
decision; references (#1501)
decision; arguments (#1509)
