# What does the pinned Engine keep for a call through its bridge tool `tool_call`? (#1453)

**One tool message for the whole call, named after the tool inside when it ran, holding that tool's own result.** A
Run that calls a deferred tool calls Hermes's bridge `tool_call`, with the call inside in `arguments.calls[]` (each a
`name` and its `arguments`) or, in the older single shape, `arguments.name` and `arguments.arguments`. The session keeps
the assistant message with the bridge call as the model made it (`function.name: "tool_call"`), and one `role: tool`
message with the same `tool_call_id`. gtmworks reads its steps from the calls inside (`lib/engine/sessions.mjs`
`turnsOf`), so a Routine made through it carries its "Repeats …" line as one made directly.
Measured on 2026-12-04 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with the stack's fake model (`engine-stack/fake-model.mjs`).

Run it again with `sh docs/engine-probes/bridge-call/run.sh` (about a minute). Each turn's steps are read back by
gtmworks's own engine contract (`hermesEngine(...).session`), as a Conversation reads them.

| Question | Answer |
| --- | --- |
| A. A Routine made through `tool_call` | The tool message's `tool_name` is `cronjob_manage` and its content is the scheduling tool's own result (`success`, `job_id`, `name`, `schedule`, …), as a direct call's. gtmworks reads one step, `cronjob_manage · Excel reminder`, done, with its Routine. |
| B. `kanban_create` through `tool_call` | **Not offered to a Run API Run on this stack**: the tool message (`tool_name: "tool_call"`, the bridge's own name, since nothing ran) holds `{"error": "'kanban_create' is not available in this execution context…"}`. gtmworks reads one failed `kanban_create` step. Where it is offered, its result is the Kanban tool's own, as in A, and its Card line is drawn (`tests/hermes-session-steps.test.mjs`). |
| C. The single shape (`{name, arguments}`, no `calls`) | Kept as the model made it; the result is the same as A's. One step, named after the tool inside. |
| D. Two local calls in one `tool_call` | **The Engine splits them before it keeps them**: the assistant message holds two `tool_call`s, one call inside each, and each has its own tool message. A batch of local calls that reaches dispatch is refused as a whole (`tools/tool_search_validation.py` `local_batch_error`), and each call inside then reads that refusal. |
| E. `tool_search` and `tool_describe` | Kept under their own names with their own results; gtmworks draws them in words ("Searching tools · schedule", "Reading tool details", `app/run-steps.tsx` `stepName`), live and finished alike. |

## In the Engine's source (v0.23.0)

- `tools/tool_labels.py`: `BRIDGE_TOOL_NAMES = {tool_call, tool_search, tool_describe}`; `labels_for_call` reads the
  calls inside from `args.calls` when it is a list, else the arguments themselves as one call. gtmworks reads the same.
- `tools/tool_search_validation.py` `normalize_tool_call_entries`: `calls` may also be a JSON string or one object; a
  call inside naming a bridge tool is refused.
- `agent/tool_executor.py` `_unwrap_tool_search_call` peels a single local call before it runs, so hooks, the live
  `tool.started` event and the kept result's `tool_name` carry the tool inside (`agent/tool_dispatch_helpers.py`
  `make_tool_result_message`); a refused call keeps `tool_call`.
- A batch of connector calls (`connectors__…`, read from the source, not measured: the stack has no connector gateway)
  is one dispatch (`tools/connectors/dispatch.py` `dispatch_connector_batch`) and its one tool message holds
  `{"results": [{"index", "name", "response" | "error"}, …], "success_count", "error_count", "total_count"}`
  (`tools/connectors/gateway/merge.py` `assemble_results`), so each call inside reads its own entry. Live, such a batch is
  one `tool.started` of `tool_call` (it is not peeled), previewed with its first label and `+N`.

## The probe's own output (2026-12-04, shortened)

```
A: kept {"role":"assistant","tool_calls":[{"name":"tool_call","arguments":"{\"calls\":[{\"name\":\"cronjob_manage\",\"arguments\":{\"action\":\"create\",\"name\":\"Excel reminder\",\"schedule\":\"0 9 * * 3\",…}}]}"}]}
A: kept {"role":"tool","tool_call_id":"call_0_tool_call","tool_name":"cronjob_manage","content":"{\n  \"success\": true,\n  \"job_id\": \"332194da06d6\",\n  \"name\": \"Excel reminder\", … \"schedule\": \"0 9 * * 3\", …"}
A: gtmworks reads the steps [{"tool":"cronjob_manage","preview":"Excel reminder","state":"done","routine":{"name":"Excel reminder","schedule":"0 9 * * 3"}}]
B: kept {"role":"tool","tool_call_id":"call_0_tool_call","tool_name":"tool_call","content":"{\"error\": \"'kanban_create' is not available in this execution context. …\"}"}
B: gtmworks reads the steps [{"tool":"kanban_create","preview":null,"state":"failed"}]
C: kept {"role":"assistant","tool_calls":[{"name":"tool_call","arguments":"{\"name\":\"cronjob_manage\",\"arguments\":{\"action\":\"list\"}}"}]}
C: gtmworks reads the steps [{"tool":"cronjob_manage","preview":null,"state":"done"}]
D: kept {"role":"assistant","tool_calls":[{"name":"tool_call","arguments":"{\"calls\": [{\"name\": \"cronjob_manage\", …}]}"},{"name":"tool_call","arguments":"{\"calls\": [{\"name\": \"kanban_list\", \"arguments\": {}}]}"}]}
D: gtmworks reads the steps [{"tool":"cronjob_manage","preview":null,"state":"done"},{"tool":"kanban_list","preview":null,"state":"failed"}]
E: gtmworks reads the steps [{"tool":"tool_search","preview":"schedule","state":"done"},{"tool":"tool_describe","preview":null,"state":"done"}]
```
