# What an Agent recalls in a chat

What Hermes's `session_search` answers with gtmworks's plugin (`lib/engine/gtmworks-plugin/recall.py`, ADR 0072), on the
pinned Engine: the past sessions the person in that chat may read, and in a chat several people read, what they read
together. Run again at every Engine pin bump:

```sh
sh docs/engine-probes/session-recall/run.sh
```

It exits non-zero when a line is not as recorded. `co-aaa…` is the Agent, `ag-bbb…` another Agent of the Company, Nour a Member and
Omar an Administrator.

```
image nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
1 the plugin's wrap is in place: True
2 browse in Nour's Conversation: ['nour-next', 'nour-old', 'routine', 'team']
3 browse in the Administrator's Conversation holds everyone's: True
4 browse in the Team chat: ['routine']
5 search in Nour's, a word another's Conversation holds 1,200 times: ['nour-first', 'nour-old', 'routine', 'team']
6 search for a word everybody's holds a part of: ['nour-first', 'nour-old', 'routine', 'team']
7 search for another's title: []
8 read another's by its id: False
9 scroll in another's: False
10 read another's from the Team chat, and a person's own there: [False, False]
11 read what the server's own command line said: False
12 read a Plan card's Run that is not theirs: False
13 read their own by its id: [True, 'nour-codeword heron', '@session:co-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/nour-old']
14 read the earlier part of their own: True
15 read a sub-agent of this chat: True
16 read their own with another Agent, by its link: [True, '@session:ag-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/nour-there']
17 read another's with another Agent, by its link and by the profile: [False, False]
18 browse another Agent: [['nour-there'], ['@session:ag-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/nour-there']]
19 a profile that is not there: False
20 what the tool itself found while the wrap answered: {0}
21 without the wrap the store is whole: True
22 a call another check refused stays refused: {'error': 'blocked'}
23 a script's call reaches no such tool: {'error': 'session_search must be handled by the agent loop'}
24 gtmworks does not answer: [False, False]
25 another tool goes on as it was: True
failed: none
```

It leans on these of the Engine: the `tool_execution` middleware and what it passes (`hermes_cli/middleware.py`), the tool's own
function with its `db` and `current_session_id` (`tools/session_search_tool.py`), and the methods of the store it calls, which
`recall.Readable` names one by one: a method a later tool asks for beside them is an error the Agent is told, and shows here.
