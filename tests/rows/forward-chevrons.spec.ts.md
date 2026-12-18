file: `forward-chevrons.spec.ts`
promise: Every chevron that leads on points where reading goes (#1639)
promise, as the reference's FLIP swaps it: in English and then in Arabic, a folder row of an Agent's Library and the Library's breadcrumb, the projects' folder picker's open button and breadcrumb, the sidebar's "All conversations" and the look window's "All settings" point right, then left, read from the icon's drawn path and every flip the page puts on it.
runtime: 6 s
also guarded by: components/agent-library.test.tsx (the Library's folder row and breadcrumb in each direction, drawn alone)
decision: new (#1639)

## Cases

| `forward-chevrons.spec.ts` "every forward chevron points right, and still does for an account whose stored language was Arabic" | stays | New (#1639): only the whole app shows the page's direction from the account's language reaching each icon's computed transform in the details, the sidebar, the folder picker and the look window. Since #3700 one English, dark test (ADR 0070). |
