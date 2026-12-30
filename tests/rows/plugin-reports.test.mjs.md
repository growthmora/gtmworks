file: `plugin-reports.test.mjs`
promise: An Agent's report on gtmworks's own public repository, under the plugin's `pre_tool_call` hook with a stand-in for gtmworks's server (#4561, ADR 0083): a clean one goes with the running version added once; one that holds something private is refused and told what, a comment, an edit and a file alike; `ready-for-agent` is refused however it is written; one without the bug form's parts is told them; one that could not be checked is not sent.
promise: Reading the repository, any other repository and any other App are not checked for private details (what starts a build on another repository is plugin-builds.test.mjs's).
runtime: 3 s
also guarded by: agent-reports.test.mjs (what is private), docs/engine-probes/app-box/probe.mjs B10 (the hook on the pinned Engine)
decision: new (#4561)
