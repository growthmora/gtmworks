file: `team-chat-probe-pin.test.mjs`
promise: #2081, ADR 0041: a bump of the Engine pin fails until `docs/engine-probes/team-chat-viewer/run.sh` has been run on the new image and its answers recorded in `docs/engine-probes/team-chat-viewer.md`: the recorded run names the pinned image, and each of its questions (live Steps, Stop, a viewer that arrives mid-turn, gtmworks's own plugin route, the Webapp's gate) is answered yes.
promise: The probe runs gtmworks's plugin from the mount the install's template uses, and the pin bump's checklist in `docs/agents/checks.md` names the probe and this test.
runtime: 0.1 s
decision: new (#2081)
