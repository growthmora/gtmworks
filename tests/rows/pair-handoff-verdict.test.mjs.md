file: `pair-handoff-verdict.test.mjs`
promise: Every invariant the isolated pair handoff proof judges (`scripts/pair-handoff-verdict.mjs`) has a passing control and a deliberately broken counterexample its check catches, on bounded fixtures from the fixed seed 3502 (#3502).
promise; continuity fails a failed answer, a closed connection, a three-second gap and a probe that stopped before its window ended, also in a sparse window, and is inconclusive on too few or too slow samples that saw no failure (#3502).
promise; a coherent pair fails a mixed pair, a missing asset, the old generation after the commit and an unknown one (#3502).
promise; exactly once fails a lost and a duplicated effect, even beside one not read back, and is inconclusive on one not read back alone (#3502).
promise; live events fail a missing, doubled or reordered event and a stream closed inside its window (#3502).
promise; a forced navigation, a move that never happened, a moved owner, a candidate's stateful connection, a widened read, a read that was no denial and a routing gate deciding wrongly each fail or stay inconclusive, never pass (#3502).
promise; a broken fixture passes only when its check caught it, and a run is go only when it reached its end and every invariant passed (#3502).
promise; a verdict written into an evidence file is judged again from its own observations, not trusted, and evidence lacking any observation the run records (each by name and check, the list kept equal to the run's own calls) is never go while a failure it holds stays no-go (#3502).
promise; a check on the gateway's lines that fails keeps up to ten of those that broke it, with no address, and a run's summary says go or no-go with each verdict that is not a pass (#5321).
runtime: 0.2 s
decision: new
