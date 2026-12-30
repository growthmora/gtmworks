file: `plugin-plan-tools.test.mjs`
promise: the Plan board tools every Agent gets are named once, in the plugin's manifest (#3539)
promise, in Python with a recording ctx: every tool plan.py, board.py and board_manage.py register is in the plugin's toolset and is one the manifest's `provides_tools` names, and the manifest names no Plan board tool they leave out; the install checks read that list from `lib/engine/plan-board-tools.mjs`, so a tool added to the plugin needs no second edit.
runtime: 1 s
also guarded by: check-install-main-agent.mjs and check-install-profiles.mjs (each profile offered no tool beyond the list)
decision: new (#3539)
