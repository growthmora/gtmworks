file: `adr-numbers.test.mjs`
promise: Every file in `docs/adr/` starts with a four-digit number and no two share one; the pairs shared when the check came were renumbered (#3043), so none is listed as known. A new file under a number in use fails naming the files, and a listed number no longer shared fails until its entry goes (#2581).
runtime: 0.1 s
also guarded by: —
decision: new (#2581); known list emptied (#3043)
