file: `docs-screenshots.test.mjs`
promise: `npm run docs:screenshots` makes the real app's screenshots and short animation again from the demo team on a local `cloud:up` app, saved under `docs/images/` at their exact viewports, each still under 500 KB and the 10-20 s animation under 5 MB (#3922).
runtime: 0.3 s
decision: new (#3922)

## Cases

| `docs-screenshots.test.mjs` "npm run docs:screenshots runs the one script against the local demo app, never a production target" | stays | Added with #3922: the command, local-target guard, demo seed and budgets live in the script and its library. |
| `docs-screenshots.test.mjs` "every still in docs/images/ is a 1440x900 or 390x844 picture under 500 KB" | stays | Added with #3922: all seven required stills exist as PNG/WebP at their exact sizes under the budget. |
| `docs-screenshots.test.mjs` "the animation in docs/images/ is 10 to 20 seconds long and under 5 MB" | stays | Added with #3922: the committed animation is an animated WebP 10-20 s long under the budget. |
| `docs-screenshots.test.mjs` "the encoders keep a still and an animation under their budgets without changing the pictures' size" | stays | Added with #3922: the encoders meet a small budget and preserve dimensions and frame delays. |
