file: `plan-board-map.test.mjs`
promise: The install's map (#1389, spec #1365 stories 49 and 73)
promise, with no database: OpenStreetMap's street tiles with their attribution and copyright page until the install names others (https, or http on this machine alone, with {z}, {x} and {y})
promise, a satellite layer only where the install names one with its attribution; the gate tells the Add-on the layers, which nothing but the gate's key makes it believe; a visitor reads the map's page module and searches no places; the place search is OpenStreetMap's Nominatim, another https address, or off; a search by words or by a point asks in the person's language with gtmworks's User-Agent, keeps an answer a day, and asks a second apart at least; a place with no usable point is left out and its name and address trimmed; a location is kept with its name, address and point, or refused.
runtime: 3 s
also guarded by: plan-board-map.spec.ts (the same through the gate, with a fake map)
decision: new (#1389)
