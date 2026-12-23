file: `settings-surfaces.spec.ts`
promise: The closing slice's Settings surfaces (#3707): Settings › Providers lists the Engine's sub-agent backends read-only with the ADR 0076 note; Settings › Apps shows the editor, API and MCP rows with Copy buttons and the held Plugins note for every Role that reaches it; Settings › Usage shows the tools, Skills and busiest hours of the Engine's analytics for the Roles that open it; Your profile says the Engine's terminal pets and skins do not show here, for every Role.
promise: With DELIVERY_SHOTS=1 a test defined only then writes the delivery screenshots of those four surfaces for each Role that sees them at 1440 and 390, dark.
runtime: 15 s
also guarded by: engine-capabilities.test.mjs (the closing slice's homes and held decisions)
also guarded by, models.test.mjs (the Engine's delegation routing read)
also guarded by, hermes-usage.test.mjs (the Engine's analytics tools and skills parsed)
decision: new (#3707)

## Cases

| `settings-surfaces.spec.ts` "Settings › Providers lists the Engine's sub-agent backends read-only and names the ADR holding other routing" | stays | Added with #3707. Only a browser shows an Administrator and a Manager opening the routing row, the Engine's backends with availability, the ADR 0076 note and no control to change routing. |
| `settings-surfaces.spec.ts` "Settings › Apps has the editor, API and MCP rows with Copy buttons and the held Plugins note for every Role that reaches it" | stays | Added with #3707. Only a browser shows the Engine API address, the ACP command and gtmworks's MCP address for the three Roles that reach Apps, each Copy button putting its value on the clipboard, and the held Plugins note. |
| `settings-surfaces.spec.ts` "Settings › Usage shows the tools, Skills and busiest hours of the Engine's analytics for the Roles that open it, each once, and no table when there is none" | stays | Added with #3707. Only a browser shows an Administrator and a Manager reading the Engine's ranked tool and Skill use from its analytics, and no table when it reports none. |
| `settings-surfaces.spec.ts` "Your profile has no pets box, and the pets capability row says gtmworks does not show them" | stays | Added with #3707; changed by #4130: only a browser shows Your profile with no pets box for every Role, and the Pets capability row saying it is not shown with no link. |
