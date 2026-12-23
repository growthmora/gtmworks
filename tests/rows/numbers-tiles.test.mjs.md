file: `numbers-tiles.test.mjs`
promise: An Administrator and a Manager take a tile of Numbers off, put it back, move it and bring the first layout back; the route refuses a Contributor, a Viewer, a stranger, a signed-out request and another site's page, and takes only one change to a tile of the fixed list, which is the database's own (#4202).
promise: Two people changing the layout at once both keep their change; one that could not be kept says so and writes nothing; the figures that stand together leave no hole in their rows (#4202).
promise: A page drawn for one person changes nothing once another has signed in (#4202).
runtime: 0.5 s
also guarded by: supabase/tests/numbers_layouts.sql (who reads and keeps it in the database), numbers-board.spec.ts (the whole app)
decision: new (#4202)
