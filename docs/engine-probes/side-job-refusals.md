# Is a side job's refused model known? (#5481)

**The Engine tells a plugin of every attempt of a side job, with its reason; it keeps no record of its own that the chosen model
was refused.** Measured on 2026-12-28 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, with gtmworks's plugin mounted as an install mounts it, the fake model of `engine-stack/` as the
Agent's own model, and a stand-in of Anthropic that refuses with 403 `oauth_not_allowed_for_organization` (`provider.py`).

Run it again with `sh docs/engine-probes/side-job-refusals/run.sh` (about a minute). An answer other than the recorded one exits non-zero.
The Conversations are sent and read as gtmworks does it.

| | Question | Answer |
| --- | --- | --- |
| R1 | Nothing refused yet? | The list is empty. |
| R2 | A Conversation is summed up while the chosen model is refused? | Its events say the summing up began, then, before the reply's first word, that it is over (`status.update`, kinds `compacting` and `compacted`). |
| R3 | What is known of the refusal? | `compression`, with the Agent's own model as the one that did the work. |
| R4 | Another choice is made? | Nothing is listed: the refused model is no longer the choice. |
| R5 | The refused one is chosen again, before any use? | It is listed again. |
| R6 | The Provider takes the model, and a Conversation is summed up? | Nothing is listed. |

## How it is known

- The Engine calls a plugin's `post_auxiliary_call` hook after each attempt (`agent/auxiliary_hooks.py`), in the scope of the Agent's
  profile, also where a summary is written beside the Turn. It names the side job, the provider, the model, the outcome and the
  Engine's own class of the error (`agent/error_classifier.py`); this refusal is `provider_policy_blocked`.
- The Engine's own usage rows name the model that answered and never the one asked, and the refusal is one line in its log. So the
  plugin keeps the refused choice and the model that did the work in its own store (`side_job_refusals.py`), no word of the
  error, and answers them on `GET /api/plugins/gtmworks/side-job-refusals`.
