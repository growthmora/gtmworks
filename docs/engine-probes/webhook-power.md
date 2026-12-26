# What may a webhook's Run do, and what happens to an event that waits? (#5330, ADR 0078)

**A route's own `toolsets` replaces the managed `webhook` list for that route alone, Apps included, with Hermes's code unchanged.**
Measured on 2026-12-26 on `nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`,
the image `scripts/engine-template.yml` pins, with gtmworks's plugin and managed configuration mounted as an install mounts them and
the fake model of `engine-stack/`.

Run it again with `sh docs/engine-probes/webhook-power/run.sh` (about four minutes). An answer other than the recorded one exits
non-zero. Each event is signed and sent to the webhook listener itself.

| | Question | Answer |
| --- | --- | --- |
| W1 | Does a full route's Run call the terminal and an App's tool? | Both work. |
| W2 | Does the managed `known_plugin_toolsets.webhook` block a full route? | No: the team tool is there, and it refuses, since no Administrator's message started the turn. |
| W3 | What is a route with no `toolsets` offered? | `clarify`, `vision_analyze`, `web_extract`, `web_search`, as before. |
| W4 | Does that route's Run call the terminal or the App? | Neither. |
| W5 | Does an App connected later reach a full webhook that was not made again? | Yes, and the other webhook still has none. The list names no App: Hermes adds the Agent's own unless `no_mcp` is in it. |
| W6 | Does a direct route deliver to the Team chat (`deliver: bot-chat`)? | No: Hermes skips the route and answers 404. |
| W7 | What does an event a filter rejects do? | 200 `ignored`, reason `filter`. No model call. |
| W8 | What are three events within two seconds to a route with a Routine and `batch` answered? | Each 202 `queued`. |
| W9 | Are all three in what the Routine's run is told? | Yes. |
| W10 | One that comes while that run works? | It is told to the next run. |
| W11 | Does a Routine dated 2126 stay after its run? | Yes, for the next event. |
| W12 | What is a Routine with `web`, `vision`, `no_mcp` offered? | `vision_analyze`, `web_extract`, `web_search`. |
| W13 | An event that holds an order Hermes's scanner knows? | The run of its whole batch is refused. The Routine stays, with the error. |
| W14 | An event that waits as the Engine stops by itself? | Its run is started as the Engine stops. The same event sent again is taken. |
| W15 | One that waits as the Engine is killed? | Lost. The same event sent again is taken. |
