# What does the Engine keep of a model and a thinking level picked on one session? (#5604)

**Both, on the session's own row, through a restart, once its agent is built.** Run on 2026-12-30 with the pinned Engine,
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, a stand-in model and a
profile that says `model.persist_switch_by_default: true`:

```sh
sh docs/engine-probes/conversation-choice/run.sh
```

It drives gtmworks's own code for each pick (`lib/engine/turns/choice.mjs`) and the bare socket where the question is what the Engine
does without it, checks every line, and exits non-zero when one is not as below. `model-a` is the profile's model and `low` its
level; a Turn's line is the model and the level the stand-in was asked for.

```text
1.1 the levels each model takes, by the Engine's list: [["model-a",8],["model-b",8],["model-c",3]]
1.2 with no pick the session keeps no level, and thinks as its profile says: [["model-a",null],["model-a","low"],{"model":"model-a","provider":"stand-in","effort":"low","levels":["none","minimal","low","medium","high","xhigh","max","ultra"],"agent":{"provider":"stand-in","model":"model-a","effort":"low"}}]
2.1 a level and a model set at once after a resume, before its agent is built, are answered: ["high","model-b"]
2.2 and are gone once it is built: the row, and the next turn: [["model-a",null],["model-a","low"]]
3.1 the same picks made as gtmworks makes them, on a session just resumed: ["saved","saved"]
3.2 are on the stored session: ["model-b","high"]
3.3 after a restart, before its next Turn, gtmworks reads: ["model-b","high"]
3.4 its next Turn asks the model for: ["model-b","high"]
3.5 after a restart that came after a Turn, its next one asks for: ["model-b","high"]
3.6 the profile's other session asks for: ["model-a","low"]
3.7 with model.persist_switch_by_default: true the profile's config.yaml is as it was: true
4.1 a switch with no level puts the profile's back: ["model-c",["model-c","low"]]
4.2 a pick of a model by gtmworks takes the level along, or the nearest the model takes: ["saved","saved","saved","saved",["model-c","high"]]
4.3 a level the model does not declare: "levelNotOffered"
4.4 "Use the Agent's default": the row, and the next Turn: ["saved",["model-a","low"],["model-a","low"]]
4.5 a reset with a flag is refused: true
4.6 the profile's config.yaml is still as it was: true
4.7 the same switch with no --session leaves it so: false
5.1 a model of a second Provider is picked: "saved"
5.2 with that Provider gone the Conversation is moved to another by a pick, and answers on it: ["saved",["model-b","low"]]
6.1 on a bare custom endpoint a level is kept on the row and used: [["fake-model","high"],["fake-model","high"]]
6.2 and after a restart the row holds it and the next Turn does not use it: [["fake-model","high"],["fake-model","medium"]]
```

# What gtmworks does with each

| Lines | What the Engine does | What gtmworks does |
| --- | --- | --- |
| 1.1 | The model list says of each model whether it reasons and, where it declares them, its levels (`hermes_cli/inventory.py` `_apply_capabilities`); a declared list always holds `none` | Offers those levels and no other (`lib/engine-effort.mjs` `levelsOf`); a model the list says nothing of takes every one |
| 1.2 | A session nobody picked for keeps no level on its row | Reads the profile's (`readChoice`) |
| 2.1, 2.2 | A resumed session's agent is built 5 to 8 seconds behind the resume's answer. Until then `config.set` answers a model or a level as set, holds it in memory, and the build takes the stored row's instead | Waits until the agent is built (`session.context_breakdown` counts a window above 0) before it sends a pick; one that is not in time is told as not answered |
| 3.1 to 3.6 | A pick made after that is on the row (`model`, `model_config`), is restored by a resume, and reaches no other session | Reads the row, so a Conversation only looked at opens no session. The resume's own answer says no level until the agent is built |
| 3.7, 4.6, 4.7 | `--session` keeps the profile as it is; the same switch without it rewrites `config.yaml` | Sends it on every switch, the move off a model that is gone included (`lib/engine/turns/model.mjs`) |
| 4.1, 4.2 | A switch puts the level back on the profile's (`agent/agent_runtime_helpers.py` `switch_model`) | Sends a level a person chose for the chat with the model (`--reasoning`), or the nearest the model takes, and none for a chat given none, which would be pinned to its Agent's level of that moment (#5616); `none` for a model without reasoning, so its stored session says so |
| 4.4, 4.5 | `reset` takes no flag, returns the model alone, and there is no reset of a level | Sends `reset`, then the Agent's own level |
| 5.1, 5.2 | A session whose Provider is gone from the profile cannot build its agent, and still takes another model, which it then builds on | Sends a model all the same once the wait is over, and tells it as saved only when the stored row holds it |
| 6.1, 6.2 | On the bare `custom` endpoint the level is kept on the row, and dropped by the build after a restart (`tui_gateway/session_registry.py` `_deferred_build_agent_kwargs`: `custom` names no route) | Nothing: no Provider of a Company is `custom`. Written on #5604 |

The Engine writes a mark of its own into a profile's `config.yaml` as its first turns run (`onboarding.seen`), so the file is compared
from after them.
