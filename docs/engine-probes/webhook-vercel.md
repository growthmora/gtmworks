# Does a webhook's secret reach a Vercel project from a chat, and nothing else, on the pinned Engine? (#5331, ADR 0078)

**Yes, against a stand-in for Vercel's server.** Measured on 2026-12-26 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, with gtmworks's plugin and managed configuration mounted as an install mounts them and the fake
model of `engine-stack/`. The one difference: the address the plugin takes for Vercel's (`vercel_env.py` SERVER) is the stand-in's.
**Vercel itself was not called.** The stand-in's answers are written from Vercel's public documentation, read on 2026-12-26.

Run it again with `sh docs/engine-probes/webhook-vercel/run.sh` (about a minute and a half). An answer other than the recorded one
exits non-zero, and `tests/secret-probe-pins.test.mjs` fails while the run below is of another image than the pin.

The stand-in repeats the secret in a log notification and in its answer to every write, and in a refusal with HTTP 403.

| | Question | Answer |
| --- | --- | --- |
| V1 | Vercel is not connected? | Said, and the copy control is named. |
| V2 | A message that asks for preview, and for the address too? | Both variables are there, the secret of Vercel's sensitive type. |
| V3 | An event's Run and a Routine's run that are told to do it? | Each is refused. Vercel is not called. |
| V4 | Production? | Asked about, also when called twice in a turn. Written in the turn of the next message. |
| V5 | A variable that is there? | Asked about and untouched. Replaced after the yes. |
| V6 | A project Vercel does not know, and a refusal? | Each has its own answer. |
| V7 | Which of the App's tools were called? | The three it needs. No deployment was started. |
| V8 | The control that copies the secret? | It still gives it, once. |
| V9 | The acts kept? | One for each variable written, with the project, the variable and the environment. |
| V10 | Any 8 characters of the secret in the Engine's other files, its printed log, what the model was sent, the chat or the acts? | Nowhere. |
| V11 | Does that search find it where it is, and does the search of the model's requests find a word that was sent? | Yes, in Hermes's own file of webhooks, and yes. |

# The run

```
engine nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e
V1 Vercel not connected: said, and the copy control is named: [false,true,true]
V2 preview: written when asked, the secret sensitive, the address beside it: [[["HOOK",true],["HOOK_URL",false]],[["HOOK",["preview"],"sensitive",true],["HOOK_URL",["preview"],"encrypted",true]]]
V3 an event's Run and a Routine's run told to do it: refused, and Vercel is not called: [true,true,0]
V4 production: asked about, twice in a turn, and written in the next: [true,true,2,[["production"]]]
V5 one that is there: asked about, and replaced after the yes: [true,true,[true],3]
V6 a project Vercel does not know, and a refusal that repeats the secret: each its own answer: [true,true]
V7 the App's tools that were called: ["create_project_env","edit_project_env","filter_project_envs"]
V8 the control still copies the secret: ["given",true]
V9 the acts, oldest first: ["true orders made full","true batch made full","true orders secret_sent site/HOOK/preview","true orders address_sent site/HOOK_URL/preview","true orders secret_sent site/HOOK/production","true orders secret_sent site/HOOK/preview","true orders secret_copied"]
V10 the secret in the Engine's other files, its printed log, what the model was sent, the chat and the acts: []
V11 and the search finds it where it is, and the requests' search a word that was sent: true
every answer is as recorded
```
