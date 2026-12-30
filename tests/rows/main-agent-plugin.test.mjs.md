file: `main-agent-plugin.test.mjs`
promise: gtmworks's plugin (#884; #1056, #1128) against the Hermes wire fake, as the install loads it: mounted where the Engine scans its bundled plugins and enabled by the managed configuration, it is loaded for every profile at the Engine's start, its toolset is offered to the main Agent's profile alone, another Agent is offered none, and the Engine reports this release's revision when the plugin's files and `plugin.yaml` agree, which a change to any file of the plugin breaks until `plugin.yaml` names the new one; the plugin's rule text is the one the install checks hold, publishing and spending, the work in the chat with a Card only when a person asks or a Card needs more Cards, handing work a person asked to approve in for review with `kanban_request_review`, blocking only for a question, and a Card for that work starting running (#1823)
promise, and connecting an App only for an Administrator and only one already on the Apps screen (#1133)
promise, and the main Agent's own prompt section names its team tools, the read-team tool saying to read the team before an Agent, a Routine or a Card for an Agent is made (#1134, #1886)
promise; the fake Engine starts with the plugin loaded, as every install has it, so no test turns it on (#2939)
promise; the revision is no longer kept in the source's `plugin.yaml` (#3206): the Engine reports this release's revision when it loaded the plugin's package, whose `plugin.yaml` names the revision of the plugin's other files, and a plugin loaded with no revision or another release's is not current
promise; the plugin's own route answers on the main Agent's profile, and a session is marked as an Owner's through it, with the life gtmworks names, zero included, or the plugin's default, and with the tools it lets (a mark that names none lets both, as an earlier release's did, #1133).
promise: The rule has an Agent asked whether it told another one answer truthfully and offer a Card by name, made only on a yes, with none of the private conversation on it, and told as queued (#4997).
runtime: 0.2 s
also guarded by: scripts/check-install-main-agent.mjs (the same on the pinned Engine, in the install proof's agents, update and backup areas)
also guarded by; scripts/check-install-profiles.mjs (every rule in a Run's, a Team chat turn's, a Routine's and a board session's prompt)
also guarded by; docs/engine-probes/plugin-tool.md (the Engine internals it leans on)
decision: new
decision, extended (#2939)
decision, extended (#3206)
