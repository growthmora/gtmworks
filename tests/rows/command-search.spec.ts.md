| `command-search.spec.ts` | The one search box through the server (#1476): Ctrl K opens it on any page, a Contributor's own Conversation is found by words that start the words of its title and Enter opens it; the Administrator's settings (Backup, Tool keys) are never offered to a Contributor; a Viewer, who opens it from the sidebar's button, is offered no writing action and no "Ask", and still finds the views. | — | command-search.test.mjs (the Role's pool, the matching rule); components/command-search.test.tsx (the keys, the focus, Recent) | added (#1476) |

## Cases

| `command-search.spec.ts` "Ctrl K finds a Contributor's Conversation by its title and opens it, and offers them no Administrator setting" | stays | The whole path a person takes, which only the running app shows: the key on a real page, the Conversation's name read from the Engine through the server action as that person, and the page it opens. |
| `command-search.spec.ts` "a Viewer is offered no writing action" | stays | A Viewer's Role as the server reads it (conversation_can_write and the Role), reaching the box from the sidebar. |
