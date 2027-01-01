# Does gtmworks's plugin see every call of an App, and how it ended? (#5939)

**Yes, from the Engine's own hooks around a tool call, the same for a call made through the Engine's tool search.** Measured on
2027-01-01 on `nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, unmodified, with gtmworks's plugin mounted as an install mounts it and the fake model of
`engine-stack/`.

Run it again with `sh docs/engine-probes/outward-acts/run.sh` (about two minutes). An answer other than the recorded one exits
non-zero. The App is the stand-in beside the probe, whose tools are marked the ways an App's maker marks them. The lines are read
with gtmworks's own code from the Company's main profile, while another Agent makes the calls.

| | Question | Answer |
| --- | --- | --- |
| O1 | A call that changes something, on a person's message? | `done`, with what it was done to, each field after and, where the answer shows it, before, the amount, the link and the chat. |
| O2 | The same call through the Engine's tool search? | The same line. |
| O3 | A tool with no mark? | A line, marked as one that only may have changed something. |
| O4 | A tool marked read-only? | No line. |
| O5 | The App says it failed? | `failed`, with the App's words. |
| O6 | A rule refuses it before the tool? | `refused`, with the rule. |
| O7 | It is refused inside the tool's own answer (an App that is not trusted, the request answered "Deny")? | `refused`, with the Engine's words. |
| O8 to O10 | Whose yes? | The Permission request after "Allow once", nobody's after "Deny", the Standing permission after "Always allow". |
| O11 | The App's process ends in the middle of the call? | `unknown`: it may have changed something. |
| O12 | A Routine with no person? | The Routine, and nobody's yes. |
| O13 | Are a secret and a message's words in the store? | Nowhere, by a search of the files themselves. |
| O14 | Does the calling Agent's own profile keep any? | No: they are in the main profile's alone. |
| O15 | Words inside a body that is an object, of a tool no name tells is a message's? | Their length alone. |
