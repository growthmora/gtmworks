file: `plan-board-erase-choices.test.mjs`
promise: The Company erasure's list of a person's choices names every choice the Add-on's migrations give `plan_board.person_settings`, each with its column's default and its own time beside it, and every store write of a choice dates it with the choice, so an erasure takes each choice made before its request on its own (#2893).
promise: A choice made before its time was kept takes its row's time in the migration that adds the times, so an erasure asked for before the upgrade keeps what it kept before (#2893).
runtime: 0.2 s
also guarded by: plan-board-erase.spec.ts (the erasure of a row changed after the request, on the real database)
decision: new (#2893)
