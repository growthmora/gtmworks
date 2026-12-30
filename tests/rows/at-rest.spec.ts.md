file: `at-rest.spec.ts`
promise: A box is measured once what moves the element or what holds it has ended, and an endless motion is none; one drawn anew meanwhile is found again; a size comes to a hundredth of a pixel, in a frame that slides in too; a hidden element has no box; one that never rests fails the measure, saying what moves it; a clock the test holds holds back no measure; a spec about motion measures mid-way with `measureInMotion` (#4772).
runtime: 13 s
also guarded by: —
decision: new (#4772)
| `at-rest.spec.ts` "a box is measured once what moves it has ended, on the element and on what holds it, and an endless motion is none" | stays | New (#4772): the motion of an element and of what holds it. |
| `at-rest.spec.ts` "an element drawn anew between finding it and measuring it is found again" | stays | New (#4772): an element replaced between the two steps. |
| `at-rest.spec.ts` "a size is given to a hundredth of a pixel, in the page and in a frame of it that slides in" | stays | New (#4772): 43.99998 px of a 44 px control (#4362), in a frame that moves. |
| `at-rest.spec.ts` "the frame a measure waits on is kept once, though its set-up runs again in the same window" | stays | New (#4772): the set-up ran twice in the window a popup opened its image in, and the second time was an error of the page (`team-chat.spec.ts`, #4534). |
| `at-rest.spec.ts` "a hidden element has no box, and one that never rests fails the measure, saying what moves it" | stays | New (#4772): a hidden element, and a motion that never ends. |
| `at-rest.spec.ts` "a measure under a clock the test holds still reads the page's own frames" | stays | New (#4772): `page.clock` held. |
| `at-rest.spec.ts` "one step that follows what moves measures it at once, and the next measure waits again" | stays | New (#4772): `midway`, for a finger that follows a card while the board scrolls. |
| `at-rest.spec.ts` "a spec whose subject is the motion › measures at once, mid-way" | stays | New (#4772): the one way out, for a spec about motion. |
| `at-rest.spec.ts` "a press at a place the test measured goes to what it measured, though the page drew something in its old place meanwhile" | stays | New (#4772): the board drawn anew between the measure and the press (`kanban-card-edit.spec.ts`). |
| `at-rest.spec.ts` "a press at a place the test measured scrolls to what it measured when its list cuts it off there, and only then" | stays | New (#4772): a card scrolled to, then its window made larger, was measured below the edge of its column (`kanban-card-edit.spec.ts`). |
