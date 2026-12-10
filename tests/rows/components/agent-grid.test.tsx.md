file: `components/agent-grid.test.tsx`
promise: A tile that arrives in the sidebar's Agents grid during the visit flashes once with the reference's tileFlash (1.4s, the ease-out curve) and loses its mark after 1500ms; nothing flashes when the grid is first drawn, drawn again with the same Agents, given back a tile it left out for a moment, or drawn for another Company.
promise: (#134)
runtime: —
also guarded by: lead-creates-agent.spec.ts (the flash when Lead makes an Agent on the app)
decision: new
