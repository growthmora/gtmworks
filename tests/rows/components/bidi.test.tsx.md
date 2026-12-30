file: `components/bidi.test.tsx`
promise: Every reply card's direction from the first strong letter of its title, as the reference sets `dir` once (#307): Arabic and Hebrew turn the card right to left, Latin, Latin Extended Additional, Armenian and CJK leave it left to right whatever the interface says, a title with no strong letter keeps the interface's direction, and the first strong letter decides rather than a script later in the title.
promise: In an Arabic line a number, an address or a mark written against a Latin word stays with it (3.2x, SAVE20%), a web address is one run whatever letters its path has, and a phone number, a date and an amount in groups keep the order of their groups.
runtime: 0.1 s
also guarded by: components/reply-card.test.tsx (a card laid out in its title's direction)
decision: new (#307)
