file: `asked-build.spec.ts`
promise: A build an Agent asks for (#5027, ADR 0089) is drawn as one sentence with the issue's name and a link to it, its title plain text and no tool's name, in a private Conversation and in a Team chat, at 1440x900 and 390x844, and is answered by mouse, keyboard and touch.
promise: "Allow once" is taken from an Administrator only, by their Role at the press; "Don't allow" from anyone who may write; a standing answer from nobody: posted by hand for all four Roles, in both kinds of chat. Who may not allow it reads that it waits for an Administrator.
promise: One nobody answers ends as not allowed and a later press starts nothing; two at once are answered apart; the Activity log says who allowed or refused which issue; an Outside assistant is told of it and where it is answered, and may only refuse it.
runtime: 60 s
also guarded by: plugin-builds.test.mjs (what asks), asked-build.test.mjs (who may answer), components/permission-card.test.tsx (the card), conversation-steer.spec.ts and team-chat.spec.ts (every other Permission request)
decision: new (#5027)

## Cases

| `asked-build.spec.ts` "on 1440x900, an Administrator reads what will start, with its link, and allows it once; the Activity log names them" | stays | New (#5027): the sentence, the link, no tool's name and two buttons; pressed by mouse, the tool runs, and the Activity log's page shows the line. |
| `asked-build.spec.ts` "on 390x844, an Administrator reads what will start, with its link, and allows it once; the Activity log names them" | stays | New (#5027): the same on a phone's width, nothing off the page, pressed by keyboard. |
| `asked-build.spec.ts` "a Contributor reads that it waits for an Administrator and cannot allow it, by hand either; an Administrator allows it there, by touch" | stays | New (#5027): a Contributor's own Conversation offers Deny alone; once, session and always posted by hand are refused with the Engine never answered; an Administrator presses there by touch. |
| `asked-build.spec.ts` "posted by hand in a private Conversation, "Allow once" is an Administrator's alone, "Don't allow" anyone's who may write, and a standing answer nobody's" | stays | New (#5027): each of the four Roles by direct request, and an Administrator whose Role was taken away a moment before the press. |
| `asked-build.spec.ts` "one nobody answers ends as not allowed, a press after that starts nothing, and of two that wait at once each is answered apart" | stays | New (#5027): the Engine's limit passes, a late press runs nothing and writes no line, and another request that waited meanwhile is allowed alone. |
| `asked-build.spec.ts` "in a Team chat each Member reads the same request, only an Administrator allows it, by hand too, and the Activity log names them" | stays | New (#5027): four Members on one Team chat, one of them at a phone's width; each choice posted by hand for each Role; allowed once by an Administrator and refused once by a Manager. |
| `asked-build.spec.ts` "an Outside assistant is told of the request and where it is answered, and cannot allow it for its Administrator" | stays | New (#5027): over `/mcp`, the issue, its link and gtmworks as the place to press; every choice but deny refused. |
